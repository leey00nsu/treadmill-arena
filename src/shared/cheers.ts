export const CHEER_COOLDOWN_MS = 3000;
export const CHEER_LIFETIME_MS = 2500;
export const GOLDEN_CHEER_PRICE = 10;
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
export type PositivePhrase = keyof typeof cheers;
export type ReactionKind = "cheer" | "boo";

export const GOLDEN_PHRASES = {
  WIN: { icon: "🔮", text: "미래에서 왔다. 이번 판 우승이다!" },
  HOLD_ON: { icon: "✨", text: "기적의 버티기 가즈아아!!" },
  ALL_IN: { icon: "🙏", text: "제발 한 번만 살려줘!!" },
  PUSH: { icon: "💥", text: "다 날려버려! 싹 다!!" },
} as const satisfies Record<PositivePhrase, { icon: string; text: string }>;

export function goldenMessage(phrase: PositivePhrase, name: string) {
  const { icon, text } = GOLDEN_PHRASES[phrase];
  return `${icon} ${name} ${text}`;
}

export function isPhrase(value: unknown): value is Phrase {
  return typeof value === "string" && Object.hasOwn(CHEER_PHRASES, value);
}

export function isPositivePhrase(value: unknown): value is PositivePhrase {
  return typeof value === "string" && Object.hasOwn(cheers, value);
}

export function reactionKind(phrase: Phrase): ReactionKind {
  return Object.hasOwn(boos, phrase) ? "boo" : "cheer";
}

type Cheer = { raceId: string; racerId: string; phrase: Phrase };
export type CheerRequest = Cheer & { proof: string; requestId?: string };
export type GoldenCheerRequest = CheerRequest & {
  golden: true;
  phrase: PositivePhrase;
  requestId: string;
  expectedPrice: number;
  scope: string;
};
export type CheerStatusRequest = { raceId: string; scope: string } & (
  | { requestId?: never; racerId?: never; phrase?: never }
  | Pick<GoldenCheerRequest, "requestId" | "racerId" | "phrase">
);
export type CheerStatus = {
  goldenUsed: boolean;
  retryAtMs: number;
  requestStatus: "accepted" | "conflict" | "missing" | null;
};

type PublicCheer = Cheer & { senderKey: string; nickname: string; sequence: number; serverTime: string };
export type GoldenCheerEvent = PublicCheer & {
  golden: true;
  phrase: PositivePhrase;
  publicId: string;
  avatar: string;
  title: string | null;
};
export type CheerEvent = (PublicCheer & { golden?: false }) | GoldenCheerEvent;

// Compute before dispatch so even SSE arriving ahead of HTTP can be matched.
export async function goldenCheerId(requestId: string) {
  const bytes = new TextEncoder().encode(requestId.toLowerCase());
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export type ViewReport = { raceId: string; proof: string };
