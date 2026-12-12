import { decodeReplayGzip } from "@/shared/replay/decode-replay";
import { validateResults } from "@/features/race-simulation/validate-results";
import type { ReplayData } from "@/shared/replay/format";
import { CONTACT_HOLD_TICKS, sampleReplay } from "@/shared/replay/interpolate";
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
  const { eliminations, ...frame } = sampleReplay(replay, result.eliminations, result.falls, seconds);
  const eliminated = new Set(eliminations.map((event) => event.racerId));
  const rankings = result.rankings.filter(({ racerId }) => frame.ended || eliminated.has(racerId));
  const survivors = replay.racerIds.filter((id) => !eliminated.has(id));
  return { ...frame, rankings, survivors };
}

export type RaceSample = ReturnType<typeof sampleRace>;
