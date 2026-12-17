import { MAX_SPECTATORS } from "./crowd";

export const marqueePhrases = [
  "수박 끝까지 달려!", "벽돌 오늘은 우승하자", "러버덕 힘내!", "바나나 역전 가자",
  "미니카 더 빠르게!", "테니스공 통통 튀어라", "달걀 깨지지 마!", "우유팩 파이팅",
  "청테이프 버텨!", "모두 완주하자!",
] as const;
export const reviewModes = {
  approve: "모의 승인", reject: "모의 반려", delay: "모의 지연", error: "모의 오류", paid: "실제 유료 검수",
};
export type ReviewMode = keyof typeof reviewModes;
export type MarqueeAction = { action: "marquee" } & (
  | { op: "submit"; count: number; phrase: number | "cycle"; review: ReviewMode; intervalMs: number }
  | { op: "cancel"; orderId: string }
);

export function isMarqueeRequest(body: Record<string, unknown>, uuid: RegExp) {
  const fields = Object.keys(body).length;
  const { count, phrase, review, intervalMs, orderId } = body;
  if (body.op === "cancel") return fields === 4 && typeof orderId === "string" && uuid.test(orderId);
  return body.op === "submit" && fields === 7 &&
    typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= MAX_SPECTATORS &&
    (phrase === "cycle" || (typeof phrase === "number" && Number.isInteger(phrase) &&
      phrase >= 0 && phrase < marqueePhrases.length)) &&
    typeof review === "string" && Object.hasOwn(reviewModes, review) &&
    (intervalMs === 0 || (typeof intervalMs === "number" && Number.isInteger(intervalMs) &&
      intervalMs >= 250 && intervalMs <= 10000));
}
