export const DISPLAY_MS = 15_000;
export const PHYSICS_TICKS_PER_SECOND = 60;
export const FALL_TICK_CAP = 300;
export const FRAME_INTERVAL_TICKS = 3;
export const REGULATION_END_TICK = 60 * PHYSICS_TICKS_PER_SECOND;
export const RACE_TICK_CAP = 90 * PHYSICS_TICKS_PER_SECOND;
export const OVERTIME_PLAYBACK_RATE = 3;

export function viewingSecondsAtTick(tick: number): number {
  if (!Number.isFinite(tick) || tick < 0 || tick > RACE_TICK_CAP) {
    throw new RangeError("Invalid replay tick.");
  }
  const regulation = Math.min(tick, REGULATION_END_TICK);
  return (regulation + (tick - regulation) / OVERTIME_PLAYBACK_RATE) / PHYSICS_TICKS_PER_SECOND;
}

export function raceTiming(endTick: number) {
  if (!Number.isInteger(endTick) || endTick < 1 || endTick > RACE_TICK_CAP) {
    throw new RangeError("Invalid replay end tick.");
  }
  return {
    ticksPerSecond: PHYSICS_TICKS_PER_SECOND,
    frameIntervalTicks: FRAME_INTERVAL_TICKS,
    endTick,
    overtimeStartTick: endTick > REGULATION_END_TICK ? REGULATION_END_TICK : null,
    overtimePlaybackRate: OVERTIME_PLAYBACK_RATE,
    simulationDurationSeconds: endTick / PHYSICS_TICKS_PER_SECOND,
    viewingDurationSeconds: viewingSecondsAtTick(endTick),
  };
}

/** 프레임 보간에 쓸 수 있도록 물리 틱의 소수 부분을 유지한다. */
export function simulationTickAtViewingTime(viewingSeconds: number, endTick: number): number {
  if (!Number.isFinite(viewingSeconds)) throw new RangeError("Invalid replay viewing time.");
  const { viewingDurationSeconds } = raceTiming(endTick);
  if (viewingSeconds >= viewingDurationSeconds) return endTick;
  const elapsed = Math.max(0, viewingSeconds) * PHYSICS_TICKS_PER_SECOND;
  const regulation = Math.min(elapsed, REGULATION_END_TICK);
  const tick = regulation + (elapsed - regulation) * OVERTIME_PLAYBACK_RATE;
  // 초 단위로 왕복한 정수 틱이 부동소수점 오차로 직전 프레임에 속하지 않도록 한다.
  const nearest = Math.round(tick);
  return Math.abs(tick - nearest) < 1e-10 ? nearest : tick;
}
