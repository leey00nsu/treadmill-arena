import "server-only";

import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { pointLedger, user } from "@/shared/db/schema";
import { dailyStatus } from "./day";

export type WalletSession = { user: { id: string } };
export type WalletDatabase = ReturnType<typeof createDatabaseConnection>["db"];
export type WalletTransaction = Parameters<Parameters<WalletDatabase["transaction"]>[0]>[0];

const MAX_POINTS = 2_147_483_647;
const PAGE_SIZE = 20;

export type PointChange = {
  userId: string;
  type: string;
  referenceId: string;
  description: string;
  direction: "credit" | "debit";
  amount: number;
  createdAt?: Date;
};

export class WalletError extends Error {
  constructor(readonly code: "INVALID_CHANGE" | "ACCOUNT_MISSING" | "KEY_CONFLICT" |
    "INSUFFICIENT_POINTS" | "BALANCE_LIMIT" | "INVALID_CURSOR") {
    super(code);
  }
}

export function signedAmount({ direction, amount }: Pick<PointChange, "direction" | "amount">) {
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_POINTS ||
      (direction !== "credit" && direction !== "debit")) {
    throw new WalletError("INVALID_CHANGE");
  }
  return direction === "credit" ? amount : -amount;
}

// Reward eligibility must be checked under this lock. Lock multiple accounts in ID order.
export async function lockWallet(tx: WalletTransaction, userId: string) {
  const [account] = await tx.select({ points: user.points, lastDailyClaimAt: user.lastDailyClaimAt })
    .from(user).where(eq(user.id, userId)).for("update");
  if (!account) throw new WalletError("ACCOUNT_MISSING");
  return account;
}

const entryFields = {
  id: pointLedger.id,
  type: pointLedger.type,
  amount: pointLedger.amount,
  balanceAfter: pointLedger.balanceAfter,
  referenceId: pointLedger.referenceId,
  description: pointLedger.description,
  createdAt: pointLedger.createdAt,
};

function serializeEntry(entry: Omit<typeof pointLedger.$inferSelect, "userId">) {
  return { ...entry, id: entry.id.toString(), createdAt: entry.createdAt.toISOString() };
}

// The caller owns the transaction, including any related business updates.
export async function changePoints(tx: WalletTransaction, change: PointChange) {
  const { userId, type, referenceId, description, createdAt } = change;
  const amount = signedAmount(change);
  if (!type.trim() || !referenceId.trim() || !description.trim()) throw new WalletError("INVALID_CHANGE");

  const account = await lockWallet(tx, userId);
  const [existing] = await tx.select(entryFields).from(pointLedger).where(and(
    eq(pointLedger.userId, userId), eq(pointLedger.type, type), eq(pointLedger.referenceId, referenceId),
  ));
  if (existing) {
    // The server timestamp belongs to the first write, even if a retry arrives later.
    if (existing.amount !== amount || existing.description !== description) throw new WalletError("KEY_CONFLICT");
    return { applied: false, points: account.points, entry: serializeEntry(existing) };
  }

  const [updated] = await tx.update(user).set({ points: sql`${user.points} + ${amount}` })
    .where(and(eq(user.id, userId), amount < 0 ? gte(user.points, -amount) : lte(user.points, MAX_POINTS - amount)))
    .returning({ points: user.points });
  if (!updated) throw new WalletError(amount < 0 ? "INSUFFICIENT_POINTS" : "BALANCE_LIMIT");

  const [entry] = await tx.insert(pointLedger).values({
    userId, type, referenceId, description, amount, balanceAfter: updated.points, createdAt,
  }).returning(entryFields);
  return { applied: true, points: updated.points, entry: serializeEntry(entry) };
}

export function parseWalletCursor(cursor: string) {
  if (!/^[1-9][0-9]{0,18}$/.test(cursor) || BigInt(cursor) > BigInt("9223372036854775807")) {
    throw new WalletError("INVALID_CURSOR");
  }
  return BigInt(cursor);
}

// Use the authenticated session only. The join keeps balance and history on one MVCC snapshot.
export async function readWallet(db: WalletDatabase, session: WalletSession, cursor?: string) {
  const before = cursor === undefined ? undefined : parseWalletCursor(cursor);
  const rows = await db.select({
    // The uncorrelated subquery samples the DB clock once for the whole page.
    now: sql`(select clock_timestamp())`.mapWith(pointLedger.createdAt),
    points: user.points, lastDailyClaimAt: user.lastDailyClaimAt, entry: entryFields,
  }).from(user).leftJoin(pointLedger, and(
    eq(pointLedger.userId, user.id), before === undefined ? undefined : lt(pointLedger.id, before),
  )).where(eq(user.id, session.user.id)).orderBy(desc(pointLedger.id)).limit(PAGE_SIZE + 1);

  if (!rows.length) throw new WalletError("ACCOUNT_MISSING");
  const entries = rows.slice(0, PAGE_SIZE).flatMap(({ entry }) => entry ? [serializeEntry(entry)] : []);
  return {
    ...dailyStatus(rows[0].now, rows[0].lastDailyClaimAt),
    points: rows[0].points,
    lastDailyClaimAt: rows[0].lastDailyClaimAt,
    entries,
    nextCursor: rows.length > PAGE_SIZE ? entries[PAGE_SIZE - 1].id : null,
  };
}
