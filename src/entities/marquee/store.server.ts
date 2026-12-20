import "server-only";

import { createHash } from "node:crypto";
import { and, count, desc, eq, gt, lt, sql } from "drizzle-orm";
import {
  marqueeOrder as orders, marqueeReview as review, marqueeReviewCall, marqueeReviewJoin, playerProfile, session, user,
} from "../../shared/db/schema";
import { MARQUEE_DURATION_MS, MARQUEE_PRICE, type MarqueeReceipt } from "../../shared/marquee";
import { isPublicNickname } from "../../shared/nickname/policy";
import { recordAchievementActivity } from "../achievements/store.server";
import { audienceCatalog, audienceItemId } from "../collection/catalog";
import { CollectionError, readCollection } from "../collection/store";
import { readProfile } from "../player-profile/store";
import { changePoints, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import { parseWalletCursor } from "../wallet/store";
import { estimate } from "./clock";
import { databaseTime, publicSnapshot, withMarquee, type Board, type Order } from "./timeline";

export { readPublicMarquee } from "./timeline";
export const MARQUEE_PAGE_SIZE = 10;
export type MarqueeLogin = { guest?: boolean; browserHash?: string; user: { id: string }; session: { token: string; expiresAt: Date } };
export type MarqueeRequest = { requestId: string; message: string; expectedPrice: number };
export type MarqueeApproval = { model: string; policy: string; callId: string };

export class MarqueeError extends Error {
  constructor(readonly code: "LOGIN_REQUIRED" | "KEY_CONFLICT" | "PRICE_CHANGED" | "APPROVAL_REQUIRED" |
    "NOT_FOUND" | "NOT_WAITING" | "INSUFFICIENT_POINTS") {
    super(code);
  }
}

// Called under the account lock, both on claim and immediately before purchase.
export async function boundReviewCall(tx: WalletTransaction, userId: string, requestId: string) {
  const calls = marqueeReviewCall;
  const joins = marqueeReviewJoin;
  const [original] = await tx.select().from(calls).where(and(eq(calls.userId, userId), eq(calls.requestId, requestId)));
  if (original) return original;
  const [joined] = await tx.select({ call: calls }).from(joins)
    .innerJoin(calls, and(eq(calls.id, joins.callId), eq(calls.userId, joins.userId)))
    .where(and(eq(joins.userId, userId), eq(joins.requestId, requestId)));
  return joined?.call;
}

export function marqueeFingerprint(message: string) {
  return createHash("sha256").update(message, "utf8").digest("hex");
}

async function display(tx: WalletTransaction, login: MarqueeLogin) {
  await readProfile(tx, login);
  const [{ nickname }] = await tx.select({ nickname: playerProfile.nickname }).from(playerProfile)
    .where(eq(playerProfile.userId, login.user.id)).for("share");
  if (!isPublicNickname(nickname)) throw new Error("Invalid marquee nickname");
  const { equipped } = await readCollection(tx, login).catch(error => {
    if (error instanceof CollectionError && error.code === "LOGIN_REQUIRED") throw new MarqueeError("LOGIN_REQUIRED");
    throw error;
  });
  const id = audienceItemId("title", equipped.title, true);
  return { nickname, title: audienceCatalog.find(item => item.id === id)?.name ?? null };
}

async function receipt(tx: WalletTransaction, board: Board, order: Order): Promise<MarqueeReceipt> {
  let queue = null;
  if (order.status === "WAITING") {
    const [{ ahead }] = await tx.select({ ahead: count() }).from(orders)
      .where(and(eq(orders.status, "WAITING"), lt(orders.sequence, order.sequence)));
    queue = estimate(board.now, board.paused, board.remainingMs, ahead);
  }
  return {
    id: order.id, requestId: order.requestId, nickname: order.nickname, title: order.title,
    message: order.message, price: order.price, status: order.status, queue,
    acceptedAtMs: +order.acceptedAt, startedAtMs: order.startedAt?.getTime() ?? null,
    completedAtMs: order.completedAt?.getTime() ?? null, cancelledAtMs: order.cancelledAt?.getTime() ?? null,
    remainingMs: order.status === "ACTIVE" ? board.remainingMs : null,
  };
}

export async function findMarqueeOrder(tx: WalletTransaction, userId: string, request: MarqueeRequest | string) {
  const key = typeof request === "string" ? request : request.requestId;
  const [order] = await tx.select().from(orders)
    .where(and(eq(orders.userId, userId), eq(orders.requestId, key)));
  if (order && typeof request !== "string" && (order.message !== request.message || order.price !== request.expectedPrice)) {
    throw new MarqueeError("KEY_CONFLICT");
  }
  return order;
}

async function transfer(tx: WalletTransaction, order: Order, refund: boolean, at: Date) {
  const change = await changePoints(tx, {
    userId: order.userId, referenceId: order.id, amount: order.price, createdAt: at,
    type: refund ? "MARQUEE_REFUND" : "MARQUEE_PURCHASE", direction: refund ? "credit" : "debit",
    description: refund ? "전광판 광고 취소 환급" : "전광판 광고 구매",
  });
  if (!change.applied) throw new Error("Unexpected marquee ledger entry");
  return change.points;
}

export function createMarqueeStore(db: Pick<WalletDatabase, "transaction">, clock?: () => Date) {
  function personal<T>(login: MarqueeLogin, work: (tx: WalletTransaction, board: Board, points: number) => Promise<T>) {
    const owner = login.user.id;
    return withMarquee(db, { owner, clock }, async (tx, board) => {
      const condition = and(eq(session.userId, owner), eq(session.token, login.session.token));
      const [account] = await tx.select({
        points: user.points, expiresAt: session.expiresAt, now: sql`clock_timestamp()`.mapWith(orders.acceptedAt),
      }).from(user).innerJoin(session, eq(session.userId, user.id)).where(condition);
      if (!account || account.expiresAt <= account.now || login.session.expiresAt <= account.now) {
        throw new MarqueeError("LOGIN_REQUIRED");
      }
      const result = await work(tx, board, account.points);
      // A logout during a blocked write wins. Do not trust a prior API read.
      const [active] = await tx.select({ expiresAt: session.expiresAt }).from(session).where(condition).for("share");
      const now = await databaseTime(tx);
      if (!active || active.expiresAt <= now || login.session.expiresAt <= now) throw new MarqueeError("LOGIN_REQUIRED");
      return result;
    });
  }

  return {
    list(login: MarqueeLogin, cursor?: string) {
      const before = cursor === undefined ? undefined : parseWalletCursor(cursor);
      return personal(login, async (tx, board, points) => {
        const rows = await tx.select().from(orders).where(and(eq(orders.userId, login.user.id),
          before === undefined ? undefined : lt(orders.sequence, before)))
          .orderBy(desc(orders.sequence)).limit(MARQUEE_PAGE_SIZE + 1);
        const page = rows.slice(0, MARQUEE_PAGE_SIZE);
        const items = [];
        for (const order of page) items.push(await receipt(tx, board, order));
        const nextCursor = rows.length > page.length ? page[page.length - 1].sequence.toString() : null;
        return { points, items, nextCursor, display: await display(tx, login), marquee: await publicSnapshot(tx, board) };
      });
    },

    lookup(login: MarqueeLogin, request: MarqueeRequest | string) {
      return personal(login, async (tx, board, points) => {
        const order = await findMarqueeOrder(tx, login.user.id, request);
        return { points, order: order ? await receipt(tx, board, order) : null, marquee: await publicSnapshot(tx, board) };
      });
    },

    purchase(login: MarqueeLogin, request: MarqueeRequest, approval: MarqueeApproval) {
      const userId = login.user.id;
      return personal(login, async (tx, board, points) => {
        const prior = await findMarqueeOrder(tx, userId, request);
        if (prior) {
          return { points, order: await receipt(tx, board, prior), replay: true, marquee: await publicSnapshot(tx, board) };
        }
        if (request.expectedPrice !== MARQUEE_PRICE) throw new MarqueeError("PRICE_CHANGED");
        if (points < MARQUEE_PRICE) throw new MarqueeError("INSUFFICIENT_POINTS");
        const { requestId, message } = request;
        // A concurrent cache hit must not reuse a key already bound to a different review.
        const bound = await boundReviewCall(tx, userId, requestId);
        if (bound && bound.id !== approval.callId) throw new MarqueeError("KEY_CONFLICT");
        const [approved] = await tx.select({ id: review.callId }).from(review).where(and(
          eq(review.userId, userId), eq(review.fingerprint, marqueeFingerprint(message)), eq(review.model, approval.model),
          eq(review.policy, approval.policy), eq(review.callId, approval.callId), gt(review.approvedUntil, new Date(board.realMs)),
        )).for("share");
        if (!approved) throw new MarqueeError("APPROVAL_REQUIRED");
        const acceptedAt = new Date(board.now);
        const start = !board.paused && !board.active;
        const [order] = await tx.insert(orders).values({
          userId, requestId, message, price: MARQUEE_PRICE, ...await display(tx, login),
          acceptedAt, status: start ? "ACTIVE" : "WAITING", startedAt: start ? acceptedAt : null,
        }).returning();
        points = await transfer(tx, order, false, acceptedAt);
        if (start) {
          board.active = order;
          board.remainingMs = MARQUEE_DURATION_MS;
        }
        board.revision++;
        return { points, order: await receipt(tx, board, order), replay: false, marquee: await publicSnapshot(tx, board) };
      });
    },

    async cancel(login: MarqueeLogin, id: string) {
      const result = await personal(login, async (tx, board, points) => {
        let [order] = await tx.select().from(orders).where(and(eq(orders.id, id), eq(orders.userId, login.user.id)));
        if (!order) throw new MarqueeError("NOT_FOUND");
        const replay = order.status === "CANCELLED";
        if (!replay && order.status !== "WAITING") return null;
        if (!replay) {
          const cancelledAt = new Date(board.now);
          [order] = await tx.update(orders).set({ status: "CANCELLED", cancelledAt })
            .where(and(eq(orders.id, id), eq(orders.status, "WAITING"))).returning();
          points = await transfer(tx, order, true, cancelledAt);
          await recordAchievementActivity(tx, login.user.id, "marquee-refund:" + order.id,
            { type: "refund", balanceAfter: points }, cancelledAt);
          board.revision++;
        }
        return { points, order: await receipt(tx, board, order), replay, marquee: await publicSnapshot(tx, board) };
      });
      // Preserve a start confirmed by the same transition, even if cancellation lost.
      if (!result) throw new MarqueeError("NOT_WAITING");
      return result;
    },
  };
}
