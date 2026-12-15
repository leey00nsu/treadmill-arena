import { FRAME_INTERVAL_TICKS, RACE_TICK_CAP, type raceTiming } from "./timing";

export type Position = { x: number; y: number; z: number };
export type Rotation = Position & { w: number };
export type RacerPose = { position: Position; rotation: Rotation };
export type TrackHud = { beltSpeedMetersPerSecond: number; inclineDegrees: number };
export type RaceFrame = TrackHud & {
  tick: number;
  /** racerIds 순서로 저장하며 탈락 후에는 이탈 자세를 유지한다. */
  poses: RacerPose[];
};
export type ReplayData = ReturnType<typeof raceTiming> & {
  racerIds: string[];
  frames: RaceFrame[];
};

// v1과 v2는 리틀엔디언이다. 헤더에 이어 UTF-8 ID(길이 1바이트) 목록과 채널별 바이트열을 둔다.
// 헤더: TRPL, 버전·출전자 수·물리 Hz·표본 간격(u8), 종료 틱·프레임 수·연장 시작 틱(없으면 0)·배율(u16).
export const MAGIC = 0x4c505254;
// 같은 바이트 배치를 사용하되 버전별로 허용하는 배율과 최대 길이가 다르다.
export const LEGACY_VERSION = 1;
export const VERSION = 2;
export const HEADER_BYTES = 16;
export const MAX_ID_BYTES = 255;
const MAX_RACERS = 10;

// 채널 순서는 속도·경사(u16, 1/1000 단위), 레이서별 위치 xyz(cm)와 회전 xyzw(모두 i16)다.
// 채널별로 첫 표본은 그대로 쓰고 이후에는 직전 표본과의 차이(mod 65536)를 쓴다.
// 각 채널 안에서 시간순으로 하위 바이트를 모두 쓴 뒤 같은 순서로 상위 바이트를 쓴다.
export const HUD_SCALE = 1000;
export const POSITION_SCALE = 100;
export const ROTATION_SCALE = 32767;
export const POSE_CHANNELS = 7;
export const HUD_CHANNELS = 2;

export function frameCountFor(endTick: number) {
  return Math.ceil(endTick / FRAME_INTERVAL_TICKS) + 1;
}

export function channelCount(racerCount: number) {
  return HUD_CHANNELS + racerCount * POSE_CHANNELS;
}

export const MAX_REPLAY_BYTES = HEADER_BYTES + MAX_RACERS * (1 + MAX_ID_BYTES)
  + frameCountFor(RACE_TICK_CAP) * channelCount(MAX_RACERS) * 2;

export function checkRacerCount(count: number) {
  if (!Number.isInteger(count) || count < 8 || count > MAX_RACERS) {
    throw new Error("Invalid replay racer count.");
  }
}

export function checkRacerIds(ids: string[]) {
  if (new Set(ids).size !== ids.length || ids.some((id) => typeof id !== "string"
    || !id.trim() || id.includes("\0") || id.length > MAX_ID_BYTES || /\p{Surrogate}/u.test(id))) {
    throw new Error("Invalid replay racer IDs.");
  }
}

// q와 -q의 표현을 통일한다. 반올림으로 w가 0이 된 경우에도 같은 순서로 부호를 정한다.
export function rotationSign(x: number, y: number, z: number, w: number) {
  return Math.sign(w || x || y || z);
}
