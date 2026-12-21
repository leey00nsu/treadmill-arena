import { isDailyRound } from "../../shared/daily-round";
import { matchesRaceTiming, raceTime, viewingMsAtTick } from "../../shared/replay/timing";
import { overtimeRate, resolveTrackSettings } from "../../shared/replay/track";
import type { RaceMetrics, RaceSnapshot } from "../race-lifecycle/snapshot";
import { runtimeId } from "../race-lifecycle/runtime-config";
import { pendingThree } from "./announcer";
import { createPoolStore } from "./pool";

export type ArenaSync = {
  snapshot: RaceSnapshot;
  receivedAt: number;
  offsetMs: number;
  floorMs: number;
};

export function serverTimeAt(sync: ArenaSync, monotonicMs: number) {
  const real = realTimeAt(sync, monotonicMs);
  const { clock } = sync.snapshot;
  return Math.max(sync.floorMs, clock ? raceTime(clock, real) : real);
}

export function realTimeAt(sync: ArenaSync, monotonicMs: number) {
  return monotonicMs + sync.offsetMs;
}

export function raceDelay(sync: ArenaSync, ms: number) {
  const rate = sync.snapshot.clock?.rate ?? 1;
  return ms <= 0 ? 0 : rate ? Math.ceil(ms / rate) : Infinity;
}

// 지표는 HUD에만 알린다. 같은 단계의 서버 시각 표본으로 사용하지 않는다.
function createMetricsStore() {
  const listeners = new Set<() => void>();
  let current: RaceMetrics | null = null;
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => current,
    set(next: RaceMetrics | null) {
      if (current === next) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

export type MetricsStore = Pick<ReturnType<typeof createMetricsStore>, "subscribe" | "getSnapshot">;

// A stage may arrive by either transport. Only replace the race data on a
// forward transition so clock corrections don't restart downloads or effects.
export function createArenaSync(timeOrigin = performance.timeOrigin) {
  function measuredOffset(sample: RaceSnapshot, sent: number, received: number) {
    const wall = sample.clock?.sampleMs ?? Date.parse(sample.serverTime);
    // The loopback browser and DB normally share the same epoch. Prefer the
    // monotonic origin only when the DB sample confirms it lies inside this
    // round trip. A busy rendering thread can delay JSON delivery by frames.
    if (sample.clock && wall >= timeOrigin + sent && wall <= timeOrigin + received) return timeOrigin;
    return wall - (sent + received) / 2;
  }

  const pool = createPoolStore();
  const metrics = createMetricsStore();
  let current: ArenaSync | null = null;
  let latestSample = -Infinity;
  let pausedAt: number | null = null;

  function receive(value: unknown, receivedAt: number, sentAt?: number): ArenaSync | null {
    const next = readEnvelope(value);
    const previous = current?.snapshot;
    const sameRound = previous?.roundNumber === next.roundNumber;
    const sameStage = sameRound && previous.sequence === next.sequence;
    const sample = Date.parse(next.serverTime);
    const wall = next.clock?.sampleMs ?? sample;
    const clockChanged = previous?.clock?.version !== next.clock?.version;
    if (sameRound && previous.clock && next.clock && next.clock.version < previous.clock.version) return null;
    if (previous && (next.roundNumber < previous.roundNumber ||
      (sameRound && next.sequence < previous.sequence) ||
      (sameRound && next.raceId !== null && next.raceId !== previous.raceId) ||
      (sameStage && (next.status !== previous.status || (!clockChanged && sample < latestSample))))) return null;

    if (!sameStage || clockChanged) validateDetails(next);
    const runtimeChanged = sameStage && (previous.runtime?.phase !== next.runtime?.phase ||
      previous.runtime?.version !== next.runtime?.version);
    // At equal DB timestamps prefer the ordered stream over an in-flight GET.
    if (runtimeChanged && sample === latestSample && sentAt !== undefined) return null;
    const snapshot = !sameStage || clockChanged ? next : runtimeChanged ? { ...previous, runtime: next.runtime } : previous;
    if (previous?.raceId !== snapshot.raceId) metrics.set(null);
    pool.receive(snapshot, next);
    if (sameStage && !clockChanged && !runtimeChanged && sample === latestSample && sentAt === undefined && pausedAt === null) return null;

    const floorMs = current && sameRound && !clockChanged
      ? pausedAt ?? serverTimeAt(current, receivedAt)
      : -Infinity;
    // SSE has no measured outbound leg. Treat its timestamp as a lower bound
    // until a GET midpoint is available, and never add SSE transit time twice.
    const offsetMs = sentAt === undefined
      ? Math.max(wall - receivedAt, pausedAt === null && current ? current.offsetMs : -Infinity)
      : measuredOffset(next, sentAt, receivedAt);
    current = {
      snapshot,
      receivedAt, offsetMs, floorMs: Math.max(floorMs, sample),
    };
    latestSample = sample;
    pausedAt = null;
    return current;
  }

  return {
    receive, pool, metrics,
    // Only an overtaken sample of the verified stage can calibrate the
    // recovery clock. Never replace its newer snapshot, floor or pool.
    calibrate(sample: RaceSnapshot, receivedAt: number, sentAt: number) {
      const race = current?.snapshot;
      if (!current || !race || race.raceId !== sample.raceId || race.roundNumber !== sample.roundNumber ||
          race.sequence !== sample.sequence || race.status !== sample.status || race.clock?.version !== sample.clock?.version || race.runtime?.version !== sample.runtime?.version ||
          pausedAt !== null || !Number.isFinite(Date.parse(sample.serverTime))) throw new Error("중계 시각 불일치");
      current = { ...current, offsetMs: measuredOffset(sample, sentAt, receivedAt) };
      return current;
    },
    receiveMetrics(value: unknown) {
      const next = value as RaceMetrics;
      if (!current || pausedAt !== null || !next || next.raceId !== current.snapshot.raceId ||
        !Number.isSafeInteger(next.viewerCount) || next.viewerCount < 0 ||
        !Number.isSafeInteger(next.participantCount) || next.participantCount < 0 ||
        (next.raceId === null && next.participantCount !== 0)) return;
      const previous = metrics.getSnapshot();
      if (previous && (next.participantCount < previous.participantCount ||
        (next.viewerCount === previous.viewerCount && next.participantCount === previous.participantCount))) return;
      metrics.set(next);
    },
    receivePool(value: unknown) {
      if (!current || pausedAt !== null) return;
      const locked = typeof value === "object" && value !== null && "status" in value && value.status === "LOCKED";
      if (current.snapshot.status === (locked ? "LOCKED" : "BETTING")) pool.receive(current.snapshot, value);
    },
    pause(at: number) {
      metrics.set(null);
      if (current) pausedAt ??= serverTimeAt(current, at);
    },
  };
}

const sequences = { WAITING: [6], BETTING: [1], LOCKED: [2, 3], RACING: [4], RESULT: [5], CANCELLED: [5] };

// Guard the envelope and fields consumed by the text view before advancing
// the cursor. Replay files have their own validation at the playback boundary.
export function readEnvelope(value: unknown) {
  const race = value as RaceSnapshot;
  if (!race || typeof race.status !== "string" || !Number.isSafeInteger(race.roundNumber) || race.roundNumber < 0 ||
    !Number.isFinite(Date.parse(race.serverTime)) || !Object.hasOwn(sequences, race.status) ||
    !sequences[race.status].includes(race.sequence)) throw new Error("잘못된 중계 상태");
  const c = race.clock;
  if (c !== undefined && (!c || ![c.realMs, c.raceMs, c.sampleMs, c.version].every(Number.isSafeInteger) ||
    ![1, 2].includes(c.speed) || (c.rate !== 0 && c.rate !== c.speed) ||
    typeof c.advancing !== "boolean" || typeof c.resetting !== "boolean")) throw new Error("잘못된 경기 시계");
  const runtime = race.runtime;
  if (runtime !== undefined && (!runtime || !["ACTIVE", "DRAINING", "SWITCHING"].includes(runtime.phase) ||
    (!runtimeId(runtime.version) && !(runtime.phase === "SWITCHING" && runtime.version === null)))) {
    throw new Error("잘못된 업데이트 상태");
  }
  return race;
}

function validateDetails(race: RaceSnapshot) {
  if (race.status !== "RESULT" && ("resultReason" in race || "rankings" in race ||
      "winnerRacerId" in race || "winnerPropId" in race)) throw new Error("확정 전 경기 결과");
  if (race.status === "WAITING") return;
  if (!isDailyRound(race) || typeof race.raceId !== "string" || !Number.isFinite(Date.parse(race.bettingEndsAt)) ||
    typeof race.bettingOpen !== "boolean" || !race.track ||
    !Array.isArray(race.entries) ||
    !race.entries.every(entry => typeof entry?.racerId === "string" &&
      typeof entry.name === "string" && Number.isInteger(entry.laneIndex))) throw new Error("잘못된 편성");
  resolveTrackSettings(race.track.preset, race.track);
  if (race.sequence === 3 || race.sequence === 4 || race.status === "RESULT") {
    const rate = overtimeRate(race.track);
    if (!matchesRaceTiming(race.timing, rate) ||
      Date.parse(race.raceEndsAt) - Date.parse(race.raceStartsAt) !== viewingMsAtTick(race.timing.endTick, rate)) {
      throw new Error("잘못된 경기 시각");
    }
  }
  if (race.status === "RESULT") {
    const entrants = new Set(race.entries.map(entry => entry.racerId));
    if ("resultReason" in race) {
      if (race.resultReason !== "ALL_OUT" || race.refund !== "FULL" || entrants.size !== race.entries.length ||
        Date.parse(race.serverTime) < Date.parse(race.raceEndsAt) ||
        "rankings" in race || "winnerRacerId" in race || "winnerPropId" in race ||
        !Array.isArray(race.eliminations) || race.eliminations.length !== entrants.size ||
        !race.eliminations.every(e => entrants.delete(e?.racerId) && Number.isInteger(e.tick) &&
          e.tick > 0 && e.tick <= race.timing.endTick) ||
        race.eliminations.filter(e => e.tick === race.timing.endTick).length < 2) {
        throw new Error("잘못된 전원 탈락 결과");
      }
      return;
    }
    if (!entrants.has(race.winnerRacerId) || !Array.isArray(race.rankings) ||
      race.rankings.length !== entrants.size || race.rankings[0]?.racerId !== race.winnerRacerId ||
      !race.rankings.every((row, index) => entrants.delete(row?.racerId) && row.rank === index + 1)) {
      throw new Error("잘못된 순위");
    }
  }
}

export function raceStatus(race: RaceSnapshot, now: number) {
  switch (race.status) {
    case "WAITING": return "다음 경기 편성 대기";
    case "BETTING": {
      const seconds = Math.ceil((Date.parse(race.bettingEndsAt) - now) / 1000);
      return race.bettingOpen && seconds > 0 ? `베팅 마감까지 ${seconds}초` : "베팅 마감 · 경기 준비 중";
    }
    case "LOCKED": {
      if (race.sequence === 2) {
        const three = pendingThree(race);
        return three && now >= three.at && now < three.deadline ? "출발까지 3초" : "베팅 마감 · 경기 준비 중";
      }
      const seconds = Math.ceil((Date.parse(race.raceStartsAt) - now) / 1000);
      if (seconds > 3) return "베팅 마감 · 경기 준비 중";
      return seconds > 0 ? `출발까지 ${seconds}초` : "출발 확인 중";
    }
    case "RACING":
      return now >= Date.parse(race.raceEndsAt) ? "결과 확정 대기"
        : `경기 진행 중 · ${Math.max(0, Math.floor((now - Date.parse(race.raceStartsAt)) / 1000))}초`;
    case "RESULT": return "resultReason" in race ? "전원 탈락 · 경기 무효" : "공식 결과";
    case "CANCELLED":
      return race.cancelReason === "PREPARATION_TIMEOUT"
        ? "경기 취소 · 준비 시간 초과" : "경기 취소 · 경기 준비 실패";
  }
}
