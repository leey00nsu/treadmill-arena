import type { raceEntries, races } from "../../shared/db/schema";
import type { Elimination } from "../../shared/replay/result";
import { raceTiming } from "../../shared/replay/timing";
import type { TrackSettings } from "../../shared/replay/track";
import type { publicRuntime } from "./runtime";
import { DISPLAY_MS } from "./transition";

type Entry = Pick<typeof raceEntries.$inferSelect,
  "racerId" | "userBetPool" | "laneIndex" | "snapshot" | "finalRank" | "eliminatedAtTick" | "eliminatedAtMs"
>;

export type CurrentRace = Pick<typeof races.$inferSelect,
  "id" | "totalBetPool" | "roundNumber" | "status" | "trackConfig" | "bettingEndsAt" | "publishedAt" |
  "raceStartsAt" | "raceEndsAt" | "replayUrl" | "fallsUrl" | "winnerRacerId" |
  "finishedAt" | "cancelledAt" | "cancelReason"
> & { participantCount: number; entries: Entry[]; endTick: number | null; eliminations: Elimination[] | null };

export type RaceMetrics = { raceId: string | null; viewerCount: number; participantCount: number };
export type PublicRuntime = ReturnType<typeof publicRuntime>;
export type RaceRead = {
  serverTime: Date; race: CurrentRace | null; runtime?: PublicRuntime; drainStartedAt?: Date;
};

export function displayDeadline({ race, runtime, drainStartedAt }: RaceRead) {
  const terminal = race?.cancelledAt ?? race?.finishedAt ?? race?.raceEndsAt;
  if (!terminal) return;
  const deadline = terminal.getTime() + DISPLAY_MS;
  // Hold a visible result through settlement, without reviving an expired round.
  if (runtime?.phase === "DRAINING" && (!drainStartedAt || +drainStartedAt < deadline)) return;
  return deadline;
}

// JSON 열에 비공개 속성이 추가되더라도 관전 계약에 포함된 값만 내보낸다.
function publicTrack(track: TrackSettings): TrackSettings {
  const { preset, lengthMeters, widthMeters, beltSpeedMetersPerSecond, rampEndSpeedMetersPerSecond,
    postRampAccelerationMetersPerSecondSquared, accelerationSeconds, startInclineDegrees, beltFriction,
    regulationMaxSpeedMetersPerSecond, regulationEndInclineDegrees } = track;
  return { preset, lengthMeters, widthMeters, beltSpeedMetersPerSecond, rampEndSpeedMetersPerSecond,
    postRampAccelerationMetersPerSecondSquared, accelerationSeconds, startInclineDegrees, beltFriction,
    regulationMaxSpeedMetersPerSecond, regulationEndInclineDegrees };
}

function publicEntry({ racerId, laneIndex, snapshot }: Entry) {
  const { name, archetype, glbUrl, thumbnailUrl, mass, friction, restitution, rollingScore, stabilityScore, tags } = snapshot;
  return {
    racerId, propId: racerId, laneIndex, name, archetype, glbUrl, thumbnailUrl,
    mass, friction, restitution, rollingScore, stabilityScore, tags,
  };
}

// DB 시도 횟수와 무관하게 같은 라운드 내 공개 변화에만 순서를 부여한다.
export function raceSnapshot(data: RaceRead) {
  const { serverTime, race, runtime } = data;
  const now = serverTime.getTime();
  const clock = {
    serverTime: serverTime.toISOString(), roundNumber: race?.roundNumber ?? 0,
    ...(runtime && { runtime: { phase: runtime.phase, version: runtime.version } }),
  };
  const deadline = displayDeadline(data);
  if (!race || (deadline !== undefined && now >= deadline)) {
    return { ...clock, raceId: null, status: "WAITING", bettingOpen: false, sequence: 6 } as const;
  }

  const open = race.status === "BETTING" && now < race.bettingEndsAt.getTime();
  const details = {
    ...clock, raceId: race.id, bettingOpen: open, bettingEndsAt: race.bettingEndsAt.toISOString(),
    track: publicTrack(race.trackConfig),
  };
  if (race.status === "CANCELLED" && race.cancelledAt && now >= race.cancelledAt.getTime()) {
    return { ...details, entries: race.entries.map(publicEntry), status: "CANCELLED", sequence: 5,
      cancelledAt: race.cancelledAt.toISOString(),
      cancelReason: race.cancelReason, refund: "FULL" } as const;
  }

  const base = {
    ...details, totalBetPool: race.totalBetPool,
    entries: race.entries.map(entry => ({ ...publicEntry(entry), userBetPool: entry.userBetPool })),
  };
  if (open) return { ...base, status: "BETTING", sequence: 1 } as const;

  const { publishedAt, raceStartsAt, raceEndsAt, endTick, replayUrl, fallsUrl, eliminations } = race;
  if (now < race.bettingEndsAt.getTime() || !publishedAt || now < publishedAt.getTime() ||
    !raceStartsAt || !raceEndsAt || !endTick || !replayUrl || !fallsUrl || !eliminations) {
    return { ...base, status: "LOCKED", sequence: 2 } as const;
  }

  const published = {
    ...base, raceStartsAt: raceStartsAt.toISOString(), raceEndsAt: raceEndsAt.toISOString(),
    replayUrl, fallsUrl, timing: raceTiming(endTick),
    eliminations: eliminations.map(({ racerId, tick, lastValidProgressMeters }) => ({
      racerId, propId: racerId, tick, lastValidProgressMeters,
    })),
  };
  if (now < raceStartsAt.getTime()) return { ...published, status: "LOCKED", sequence: 3 } as const;
  // 실행기가 늦어져도 확정 트랜잭션이 끝날 때까지 계산 결과를 순위로 사용하지 않는다.
  if (now < raceEndsAt.getTime() || race.status !== "FINISHED" || !race.finishedAt || !race.winnerRacerId) {
    return { ...published, status: "RACING", sequence: 4 } as const;
  }
  const rankings = race.entries.map(({ racerId, finalRank, eliminatedAtTick, eliminatedAtMs }) => {
    if (!finalRank) throw new Error("경기 순위가 누락되었습니다.");
    return { racerId, propId: racerId, rank: finalRank, eliminatedAtTick, eliminatedAtMs };
  }).sort((a, b) => a.rank - b.rank);
  return {
    ...published, status: "RESULT", sequence: 5,
    winnerRacerId: race.winnerRacerId, winnerPropId: race.winnerRacerId, rankings,
  } as const;
}

export type RaceSnapshot = ReturnType<typeof raceSnapshot>;
