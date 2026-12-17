import type { RaceClock } from "./local-dev/clock";

export const MARQUEE_PRICE = 30;
export const MARQUEE_DURATION_MS = 10_000;

export type MarqueeDisplay = { nickname: string; title: string | null; message: string };
export type MarqueeEstimate = {
  position: number | null;
  waitMs: number;
  startsAtMs: number | null;
};

export type PublicMarquee = {
  revision: number;
  serverTimeMs: number;
  clock?: Pick<RaceClock, "version" | "rate" | "raceMs">;
  paused: boolean;
  active: (MarqueeDisplay & { remainingMs: number; endsAtMs: number | null }) | null;
  waiting: number;
  next: MarqueeEstimate;
};

export type MarqueeReceipt = MarqueeDisplay & {
  id: string;
  requestId: string;
  price: number;
  status: "WAITING" | "ACTIVE" | "COMPLETED" | "CANCELLED";
  acceptedAtMs: number;
  startedAtMs: number | null;
  completedAtMs: number | null;
  cancelledAtMs: number | null;
  remainingMs: number | null;
  queue: MarqueeEstimate | null;
};

// The arena never needs account receipts or the queue estimate.
export type MarqueeEvent = Pick<PublicMarquee, "revision" | "serverTimeMs" | "paused" | "clock"> & {
  active: (NonNullable<PublicMarquee["active"]> & { startedAtMs?: number }) | null;
  hasNext?: boolean;
};

export function newerMarquee(previous: MarqueeEvent | undefined, next: MarqueeEvent) {
  return !previous || (next.serverTimeMs >= previous.serverTimeMs &&
    (next.revision > previous.revision ||
      (next.revision === previous.revision && (next.serverTimeMs > previous.serverTimeMs ||
        (next.clock?.version ?? 0) > (previous.clock?.version ?? 0)))));
}
