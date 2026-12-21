import type { RaceClock } from "../../shared/local-dev/clock";
import { announcerLines as lines, racerCalls, type AnnouncerClip } from "../../shared/announcer/catalog";
import { ANNOUNCER_VERSION, announcementPriority, appendThree, matchesGroupSize, type AnnouncerCue, type AnnouncerSchedule } from "../../shared/announcer/planner";
import type { EntrySnapshot, raceEntries, races } from "../../shared/db/schema";
import type { Elimination } from "../../shared/replay/result";
import { raceTiming } from "../../shared/replay/timing";
import { overtimeRate, type TrackSettings } from "../../shared/replay/track";
import type { publicRuntime } from "./runtime";
import { DISPLAY_MS } from "./transition";

type Entry = Pick<typeof raceEntries.$inferSelect,
  "racerId" | "userBetPool" | "laneIndex" | "finalRank" | "eliminatedAtTick" | "eliminatedAtMs"
> & { snapshot: EntrySnapshot };

export type CurrentRace = Pick<typeof races.$inferSelect,
  "id" | "totalBetPool" | "roundNumber" | "roundDate" | "dailyRoundNumber" | "status" | "trackConfig" | "bettingEndsAt" | "publishedAt" |
  "raceStartsAt" | "raceEndsAt" | "replayUrl" | "fallsUrl" | "winnerRacerId" |
  "finishedAt" | "cancelledAt" | "cancelReason"
> & {
  fixedStart?: boolean;
  resultReason?: "ALL_OUT" | null;
  announcerPlan?: AnnouncerSchedule | null;
  participantCount: number;
  entries: Entry[];
  endTick: number | null;
  eliminations: Elimination[] | null;
};

export type RaceMetrics = { raceId: string | null; viewerCount: number; participantCount: number };
export type PublicRuntime = ReturnType<typeof publicRuntime>;
export type RaceRead = {
  clock?: RaceClock & { sampleMs: number };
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
  return { preset, ...(track.version !== undefined && { version: track.version }), lengthMeters, widthMeters, beltSpeedMetersPerSecond, rampEndSpeedMetersPerSecond,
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

// Only catalog IDs for the public event are allowed, including the exact name in a composite call.
function allowedParts({ kind, parts, tick, cueIndex }: AnnouncerCue, race: CurrentRace) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 3 ||
    !parts.every(part => typeof part?.clipId === "string" && Number.isFinite(part.offset) &&
      Number.isFinite(part.duration) && Number.isFinite(part.delay))) return false;

  const matches = (index: number, pool: readonly AnnouncerClip[]) => pool.some(clip => clip.id === parts[index]?.clipId);
  const single = (pool: readonly AnnouncerClip[]) => parts.length === 1 && matches(0, pool);
  const optionalFinalThree = (size: number) => parts.length === size || (parts.length === size + 1 && matches(size, lines.finalThree));
  switch (kind) {
    case "winner":
      return parts.length === 3 && matches(0, lines.winnerIntro) && matches(2, lines.winnerEnd) &&
        !!race.winnerRacerId && racerCalls.get(race.winnerRacerId)?.win.id === parts[1].clipId;
    case "elimination":
      return optionalFinalThree(2) && matches(1, lines.elimination) && race.eliminations?.some(event =>
        event.tick === tick && racerCalls.get(event.racerId)?.normal.id === parts[0].clipId);
    case "group":
      return optionalFinalThree(1) && matchesGroupSize(race.eliminations ?? [], tick, parts[0].clipId, overtimeRate(race.trackConfig)) &&
        (matches(0, lines.doubleElimination) || matches(0, lines.multiElimination));
    case "atmosphere": return single(lines.atmosphere) || single(lines.acceleration);
    case "countdown": return single(lines.countdown) && cueIndex !== undefined && [0, 1, 2].includes(cueIndex);
    case "raceStart": return cueIndex === 3 ? single(lines.countdown) : cueIndex === undefined && single(lines.raceStart);
    default: return single(lines[kind]);
  }
}

function announcements(race: CurrentRace, phase: "betting" | "locked" | "running" | "result"): { announcerSchedule?: AnnouncerSchedule } {
  const plan = race.announcerPlan;
  if (plan?.version !== ANNOUNCER_VERSION || plan.raceId !== race.id || !Array.isArray(plan.cues)) return {};
  const beforePublication = phase === "betting" || phase === "locked";
  const cues: AnnouncerCue[] = [];
  for (const cue of plan.cues) {
    if (typeof cue?.kind !== "string" || !Object.hasOwn(announcementPriority, cue.kind)) return {};
    const { kind, at, deadline, tick, cueIndex, duration } = cue;
    if (beforePublication && !["bettingOpen", "tenSecondsLeft", "bettingClosed"].includes(kind)) continue;
    if (kind === "winner" && (phase !== "result" || race.resultReason === "ALL_OUT")) continue;
    if ((kind === "allOut" || kind === "refund") && (phase !== "result" || race.resultReason !== "ALL_OUT")) continue;
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(deadline) || deadline <= at ||
      !Number.isFinite(duration) || duration <= 0 ||
      (tick !== undefined && (beforePublication || !Number.isSafeInteger(tick) || tick < 0 || tick > (race.endTick ?? 0))) ||
      (cueIndex !== undefined && kind !== "countdown" && kind !== "raceStart") ||
      !allowedParts(cue, race)) return {};
    cues.push({
      kind, key: `${race.id}:${kind}:${at}`, priority: announcementPriority[kind], at, deadline, duration,
      ...(tick !== undefined && { tick }), ...(cueIndex !== undefined && { cueIndex }),
      parts: cue.parts.map(({ clipId, offset, duration, delay }) => ({ clipId, offset, duration, delay })),
    });
  }
  if (phase === "locked" && race.fixedStart) appendThree(cues, race.id, race.bettingEndsAt.getTime() + 1000);
  return cues.length ? { announcerSchedule: { version: ANNOUNCER_VERSION, raceId: race.id, cues } } : {};
}

// DB 시도 횟수와 무관하게 같은 라운드 내 공개 변화에만 순서를 부여한다.
export function raceSnapshot(data: RaceRead) {
  const { serverTime, race, runtime } = data;
  const now = serverTime.getTime();
  const clock = {
    serverTime: serverTime.toISOString(), roundNumber: race?.roundNumber ?? 0,
    ...(data.clock && { clock: data.clock }),
    ...(runtime && { runtime: { phase: runtime.phase, version: runtime.version } }),
  };
  const deadline = displayDeadline(data);
  if (!race || (deadline !== undefined && now >= deadline)) {
    return { ...clock, raceId: null, status: "WAITING", bettingOpen: false, sequence: 6 } as const;
  }

  const open = race.status === "BETTING" && now < race.bettingEndsAt.getTime();
  const details = {
    ...clock, raceId: race.id, bettingOpen: open, bettingEndsAt: race.bettingEndsAt.toISOString(),
    roundDate: race.roundDate, dailyRoundNumber: race.dailyRoundNumber,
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
  if (open) return { ...base, ...announcements(race, "betting"), status: "BETTING", sequence: 1 } as const;

  const { publishedAt, raceStartsAt, raceEndsAt, endTick, replayUrl, fallsUrl, eliminations } = race;
  if (now < race.bettingEndsAt.getTime() || !publishedAt || now < publishedAt.getTime() ||
    !raceStartsAt || !raceEndsAt || !endTick || !replayUrl || !fallsUrl || !eliminations) {
    return { ...base, ...announcements(race, "locked"), status: "LOCKED", sequence: 2 } as const;
  }

  const published = {
    ...base, raceStartsAt: raceStartsAt.toISOString(), raceEndsAt: raceEndsAt.toISOString(),
    replayUrl, fallsUrl, timing: raceTiming(endTick, overtimeRate(race.trackConfig)),
    eliminations: eliminations.map(({ racerId, tick, lastValidProgressMeters }) => ({
      racerId, propId: racerId, tick, lastValidProgressMeters,
    })),
  };
  if (now < raceStartsAt.getTime()) {
    return { ...published, ...announcements(race, "running"), status: "LOCKED", sequence: 3 } as const;
  }
  // 실행기가 늦어져도 확정 트랜잭션이 끝날 때까지 계산 결과를 순위로 사용하지 않는다.
  if (now < raceEndsAt.getTime() || race.status !== "FINISHED" || !race.finishedAt || now < race.finishedAt.getTime()) {
    return { ...published, ...announcements(race, "running"), status: "RACING", sequence: 4 } as const;
  }
  if (race.resultReason === "ALL_OUT") {
    return {
      ...published, ...announcements(race, "result"), status: "RESULT", sequence: 5,
      resultReason: race.resultReason, refund: "FULL",
    } as const;
  }
  if (!race.winnerRacerId) throw new Error("경기 우승자가 누락되었습니다.");
  const rankings = race.entries.map(({ racerId, finalRank, eliminatedAtTick, eliminatedAtMs }) => {
    if (!finalRank) throw new Error("경기 순위가 누락되었습니다.");
    return { racerId, propId: racerId, rank: finalRank, eliminatedAtTick, eliminatedAtMs };
  }).sort((a, b) => a.rank - b.rank);
  return {
    ...published, ...announcements(race, "result"), status: "RESULT", sequence: 5,
    winnerRacerId: race.winnerRacerId, winnerPropId: race.winnerRacerId, rankings,
  } as const;
}

export type RaceSnapshot = ReturnType<typeof raceSnapshot>;
