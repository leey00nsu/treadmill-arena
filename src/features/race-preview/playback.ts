import { MathUtils, Quaternion, Vector3 } from "three";
import { decodeReplayGzip } from "@/shared/replay/decode-replay";
import { validateResults } from "@/features/race-simulation/validate-results";
import type { RacerFall } from "@/features/race-simulation/types";
import type { RacerPose, ReplayData } from "@/shared/replay/format";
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
    || result.racerIds.length !== replay.racerIds.length || models.length !== replay.racerIds.length
    || replay.racerIds.some((id, i) => result.racerIds[i] !== id || models[i].id !== id)) {
    throw new Error("경주 결과와 리플레이가 일치하지 않습니다.");
  }
  await validateResults({ models, result, replay });
  return { models, result, replay };
}

function interpolate(a: RacerPose, b: RacerPose, blend: number, visible = true) {
  return {
    visible,
    position: new Vector3().copy(a.position).lerp(b.position, blend),
    rotation: new Quaternion().copy(a.rotation).normalize()
      .slerp(new Quaternion().copy(b.rotation).normalize(), blend),
  };
}

// 연장 배속에서도 착지 표본이 보이도록 짧게 유지한 뒤 표시를 끝낸다.
const CONTACT_HOLD_TICKS = 9;

function sampleFall({ samples }: RacerFall, tick: number, interval: number) {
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
  const eliminated = new Set(eliminations.map((event) => event.racerId));
  // 경기 시계는 종료 틱에 고정한다. 같은 RAF에서 종료를 넘긴 잔여 시간은 낙하에만 쓴다.
  const resultSeconds = Math.max(0, seconds - replay.viewingDurationSeconds);
  const fallTick = tick + resultSeconds * replay.ticksPerSecond;
  const poses = frame.poses.map((pose, i) => {
    const fall = result.falls.find(({ racerId }) => racerId === replay.racerIds[i]);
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
  const rankings = result.rankings.filter(({ racerId }) => ended || eliminated.has(racerId));
  const survivors = replay.racerIds.filter((id) => !eliminated.has(id));
  return { tick, poses, speed, incline, distance, overtime, ended, rankings, survivors };
}

export type RaceSample = ReturnType<typeof sampleRace>;
