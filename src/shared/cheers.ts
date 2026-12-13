export const CHEER_COOLDOWN_MS = 3000;
export const CHEER_COMBO_MS = 2500;
export const CHEER_PHRASES = {
  WIN: "이겨라!!",
  HOLD_ON: "떨어지지 마!!",
  PUSH: "다 밀어버려!",
  ALL_IN: "내 전재산 걸었다",
} as const;

export type CheerRequest = { raceId: string; racerId: string; phrase: keyof typeof CHEER_PHRASES };
export type CheerEvent = CheerRequest & { combo: number; sequence: number; serverTime: string };
