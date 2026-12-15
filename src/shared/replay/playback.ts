import type { ReplayData } from "./format.js";
import { FRAME_INTERVAL_TICKS, simulationTickAtViewingTime } from "./timing";

/** 위치와 HUD는 직전 표본에서 읽고, 탈락은 표본 간격과 무관하게 해당 물리 틱에 표시한다. */
export function replayAtViewingTime<Event extends { tick: number }>(
  replay: ReplayData,
  eliminations: readonly Event[],
  viewingSeconds: number,
) {
  const tick = simulationTickAtViewingTime(viewingSeconds, replay.endTick, replay.overtimePlaybackRate);
  const index = tick === replay.endTick ? replay.frames.length - 1 : Math.floor(tick / FRAME_INTERVAL_TICKS);
  return { tick, frame: replay.frames[index], eliminations: eliminations.filter((event) => event.tick <= tick) };
}
