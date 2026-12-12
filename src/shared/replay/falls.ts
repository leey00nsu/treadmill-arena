import { decodeCollisions, type Collision } from "./collisions";
import type { ReplayData } from "./format";
import type { RacerFall, RaceSimulationResult } from "./result";
import { FALL_TICK_CAP, FRAME_INTERVAL_TICKS } from "./timing";

export const MAX_FALL_BYTES = 512 * 1024;

type FallsFile = Pick<RaceSimulationResult, "racerIds" | "endTick" | "falls">;

type DecodedFalls = FallsFile & { collisions?: Collision[]; collisionsExternal?: true };

// 기존 관전 클라이언트를 위해 게시 파일에만 두 표기를 함께 넣는다.
export function publicFalls({ racerIds, endTick, falls, collisions }: FallsFile & Pick<RaceSimulationResult, "collisions">) {
  return {
    racerIds, propIds: racerIds, endTick,
    ...(collisions ? { collisions } : {}),
    falls: falls.map(({ racerId, startTick, samples }) => ({ racerId, propId: racerId, startTick, samples })),
  };
}

export function isFallSamples(samples: unknown): samples is RacerFall["samples"] {
  if (!Array.isArray(samples) || samples.length < 2
    || samples.length > Math.ceil(FALL_TICK_CAP / FRAME_INTERVAL_TICKS) + 1) return false;
  const end = samples.at(-1)?.tick;
  if (!Number.isInteger(end) || end < 1 || end > FALL_TICK_CAP
    || samples.length !== Math.ceil(end / FRAME_INTERVAL_TICKS) + 1) return false;
  return samples.every((sample, i) => {
    const p = sample?.position;
    const q = sample?.rotation;
    return sample?.tick === Math.min(i * FRAME_INTERVAL_TICKS, end)
      && [p?.x, p?.y, p?.z, q?.x, q?.y, q?.z, q?.w].every(Number.isFinite)
      && Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) <= 1e-5;
  });
}

// 이전에 게시된 객체도 같은 v1 리플레이의 출전 순서와 종료 틱에 맞춰 읽는다.
export function decodeFalls(value: unknown, replay: Pick<ReplayData, "racerIds" | "endTick">): DecodedFalls {
  const invalid = new Error("레이서 낙하 기록과 리플레이가 일치하지 않습니다.");
  const { racerIds, endTick } = replay;
  if (!value || typeof value !== "object" || !("endTick" in value) || value.endTick !== endTick
    || !("falls" in value) || !Array.isArray(value.falls) || value.falls.length > racerIds.length) throw invalid;

  const matches = (ids: unknown) => Array.isArray(ids) && ids.length === racerIds.length
    && racerIds.every((id, i) => ids[i] === id);
  if (!("racerIds" in value || "propIds" in value)
    || ("racerIds" in value && !matches(value.racerIds))
    || ("propIds" in value && !matches(value.propIds))) throw invalid;

  const remaining = new Set(racerIds);
  const falls = value.falls.map((fall): RacerFall => {
    if (!fall || typeof fall !== "object") throw invalid;
    const { racerId = fall.propId, startTick, samples } = fall;
    if (("propId" in fall && fall.propId !== racerId) || !remaining.delete(racerId)
      || !Number.isInteger(startTick) || startTick < 1 || startTick > endTick
      || !isFallSamples(samples)) throw invalid;
    return { racerId, startTick, samples };
  });
  const file: DecodedFalls = { racerIds, endTick, falls };
  // 낙하 검증을 통과한 뒤에만 선택 필드를 읽는다. 두 출처가 섞이면 둘 다 무시한다.
  if ("collisionsExternal" in value) {
    if (value.collisionsExternal === true && !("collisions" in value)) file.collisionsExternal = true;
    else file.collisions = [];
  } else if ("collisions" in value) {
    file.collisions = decodeCollisions(value.collisions, file);
  }
  return file;
}
