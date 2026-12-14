import "server-only";

import { setTimeout as wait } from "node:timers/promises";
import { createMarqueeReviews } from "@/entities/marquee/review.server";
import { createMarqueeStore, type MarqueeLogin, type MarqueeRequest } from "@/entities/marquee/store.server";
import type { WalletDatabase } from "@/entities/wallet/ledger";
import { marqueeReasons, type MarqueeReason } from "@/shared/marquee-input";
import { createMarqueeReviewer } from "./moderation.server";

function failed(reason: string | null) {
  if (reason && Object.hasOwn(marqueeReasons, reason)) {
    return { code: "MESSAGE_REJECTED", reason: reason as MarqueeReason } as const;
  }
  return { code: "REVIEW_UNAVAILABLE" } as const;
}

export function createMarqueeService(
  orders: ReturnType<typeof createMarqueeStore>,
  reviews: ReturnType<typeof createMarqueeReviews>,
  reviewer = createMarqueeReviewer(),
) {
  return {
    list: orders.list, lookup: orders.lookup, cancel: orders.cancel,
    async submit(login: MarqueeLogin, request: MarqueeRequest) {
      const claim = await reviews.claim(login, request, reviewer);
      switch (claim.kind) {
        case "replay":
          return { ...await orders.lookup(login, request), replay: true };
        case "failed": return failed(claim.reason);
        case "limited": return {
          code: "REVIEW_LIMIT", serverTimeMs: claim.serverTimeMs, dailyUntilMs: claim.dailyUntilMs, retryAtMs: claim.retryAtMs,
        } as const;
        case "pending": return { code: "REVIEW_PENDING" } as const;
        case "join": {
          // A distinct explicit purchase may use the in-flight verdict, never start a second call.
          let result: string | null = null;
          for (let i = 0; i < 32 && result === null; i++) {
            await wait(250);
            result = await reviews.outcome(login.user.id, claim.approval.callId);
          }
          if (!result) return { code: "REVIEW_PENDING" } as const;
          if (result !== "APPROVED") return failed(result);
          break;
        }
        case "start": {
          const verdict = await reviewer.review(request.message);
          if (!await reviews.finish(login.user.id, claim.approval.callId, verdict)) return failed(null);
          if (verdict !== "APPROVED") return failed(verdict);
          break;
        }
      }
      return orders.purchase(login, request, claim.approval);
    },
  };
}

export function marqueeService(db: WalletDatabase) {
  return createMarqueeService(createMarqueeStore(db), createMarqueeReviews(db));
}
