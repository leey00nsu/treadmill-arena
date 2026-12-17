import { marqueePhrases, type MarqueeAction, type ReviewMode } from "@/shared/local-dev/marquee";
import { MARQUEE_PRICE } from "@/shared/marquee";

export type MarqueeCommand = MarqueeAction & { requestId: string };
type Submission = Extract<MarqueeCommand, { op: "submit" }>;
type Spectator = { userId: string; key: string };
type Outcome = "accepted" | "departed" | "poor" | "rejected" | "delayed" | "failed" | "limited";
export const REVIEW_DELAY_MS = 3000;

export function planMarquee(command: Submission, viewers: Spectator[], now: number) {
  const { count, review, phrase, requestId } = command;
  const remaining = viewers.slice(0, count).map((viewer, index) => ({
    ...viewer, request: { requestId, expectedPrice: MARQUEE_PRICE,
      message: marqueePhrases[phrase === "cycle" ? index % marqueePhrases.length : phrase] },
  }));
  const result = { review, requested: count, shortage: count - remaining.length, accepted: 0, departed: 0,
    poor: 0, rejected: 0, delayed: 0, failed: 0, limited: 0 };
  return { command, remaining, result, due: now + (review === "delay" ? REVIEW_DELAY_MS : 0) };
}

export type MarqueeBatch = ReturnType<typeof planMarquee>;
type Application = MarqueeBatch["remaining"][number];

export async function sendMarquee(batch: MarqueeBatch, active: Map<string, string>, now: () => number,
  purchase: (item: Application, review: Extract<ReviewMode, "approve" | "paid">) => Promise<Outcome>): Promise<MarqueeBatch> {
  const { command, due } = batch;
  const result = { ...batch.result };
  const remaining = batch.remaining.filter(item => active.get(item.userId) === item.key);
  result.departed += batch.remaining.length - remaining.length;
  if (now() < due || !remaining.length) return { ...batch, remaining, result };

  // Preserve the admission order, even when different reviews take different amounts of time.
  const { review, intervalMs } = command;
  const limit = intervalMs || review === "paid" ? 1 : 10;
  for (const item of remaining.splice(0, limit)) {
    switch (review) {
      case "reject": result.rejected++; break;
      case "delay": result.delayed++; break;
      case "error": result.failed++; break;
      case "approve": case "paid": result[await purchase(item, review)]++; break;
    }
  }
  return { command, remaining, result, due: now() + intervalMs };
}
