import { HUD_SCALE, type ReplayData } from "./format";
import { PHYSICS_TICKS_PER_SECOND, REGULATION_END_TICK, tickCap } from "./timing";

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

const legacyPresets = {
  STANDARD: standard,
  STEEP_INCLINE: { ...standard, startInclineDegrees: 5 },
  HIGH_SPEED: { ...standard, beltSpeedMetersPerSecond: 1.75, rampEndSpeedMetersPerSecond: 9 },
  BRAWL: { ...standard, widthMeters: 2.75 },
  SLIPPERY: { ...standard, beltFriction: 0.12 },
};

const current = { ...standard, beltFriction: 0.84 };
const presets = {
  STANDARD: current,
  STEEP_INCLINE: { ...current, startInclineDegrees: 3 },
  HIGH_SPEED: { ...current, startInclineDegrees: 2, beltSpeedMetersPerSecond: 2, rampEndSpeedMetersPerSecond: 10 },
  BRAWL: { ...current, widthMeters: 2.6 },
  SLIPPERY: { ...current, beltFriction: 0.12, beltSpeedMetersPerSecond: 1.25, rampEndSpeedMetersPerSecond: 7.5 },
} satisfies Record<keyof typeof legacyPresets, typeof standard>;

export type TrackPreset = keyof typeof presets;
export const trackPresets = Object.freeze(Object.keys(presets) as TrackPreset[]);
export type TrackSettings = Readonly<typeof standard & {
  preset: TrackPreset;
  /** 이전 편성에는 버전 필드가 없다. */
  version?: 2 | 3;
  regulationMaxSpeedMetersPerSecond: number;
  regulationEndInclineDegrees: number;
}>;

export function getTrackSettings(preset: TrackPreset, revision: "legacy" | "v2" | "current" = "current"): TrackSettings {
  if (typeof preset !== "string" || !Object.hasOwn(presets, preset)) {
    throw new Error(`Unknown race track preset: ${preset}.`);
  }
  if (revision !== "current" && revision !== "legacy" && revision !== "v2") throw new Error("Unknown race track revision.");
  const track = revision === "legacy" ? legacyPresets[preset] : presets[preset];
  return {
    preset,
    ...(revision !== "legacy" && { version: revision === "v2" ? 2 : 3 }),
    ...track,
    regulationMaxSpeedMetersPerSecond: beltSpeedAtTick(track, REGULATION_END_TICK),
    regulationEndInclineDegrees: track.startInclineDegrees,
  };
}

// JSONB의 키 순서와 무관하게 등록된 한 세트와 모든 필드가 일치해야 한다.
export function resolveTrackSettings(preset: TrackPreset, saved: TrackSettings): TrackSettings {
  const expected = getTrackSettings(preset, saved?.version === undefined ? "legacy" : saved.version === 2 ? "v2" : "current");
  const fields = Object.keys(expected) as (keyof TrackSettings)[];
  if (!saved || Object.keys(saved).length !== fields.length ||
      fields.some(key => !Object.hasOwn(saved, key) || saved[key] !== expected[key])) {
    throw new Error("Invalid race track settings.");
  }
  return expected;
}

export function overtimeRate(track: Pick<TrackSettings, "version">) {
  if (track.version === 3) return 2;
  if (track.version === undefined || track.version === 2) return 3;
  throw new Error("Unknown race track revision.");
}

export function beltSpeedAtTick(track: typeof standard & Pick<TrackSettings, "version">, tick: number): number {
  const rampEnd = track.accelerationSeconds * PHYSICS_TICKS_PER_SECOND;
  if (tick <= rampEnd) {
    return track.beltSpeedMetersPerSecond
      + (tick / rampEnd) * (track.rampEndSpeedMetersPerSecond - track.beltSpeedMetersPerSecond);
  }
  const capped = Math.min(tick, tickCap(overtimeRate(track)));
  if (track.version === 3 && capped > REGULATION_END_TICK) {
    return beltSpeedAtTick(track, REGULATION_END_TICK)
      + (capped - REGULATION_END_TICK) / PHYSICS_TICKS_PER_SECOND * 0.4;
  }
  const seconds = (capped - rampEnd) / PHYSICS_TICKS_PER_SECOND;
  return track.rampEndSpeedMetersPerSecond + seconds * track.postRampAccelerationMetersPerSecondSquared;
}

// 반동판은 높이를 유지하고 정규 종료 후 물리 20초 동안 충격량만 선형으로 줄인다.
export function springStrengthAtTick(track: TrackSettings, tick: number) {
  if (track.version !== 3 || tick <= REGULATION_END_TICK) return 1;
  const duration = 20 * PHYSICS_TICKS_PER_SECOND;
  return Math.max(0, (REGULATION_END_TICK + duration - tick) / duration);
}

export function validateTrackReplay(track: TrackSettings, replay: ReplayData) {
  const settings = resolveTrackSettings(track.preset, track);
  if (overtimeRate(settings) !== replay.overtimePlaybackRate) {
    throw new Error("중계 정보와 리플레이 배속이 일치하지 않습니다.");
  }
  // 속도와 경사는 기록 파일의 정수 양자화 오차만 허용한다.
  for (const frame of replay.frames) {
    const speed = beltSpeedAtTick(settings, frame.tick);
    if (Math.abs(speed - frame.beltSpeedMetersPerSecond) > 0.50001 / HUD_SCALE ||
        Math.abs(settings.startInclineDegrees - frame.inclineDegrees) > 0.50001 / HUD_SCALE) {
      throw new Error("중계 정보와 리플레이가 일치하지 않습니다.");
    }
  }
}
