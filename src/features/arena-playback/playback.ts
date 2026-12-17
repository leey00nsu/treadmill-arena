import { reportPlayback } from "../../shared/local-dev/telemetry";
import { MathUtils, Quaternion, Vector3 } from "three";
import { decodeReplayGzip } from "@/shared/replay/decode-replay";
import { decodeExternalCollisions, MAX_COLLISION_BYTES, type Collision } from "@/shared/replay/collisions";
import { decodeFalls, MAX_FALL_BYTES } from "@/shared/replay/falls";
import { replayCollider } from "../../entities/racer/base-racers";
import { FLOOR_Y_METERS } from "../race-simulation/track";
import { validateTrackReplay } from "../../shared/replay/track";
import { MAX_REPLAY_BYTES, type ReplayData } from "@/shared/replay/format";
import { sampleReplay } from "@/shared/replay/interpolate";
import type { RacerFall } from "@/shared/replay/result";
import { ALL_OUT_MS, allOutTime, tickCap, simulationTickAtViewingTime } from "@/shared/replay/timing";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import { serverTimeAt, type ArenaSync } from "./sync";

type PublishedRace = Extract<RaceSnapshot, { raceStartsAt: string }>;
type Files = { replay: ReplayData; falls: RacerFall[]; collisions: Collision[]; collisionsExternal?: true };

export type ArenaFrame = ReturnType<typeof sampleReplay> & {
  roundNumber: number;
  raceId: string;
  /** 물리 틱 순서의 목록. 외부 파일을 늦게 받은 경우 수신 시각 이후만 포함한다. */
  collisions: readonly Collision[];
  /** 마지막 착지 표시까지 끝나 공식 결과 연출로 넘어갈 수 있다. */
  complete: boolean;
  allOut?: { kind: "allOut" | "refund"; at: number };
};

export type ArenaPlayback =
  | { status: "idle" | "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; readyBeforeStart: boolean; sample: (monotonicMs: number) => ArenaFrame };

// Content-Length가 없는 CDN 응답도 디코딩 전에 읽기 크기를 제한한다.
async function readFile(url: string, limit: number, signal: AbortSignal, local = false) {
  if (typeof url !== "string" || !url.trim()) throw new Error("중계 파일 주소가 없습니다.");
  const response = await fetch(url, { signal, cache: "no-store", credentials: local ? "same-origin" : "omit", redirect: "error" });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error("중계 파일을 받을 수 없습니다.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    if (Number(response.headers.get("content-length")) > limit) throw new Error("중계 파일 크기가 잘못되었습니다.");
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new Error("중계 파일 크기가 잘못되었습니다.");
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } finally {
    await reader.cancel();
  }
}

async function readJson(url: string, limit: number, signal: AbortSignal): Promise<unknown> {
  const bytes = await readFile(url, limit, signal);
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

async function download(race: PublishedRace, signal: AbortSignal): Promise<Files> {
  // Only a local volume replay can opt into per-login failure injection.
  const local = process.env.NODE_ENV === "development" && !!race.clock && race.replayUrl.startsWith("/api/replays/");
  const [replay, json] = await Promise.all([
    readFile(race.replayUrl, MAX_REPLAY_BYTES + 1024, signal, local).then(decodeReplayGzip),
    // 최대 10명 × 101개 표본과 ID를 포함한 낙하 JSON.
    readJson(race.fallsUrl, MAX_FALL_BYTES, signal),
  ]);
  const { falls, collisions = [], collisionsExternal } = decodeFalls(json, replay);
  return { replay, falls, collisions, collisionsExternal };
}

function validate(race: PublishedRace, { replay, falls }: Files) {
  const invalid = new Error("중계 정보와 리플레이가 일치하지 않습니다.");
  const { timing, entries, eliminations } = race;
  const duration = Date.parse(race.raceEndsAt) - Date.parse(race.raceStartsAt);
  if (!timing || timing.endTick !== replay.endTick || timing.ticksPerSecond !== replay.ticksPerSecond ||
    timing.frameIntervalTicks !== replay.frameIntervalTicks || timing.overtimeStartTick !== replay.overtimeStartTick ||
    timing.overtimePlaybackRate !== replay.overtimePlaybackRate ||
    timing.simulationDurationSeconds !== replay.simulationDurationSeconds ||
    timing.viewingDurationSeconds !== replay.viewingDurationSeconds ||
    Math.abs(duration - replay.viewingDurationSeconds * 1000) >= 1 ||
    entries.length !== replay.racerIds.length ||
    entries.some(({ racerId, laneIndex }, i) => laneIndex !== i || racerId !== replay.racerIds[i]) ||
    !Array.isArray(eliminations) || eliminations.length !== falls.length ||
    (replay.endTick < tickCap(replay.overtimePlaybackRate) && entries.length - falls.length > 1)) throw invalid;

  validateTrackReplay(race.track, replay);
  const starts = new Map(falls.map(fall => [fall.racerId, fall]));
  let previous = 0;
  for (const { racerId, tick, lastValidProgressMeters } of eliminations) {
    const fall = starts.get(racerId);
    if (!fall || tick !== fall.startTick || tick < previous || !Number.isFinite(lastValidProgressMeters)) throw invalid;
    starts.delete(racerId);
    previous = tick;
    // 리플레이의 첫 이탈 프레임과 낙하 원점은 양자화 오차 안에서 같은 자세다.
    const lane = replay.racerIds.indexOf(racerId);
    const frozen = replay.frames[Math.ceil(tick / replay.frameIntervalTicks)].poses[lane];
    const origin = fall.samples[0];
    const rotation = new Quaternion().copy(origin.rotation).normalize();
    if (new Vector3().copy(origin.position).distanceTo(frozen.position) > 0.01 ||
      rotation.angleTo(new Quaternion().copy(frozen.rotation)) > MathUtils.degToRad(0.1)) throw invalid;

    // 현재 공개 편성은 기본 레이서만 사용한다. 표본 간격이 맞아도 착지 전에 잘렸을 수 있다.
    const collider = replayCollider(racerId, entries[lane].glbUrl);
    if (!collider) throw invalid;
    const { points } = collider;
    const landing = fall.samples.at(-1)!;
    rotation.copy(landing.rotation);
    const point = new Vector3();
    let bottom = Infinity;
    for (let i = 0; i < points.length; i += 3) {
      bottom = Math.min(bottom, point.fromArray(points, i).applyQuaternion(rotation).y + landing.position.y);
    }
    if (!Number.isFinite(bottom) || Math.abs(bottom - FLOOR_Y_METERS) > 0.003) throw invalid;
  }
}

function ready(sync: ArenaSync, race: PublishedRace, files: Files, readyBeforeStart: boolean): ArenaPlayback {
  validate(race, files);
  const start = Date.parse(race.raceStartsAt);
  const { replay, falls } = files;
  // The picture also works with muted, missing or unsupported commentary.
  const at = "resultReason" in race ? allOutTime(Date.parse(race.raceEndsAt), replay.endTick, falls) : undefined;
  return {
    status: "ready", readyBeforeStart,
    sample(monotonicMs) {
      const now = serverTimeAt(sync, monotonicMs);
      const seconds = (now - start) / 1000;
      // Before GO the entrance blends toward the exact first sample. Keep
      // the deck stationary until the published race clock starts.
      const frame = sampleReplay(replay, race.eliminations, falls, Math.max(0, seconds));
      if (seconds < 0) frame.speed = 0;
      const complete = frame.ended && falls.every(fall => !frame.poses[replay.racerIds.indexOf(fall.racerId)].visible);
      const allOut: ArenaFrame["allOut"] = !complete || at === undefined || now < at ? undefined
        : now < at + ALL_OUT_MS ? { kind: "allOut", at } : { kind: "refund", at: at + ALL_OUT_MS };
      return { ...frame, ...(allOut && { allOut }), collisions: files.collisions, roundNumber: race.roundNumber, raceId: race.raceId, complete };
    },
  };
}

type Session = {
  sync: ArenaSync;
  race: PublishedRace;
  request: AbortController;
  files?: Files;
  readyBeforeStart?: boolean;
  loading: boolean;
  reported?: ArenaPlayback["status"];
};

export function createArenaPlayback(publish: (sync: ArenaSync, playback: ArenaPlayback) => void) {
  let active: Session | undefined;

  function clear() {
    active?.request.abort();
    active = undefined;
  }

  function notify(session: Session) {
    if (active !== session) return;
    const { sync, race, request, files } = session;
    let state: ArenaPlayback = { status: "loading" };
    if (files) {
      try {
        // Preserve the initial readiness across the LOCKED → RACING snapshot.
        session.readyBeforeStart ??= serverTimeAt(sync, performance.now()) <= Date.parse(race.raceStartsAt);
        state = ready(sync, race, files, session.readyBeforeStart);
      } catch {
        request.abort();
        session.files = undefined;
      }
    }
    if (request.signal.aborted) {
      state = { status: "error", retry() {
        if (active === session) start(session.sync, session.race);
      } };
    }
    if (process.env.NODE_ENV === "development" && state.status !== "idle" && state.status !== session.reported) {
      session.reported = state.status;
      reportPlayback(state.status);
    }
    publish(sync, state);
  }

  async function loadCollisions(session: Session, files: Files, signal: AbortSignal) {
    const { fallsUrl, raceStartsAt } = session.race;
    const url = new URL("collisions.json", new URL(fallsUrl, globalThis.location?.href));
    if (url.username || url.password || !["https:", "http:"].includes(url.protocol)) return;
    const json = await readJson(url.href, MAX_COLLISION_BYTES, signal);
    if (active !== session || signal.aborted) return;
    const collisions = decodeExternalCollisions(json, {
      racerIds: files.replay.racerIds, endTick: files.replay.endTick, falls: files.falls,
    });
    const seconds = (serverTimeAt(session.sync, performance.now()) - Date.parse(raceStartsAt)) / 1000;
    const tick = simulationTickAtViewingTime(seconds, files.replay.endTick, files.replay.overtimePlaybackRate);
    files.collisions = collisions.filter(collision => collision.tick > tick);
  }

  async function load(session: Session) {
    const { request, race } = session;
    const optional = new AbortController();
    const timeout = setTimeout(() => {
      if (session.files) optional.abort();
      else request.abort();
    }, 10_000);
    request.signal.addEventListener("abort", () => clearTimeout(timeout), { once: true });
    try {
      session.files = await download(race, request.signal);
    } catch {
      request.abort();
    }
    notify(session);
    try {
      if (session.files?.collisionsExternal && !request.signal.aborted) {
        await loadCollisions(session, session.files, AbortSignal.any([request.signal, optional.signal]));
      }
    } catch {
      // 충돌 파일만 유실되거나 손상돼도 이미 재생 중인 경기는 유지한다.
    } finally {
      clearTimeout(timeout);
      session.loading = false;
    }
  }

  function start(sync: ArenaSync, race: PublishedRace) {
    clear();
    const session = { sync, race, request: new AbortController(), loading: true };
    active = session;
    void load(session);
    notify(session);
  }

  function update(sync: ArenaSync) {
    const race = sync.snapshot;
    if (race.sequence !== 3 && race.sequence !== 4 && race.status !== "RESULT") {
      clear();
      return publish(sync, { status: "idle" });
    }
    // LOCKED → RACING → RESULT에서도 같은 다운로드를 이어 가되 최신 편성과 시계를 사용한다.
    if (active && active.race.raceId === race.raceId && active.race.roundNumber === race.roundNumber &&
      active.race.replayUrl === race.replayUrl && active.race.fallsUrl === race.fallsUrl) {
      active.sync = sync;
      active.race = race;
      return notify(active);
    }
    start(sync, race);
  }

  return {
    update, clear,
    pause() {
      // 재접속 때 새 스냅샷과 다시 대조할 수 있는 완성된 자료만 보존한다.
      if (active?.loading || !active?.files) clear();
    },
  };
}
