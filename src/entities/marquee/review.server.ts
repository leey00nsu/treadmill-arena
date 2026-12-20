import "server-only";

import { and, desc, eq, gt, gte, sql, type SQL } from "drizzle-orm";
import { marqueeReview as reviews, marqueeReviewCall as calls, marqueeReviewJoin, session } from "@/shared/db/schema";
import { MARQUEE_PRICE } from "@/shared/marquee";
import { marqueeInputError, type MarqueeReason } from "@/shared/marquee-input";
import { dailyStatus } from "../wallet/day";
import { lockWallet, type WalletDatabase } from "../wallet/ledger";
import {
  boundReviewCall, findMarqueeOrder, MarqueeError, marqueeFingerprint, type MarqueeApproval, type MarqueeLogin, type MarqueeRequest,
} from "./store.server";
import { databaseTime } from "./timeline";

const DAY = 86_400_000;
const LEASE_MS = 12_000;
type Config = { model: string; policy: string; configured: boolean };
type Claim =
  | { kind: "replay" | "pending" }
  | { kind: "limited"; serverTimeMs: number; dailyUntilMs: number | null; retryAtMs: number }
  | { kind: "failed"; reason: string | null }
  | { kind: "start" | "approved" | "join"; approval: MarqueeApproval };

export function checkApplication(request: MarqueeRequest, points: number) {
  if (request.expectedPrice !== MARQUEE_PRICE) throw new MarqueeError("PRICE_CHANGED");
  if (points < MARQUEE_PRICE) throw new MarqueeError("INSUFFICIENT_POINTS");
  return marqueeInputError(request.message);
}

// Calls are newest first. Only the rolling window may straddle KST midnight.
function reviewLimit(now: Date, times: Date[], dailyLimit: number) {
  const tomorrow = Date.parse(dailyStatus(now, null).nextMidnight);
  const boundary = times[dailyLimit - 1];
  const daily = boundary && +boundary >= tomorrow - DAY ? tomorrow : 0;
  const rolling = times[2] && +times[2] + 60_000 > +now ? +times[2] + 60_000 : 0;
  return { serverTimeMs: +now, dailyUntilMs: daily || null, retryAtMs: Math.max(daily, rolling) };
}

export function reviewRetryAt(now: Date, times: Date[]) {
  return reviewLimit(now, times, 10).retryAtMs;
}

export function createMarqueeReviews(db: WalletDatabase, clock?: () => Date) {
  return {
    claim(login: MarqueeLogin, request: MarqueeRequest, config: Config): Promise<Claim> {
      const userId = login.user.id;
      const { requestId, message } = request;
      const { model, policy, configured } = config;
      return db.transaction(async tx => {
        const { points } = await lockWallet(tx, userId);
        const [active] = await tx.select({ expiresAt: session.expiresAt }).from(session)
          .where(and(eq(session.userId, userId), eq(session.token, login.session.token))).for("share");
        const serverTime = await databaseTime(tx);
        if (!active || active.expiresAt <= serverTime || login.session.expiresAt <= serverTime) {
          throw new MarqueeError("LOGIN_REQUIRED");
        }
        if (await findMarqueeOrder(tx, userId, request)) return { kind: "replay" };
        const reason = checkApplication(request, points);
        if (reason) return { kind: "failed", reason };
        const fingerprint = marqueeFingerprint(message);
        const prior = await boundReviewCall(tx, userId, requestId);
        if (prior && prior.fingerprint !== fingerprint) throw new MarqueeError("KEY_CONFLICT");
        const key = { userId, fingerprint, model, policy };
        const [current] = await tx.select().from(reviews).where(and(
          eq(reviews.userId, userId), eq(reviews.fingerprint, fingerprint), eq(reviews.model, model), eq(reviews.policy, policy),
        ));
        // A failed or superseded attempt cannot turn into a new external call on retransmission.
        if (prior && prior.id !== current?.callId) return { kind: "failed", reason: prior.outcome };
        if (current) {
          const now = clock?.() ?? await databaseTime(tx);
          const approval = { model, policy, callId: current.callId };
          if (current.approvedUntil && current.approvedUntil > now) return { kind: "approved", approval };
          if (current.leaseUntil && current.leaseUntil > now) {
            if (prior) return { kind: "pending" };
            await tx.insert(marqueeReviewJoin).values({ userId, requestId, callId: current.callId });
            return { kind: "join", approval };
          }
        }
        if (prior || !configured) return { kind: "failed", reason: null };

        const { browserHash, guest = false } = login;
        if (guest && !browserHash) throw new MarqueeError("LOGIN_REQUIRED");
        if (browserHash) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${browserHash}, 2))`);
        }
        const now = clock?.() ?? await databaseTime(tx);
        const midnight = Date.parse(dailyStatus(now, null).nextMidnight) - DAY;
        const since = new Date(Math.min(midnight, +now - 60_000));
        const dailyLimit = guest ? 3 : 10;
        // Account usage follows the same ID through promotion. Browser
        // usage keeps the account type at call time, even after a switch.
        async function usage(...filters: SQL[]) {
          const recent = await tx.select({ time: calls.calledAt }).from(calls)
            .where(and(...filters, gte(calls.calledAt, since))).orderBy(desc(calls.calledAt)).limit(dailyLimit);
          return reviewLimit(now, recent.map(r => r.time), dailyLimit);
        }
        const account = await usage(eq(calls.userId, userId));
        const browser = browserHash ? await usage(eq(calls.browserHash, browserHash), eq(calls.guest, guest)) : null;
        const retryAtMs = Math.max(account.retryAtMs, browser?.retryAtMs ?? 0);
        if (retryAtMs) return {
          kind: "limited", serverTimeMs: +now, retryAtMs,
          dailyUntilMs: account.dailyUntilMs ?? browser?.dailyUntilMs ?? null,
        };

        const [{ callId }] = await tx.insert(calls).values({ ...key, requestId, calledAt: now, browserHash, guest })
          .returning({ callId: calls.id });
        const leaseUntil = new Date(+now + LEASE_MS);
        await tx.insert(reviews).values({ ...key, callId, leaseUntil }).onConflictDoUpdate({
          target: [reviews.userId, reviews.fingerprint, reviews.model, reviews.policy],
          set: { callId, leaseUntil, approvedUntil: null },
        });
        return { kind: "start", approval: { model, policy, callId } };
      });
    },

    finish(userId: string, callId: string, outcome: MarqueeReason | "APPROVED" | "UNAVAILABLE") {
      return db.transaction(async tx => {
        await lockWallet(tx, userId);
        const now = clock?.() ?? await databaseTime(tx);
        const owned = and(eq(reviews.callId, callId), eq(reviews.userId, userId), gt(reviews.leaseUntil, now));
        const saved = outcome === "APPROVED"
          ? await tx.update(reviews).set({ approvedUntil: new Date(+now + DAY), leaseUntil: null }).where(owned)
          : await tx.delete(reviews).where(owned);
        const valid = saved.rowCount === 1;
        await tx.update(calls).set({ outcome: valid ? outcome : "EXPIRED" })
          .where(and(eq(calls.id, callId), eq(calls.userId, userId)));
        return valid;
      });
    },

    async outcome(userId: string, callId: string) {
      const [result] = await db.select({ outcome: calls.outcome }).from(calls)
        .where(and(eq(calls.id, callId), eq(calls.userId, userId)));
      return result?.outcome;
    },
  };
}
