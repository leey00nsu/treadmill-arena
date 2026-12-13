export const CHEER_COOLDOWN_MS = 3000;
export const CHEER_LIFETIME_MS = 2500;
const cheers = {
  WIN: "이겨라!!",
  HOLD_ON: "떨어지지 마!!",
  PUSH: "다 밀어버려!",
  ALL_IN: "내 전재산 걸었다",
} as const;

const boos = {
  BOO: "우우우~",
  SLIP: "미끄러져라!",
  TIRED: "힘 빠졌냐!",
  GO_HOME: "집에 가라!",
} as const;

export const CHEER_PHRASES = { ...cheers, ...boos };
export type Phrase = keyof typeof CHEER_PHRASES;
export type ReactionKind = "cheer" | "boo";

export function isPhrase(value: unknown): value is Phrase {
  return typeof value === "string" && Object.hasOwn(CHEER_PHRASES, value);
}

export function reactionKind(phrase: Phrase): ReactionKind {
  return Object.hasOwn(boos, phrase) ? "boo" : "cheer";
}

type Cheer = { raceId: string; racerId: string; phrase: Phrase };
export type CheerRequest = Cheer & { proof: string; requestId?: string };
export type CheerEvent = Cheer & { senderKey: string; nickname: string; sequence: number; serverTime: string };

export type ViewReport = { raceId: string; proof: string };
