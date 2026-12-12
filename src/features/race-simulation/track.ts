import { PHYSICS_TICKS_PER_SECOND, RACE_TICK_CAP, REGULATION_END_TICK } from "../../shared/replay/timing";
import type { TrackHud } from "../../shared/replay/format.js";

export type { TrackHud } from "../../shared/replay/format.js";
export {
  FRAME_INTERVAL_TICKS,
  OVERTIME_PLAYBACK_RATE,
  PHYSICS_TICKS_PER_SECOND,
  RACE_TICK_CAP,
  raceTiming,
  REGULATION_END_TICK,
} from "../../shared/replay/timing";

export const FLOOR_Y_METERS = -3;
export const FALL_TICK_CAP = 300;
export const DROP_BELOW_TRACK_METERS = 0.5;

export const RAIL_HEIGHT_METERS = 0.14;
export const RAIL_WIDTH_METERS = 0.15;
export const LIP_HEIGHT_METERS = 0.11;
export const LIP_DEPTH_METERS = 0.1;

const standard = {
  lengthMeters: 9,
  widthMeters: 5,
  beltSpeedMetersPerSecond: 1,
  rampEndSpeedMetersPerSecond: 7,
  postRampAccelerationMetersPerSecondSquared: 0.1,
  accelerationSeconds: 20,
  startInclineDegrees: 1,
  beltFriction: 0.75,
};

const presets = {
  STANDARD: standard,
  STEEP_INCLINE: { ...standard, startInclineDegrees: 5 },
  HIGH_SPEED: { ...standard, beltSpeedMetersPerSecond: 1.75, rampEndSpeedMetersPerSecond: 9 },
  BRAWL: { ...standard, widthMeters: 2.75 },
  SLIPPERY: { ...standard, beltFriction: 0.12 },
};

export type TrackPreset = keyof typeof presets;
export type TrackSettings = Readonly<typeof standard & {
  preset: TrackPreset;
  regulationMaxSpeedMetersPerSecond: number;
  regulationEndInclineDegrees: number;
}>;

export function getTrackSettings(preset: TrackPreset): TrackSettings {
  if (typeof preset !== "string" || !Object.hasOwn(presets, preset)) {
    throw new Error(`Unknown race track preset: ${preset}.`);
  }
  const track = presets[preset];
  return {
    preset,
    ...track,
    regulationMaxSpeedMetersPerSecond: beltSpeedAtTick(track, REGULATION_END_TICK),
    regulationEndInclineDegrees: track.startInclineDegrees,
  };
}

function beltSpeedAtTick(track: typeof standard, tick: number) {
  const rampEnd = track.accelerationSeconds * PHYSICS_TICKS_PER_SECOND;
  if (tick <= rampEnd) {
    return track.beltSpeedMetersPerSecond
      + (tick / rampEnd) * (track.rampEndSpeedMetersPerSecond - track.beltSpeedMetersPerSecond);
  }
  // 정규 종료 시점에도 두 번째 구간의 가속률과 경과 시간을 그대로 이어 간다.
  const seconds = (Math.min(tick, RACE_TICK_CAP) - rampEnd) / PHYSICS_TICKS_PER_SECOND;
  return track.rampEndSpeedMetersPerSecond + seconds * track.postRampAccelerationMetersPerSecondSquared;
}

export function trackHudAtTick(track: TrackSettings, tick: number): TrackHud {
  return {
    beltSpeedMetersPerSecond: beltSpeedAtTick(track, tick),
    inclineDegrees: track.startInclineDegrees,
  };
}
