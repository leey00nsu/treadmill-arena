import { MathUtils, Quaternion, Vector3 } from "three";
import { decodeReplayGzip } from "@/shared/replay/decode-replay";
import { FALL_TICK_CAP, FLOOR_Y_METERS, RACE_TICK_CAP } from "@/features/race-simulation/track";
import type { PropFall } from "@/features/race-simulation/types";
import type { PropPose, ReplayData } from "@/shared/replay/format";
import { replayAtViewingTime } from "@/shared/replay/playback";
import type { PreviewOptions, PreviewResponse } from "./contract";

export type Recording = Pick<PreviewResponse, "models" | "result"> & { replay: ReplayData };

export async function requestRace(options: PreviewOptions, signal: AbortSignal): Promise<PreviewResponse> {
  const response = await fetch("/dev/race/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(options),
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error("경주를 계산하지 못했습니다.");
  return response.json();
}

export async function decodeRecording(
  options: PreviewOptions,
  { models, result, replayGzipBase64 }: PreviewResponse,
): Promise<Recording> {
  const replay = await decodeReplayGzip(Uint8Array.from(atob(replayGzipBase64), (c) => c.charCodeAt(0)));
  if (result.track.preset !== options.track || replay.endTick !== result.endTick
    || result.propIds.length !== replay.propIds.length || models.length !== replay.propIds.length
    || replay.propIds.some((id, i) => result.propIds[i] !== id || models[i].id !== id)) {
    throw new Error("경주 결과와 리플레이가 일치하지 않습니다.");
  }
  validateResults({ models, result, replay });
  return { models, result, replay };
}

function validateResults({ models, result, replay }: Recording) {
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

function interpolate(a: PropPose, b: PropPose, blend: number, visible = true) {
  return {
    visible,
    position: new Vector3().copy(a.position).lerp(b.position, blend),
    rotation: new Quaternion().copy(a.rotation).normalize()
      .slerp(new Quaternion().copy(b.rotation).normalize(), blend),
  };
}

// 연장 배속에서도 착지 표본이 보이도록 짧게 유지한 뒤 표시를 끝낸다.
const CONTACT_HOLD_TICKS = 9;

function sampleFall({ samples }: PropFall, tick: number, interval: number) {
  const last = samples.at(-1)!;
  if (tick >= last.tick) return interpolate(last, last, 0, tick < last.tick + CONTACT_HOLD_TICKS - 1e-10);
  const i = Math.floor(tick / interval);
  const a = samples[i];
  const b = samples[i + 1];
  return interpolate(a, b, (tick - a.tick) / (b.tick - a.tick));
}

type Timeline = Pick<Recording, "replay" | "result">;

export function playbackDuration({ replay, result }: Timeline) {
  const remaining = Math.max(0, ...result.falls.map(({ startTick, samples }) =>
    startTick + samples.at(-1)!.tick + CONTACT_HOLD_TICKS - replay.endTick));
  return replay.viewingDurationSeconds + remaining / replay.ticksPerSecond;
}

export function advanceClock(clock: { elapsed: number; playing: boolean }, delta: number, duration: number) {
  if (!clock.playing) return clock;
  const elapsed = Math.min(duration, clock.elapsed + delta);
  return { elapsed, playing: elapsed < duration };
}

export function sampleRace({ replay, result }: Timeline, seconds: number) {
  const { tick, frame, eliminations } = replayAtViewingTime(replay, result.eliminations, seconds);
  const index = Math.floor(frame.tick / replay.frameIntervalTicks);
  const next = replay.frames[index + 1] ?? frame;
  const blend = tick === frame.tick ? 0 : (tick - frame.tick) / (next.tick - frame.tick);
  const eliminated = new Set(eliminations.map((event) => event.propId));
  // 경기 시계는 종료 틱에 고정한다. 같은 RAF에서 종료를 넘긴 잔여 시간은 낙하에만 쓴다.
  const resultSeconds = Math.max(0, seconds - replay.viewingDurationSeconds);
  const fallTick = tick + resultSeconds * replay.ticksPerSecond;
  const poses = frame.poses.map((pose, i) => {
    const fall = result.falls.find(({ propId }) => propId === replay.propIds[i]);
    if (fall && tick >= fall.startTick) {
      return sampleFall(fall, fallTick - fall.startTick, replay.frameIntervalTicks);
    }
    if (fall && next.tick >= fall.startTick) {
      return interpolate(pose, fall.samples[0], (tick - frame.tick) / (fall.startTick - frame.tick));
    }
    return interpolate(pose, next.poses[i], blend);
  });
  const speed = MathUtils.lerp(frame.beltSpeedMetersPerSecond, next.beltSpeedMetersPerSecond, blend);
  const incline = MathUtils.lerp(frame.inclineDegrees, next.inclineDegrees, blend);
  const ended = tick === replay.endTick;
  const overtime = replay.overtimeStartTick !== null && tick >= replay.overtimeStartTick;
  // 기록된 속도 사이를 선형 보간하고 사다리꼴로 적분한다. 마지막 짧은 구간과
  // 연장도 실제 물리 틱을 사용하므로 탐색 방향이나 화면 재생률에 의존하지 않는다.
  let travel = (speed + frame.beltSpeedMetersPerSecond) * (tick - frame.tick);
  for (let i = 1; i < replay.frames.length && replay.frames[i].tick <= frame.tick; i++) {
    const previous = replay.frames[i - 1];
    const current = replay.frames[i];
    travel += (previous.beltSpeedMetersPerSecond + current.beltSpeedMetersPerSecond) * (current.tick - previous.tick);
  }
  const distance = travel / (2 * replay.ticksPerSecond);
  const rankings = result.rankings.filter(({ propId }) => ended || eliminated.has(propId));
  const survivors = replay.propIds.filter((id) => !eliminated.has(id));
  return { tick, poses, speed, incline, distance, overtime, ended, rankings, survivors };
}

export type RaceSample = ReturnType<typeof sampleRace>;
