import type { ReplayData } from "../../shared/replay/format";
import { FALL_TICK_CAP, FLOOR_Y_METERS, RACE_TICK_CAP } from "./track";
import type { RaceEntrant, RaceSimulationResult } from "./types";

export async function validateResults({ models, result, replay }: {
  models: readonly Pick<RaceEntrant, "colliderData">[];
  result: Omit<RaceSimulationResult, "frames">;
  replay: ReplayData;
}) {
  const { MathUtils, Quaternion, Vector3 } = await import("three");
  const { falls, eliminations, rankings } = result;
  const invalid = new Error("순위, 탈락 기록과 낙하 자세가 일치하지 않습니다.");
  if (!Array.isArray(falls) || !Array.isArray(eliminations) || falls.length !== eliminations.length
    || !Array.isArray(rankings) || rankings.length !== replay.propIds.length) throw invalid;
  const events = new Map(eliminations.map((event) => [event.propId, event]));
  const unranked = new Set(replay.propIds);
  if (events.size !== falls.length || events.size > unranked.size
    || (replay.endTick < RACE_TICK_CAP && unranked.size - events.size > 1)) throw invalid;

  // 생존자가 먼저 오고, 같은 틱에 탈락하면 마지막 유효 위치가 앞선 쪽이 우선한다.
  for (const [i, { propId, rank, eliminatedAtTick, progressMeters }] of rankings.entries()) {
    const event = events.get(propId);
    if (!unranked.delete(propId) || rank !== i + 1 || !Number.isFinite(progressMeters)
      || eliminatedAtTick !== (event?.tick ?? null)
      || (event && event.lastValidProgressMeters !== progressMeters)) throw invalid;
    if (i === 0) continue;
    const previous = rankings[i - 1];
    if ((eliminatedAtTick ?? Infinity) > (previous.eliminatedAtTick ?? Infinity)
      || (eliminatedAtTick === previous.eliminatedAtTick && progressMeters > previous.progressMeters)) throw invalid;
  }
  const interval = replay.frameIntervalTicks;
  for (const { propId, startTick, samples } of falls) {
    const index = replay.propIds.indexOf(propId);
    if (index < 0 || events.get(propId)?.tick !== startTick || !Number.isInteger(startTick)
      || startTick < 1 || startTick > replay.endTick || !Array.isArray(samples)
      || samples.length < 2 || samples.length > Math.ceil(FALL_TICK_CAP / interval) + 1) throw invalid;
    events.delete(propId);
    const last = samples.at(-1)!;
    if (!Number.isInteger(last.tick) || last.tick < 1 || last.tick > FALL_TICK_CAP
      || samples.length !== Math.ceil(last.tick / interval) + 1) throw invalid;
    for (const [i, { tick, position: p, rotation: q }] of samples.entries()) {
      if (tick !== Math.min(i * interval, last.tick)
        || ![p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite)
        || Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) > 1e-5) throw invalid;
    }
    // v1은 이탈 자세를 이후 프레임에 고정한다. 양자화 오차와 쿼터니언의 두 부호를 허용한다.
    const frozen = replay.frames[Math.ceil(startTick / interval)].poses[index];
    if (new Vector3().copy(samples[0].position).distanceTo(frozen.position) > 0.01
      || new Quaternion().copy(samples[0].rotation).normalize().angleTo(
        new Quaternion().copy(frozen.rotation)) > MathUtils.degToRad(0.1)) throw invalid;

    // 마지막 표본을 잘라 내도 간격이 맞을 수 있어 실제 hull의 최저점까지 검사한다.
    const points = models[index].colliderData.points;
    const rotation = new Quaternion().copy(last.rotation);
    const point = new Vector3();
    let bottom = Infinity;
    for (let i = 0; i < points.length; i += 3) {
      bottom = Math.min(bottom, point.fromArray(points, i).applyQuaternion(rotation).y + last.position.y);
    }
    if (!Number.isFinite(bottom) || Math.abs(bottom - FLOOR_Y_METERS) > 0.003) throw invalid;
  }
}
