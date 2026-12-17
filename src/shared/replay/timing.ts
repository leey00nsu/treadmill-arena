import type { RacerFall } from "./result";

export const DISPLAY_MS = 15_000;
export const PHYSICS_TICKS_PER_SECOND = 60;
export const CONTACT_HOLD_TICKS = 9;
export const ALL_OUT_MS = 2400;

// Once the belt stops, every remaining fall (including overtime) runs at 1×.
export function allOutTime(raceEndsAt: number, endTick: number, falls: readonly RacerFall[]) {
  const remaining = Math.max(0, ...falls.map(({ startTick, samples }) =>
    startTick + samples.at(-1)!.tick + CONTACT_HOLD_TICKS - endTick));
  return raceEndsAt + Math.ceil(remaining * 1000 / PHYSICS_TICKS_PER_SECOND);
}

export const FALL_TICK_CAP = 300;
export const FRAME_INTERVAL_TICKS = 3;
export const REGULATION_END_TICK = 60 * PHYSICS_TICKS_PER_SECOND;
export const LEGACY_TICK_CAP = 90 * PHYSICS_TICKS_PER_SECOND;
export const RACE_TICK_CAP = 180 * PHYSICS_TICKS_PER_SECOND;

export function tickCap(rate: number) {
  if (rate === 2) return RACE_TICK_CAP;
  if (rate === 3) return LEGACY_TICK_CAP;
  throw new RangeError("Invalid overtime playback rate.");
}

export function viewingSecondsAtTick(tick: number, rate: number): number {
  if (!Number.isFinite(tick) || tick < 0 || tick > tickCap(rate)) {
    throw new RangeError("Invalid replay tick.");
  }
  const regulation = Math.min(tick, REGULATION_END_TICK);
  return (regulation + (tick - regulation) / rate) / PHYSICS_TICKS_PER_SECOND;
}

export function raceTiming(endTick: number, rate: number) {
  if (!Number.isInteger(endTick) || endTick < 1 || endTick > tickCap(rate)) {
    throw new RangeError("Invalid replay end tick.");
  }
  return {
    ticksPerSecond: PHYSICS_TICKS_PER_SECOND,
    frameIntervalTicks: FRAME_INTERVAL_TICKS,
    endTick,
    overtimeStartTick: endTick > REGULATION_END_TICK ? REGULATION_END_TICK : null,
    overtimePlaybackRate: rate,
    simulationDurationSeconds: endTick / PHYSICS_TICKS_PER_SECOND,
    viewingDurationSeconds: viewingSecondsAtTick(endTick, rate),
  };
}

export function matchesRaceTiming(timing: ReturnType<typeof raceTiming>, rate: number) {
  if (!timing || timing.overtimePlaybackRate !== rate) return false;
  const expected = raceTiming(timing.endTick, rate);
  return timing.ticksPerSecond === expected.ticksPerSecond
    && timing.frameIntervalTicks === expected.frameIntervalTicks
    && timing.overtimeStartTick === expected.overtimeStartTick
    && timing.simulationDurationSeconds === expected.simulationDurationSeconds
    && timing.viewingDurationSeconds === expected.viewingDurationSeconds;
}

// 정수 밀리초인 경우 부동소수점 오차로 1ms 늦어지지 않게 한다.
export function viewingMsAtTick(tick: number, rate: number) {
  const ms = viewingSecondsAtTick(tick, rate) * 1000;
  return Math.ceil(ms - ms * Number.EPSILON);
}

/** 프레임 보간에 쓸 수 있도록 물리 틱의 소수 부분을 유지한다. */
export function simulationTickAtViewingTime(viewingSeconds: number, endTick: number, rate: number): number {
  if (!Number.isFinite(viewingSeconds)) throw new RangeError("Invalid replay viewing time.");
  const { viewingDurationSeconds } = raceTiming(endTick, rate);
  if (viewingSeconds >= viewingDurationSeconds) return endTick;
  const elapsed = Math.max(0, viewingSeconds) * PHYSICS_TICKS_PER_SECOND;
  const regulation = Math.min(elapsed, REGULATION_END_TICK);
  const tick = regulation + (elapsed - regulation) * rate;
  // 초 단위로 왕복한 정수 틱이 부동소수점 오차로 직전 프레임에 속하지 않도록 한다.
  const nearest = Math.round(tick);
  return Math.abs(tick - nearest) < 1e-10 ? nearest : tick;
}

export function raceTime(clock: { realMs: number; raceMs: number; rate: number }, realMs: number) {
  return clock.raceMs + Math.max(0, realMs - clock.realMs) * clock.rate;
}
