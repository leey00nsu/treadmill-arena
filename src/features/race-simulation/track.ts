import { beltSpeedAtTick, type TrackSettings } from "../../shared/replay/track";
import type { TrackHud } from "../../shared/replay/format.js";

export { getTrackSettings, type TrackPreset, type TrackSettings } from "../../shared/replay/track";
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

export function trackHudAtTick(track: TrackSettings, tick: number): TrackHud {
  return {
    beltSpeedMetersPerSecond: beltSpeedAtTick(track, tick),
    inclineDegrees: track.startInclineDegrees,
  };
}
