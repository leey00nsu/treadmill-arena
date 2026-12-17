import { and, eq, gte, lte, sql } from "drizzle-orm";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { pointLedger, user } from "../../shared/db/schema";
import { readGameClock } from "../../shared/local-dev/clock-db";
import { MAX_POINTS } from "./limits";

export type WalletSession = { user: { id: string } };
export type WalletDatabase = ReturnType<typeof createDatabaseConnection>["db"];
export type WalletTransaction = Parameters<Parameters<WalletDatabase["transaction"]>[0]>[0];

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
  const [account] = await tx.select({
    points: user.points, reservedPayout: user.reservedPayout, lastDailyClaimAt: user.lastDailyClaimAt,
  })
    .from(user).where(eq(user.id, userId)).for("update");
  if (!account) throw new WalletError("ACCOUNT_MISSING");
  return account;
}

export const entryFields = {
  id: pointLedger.id,
  type: pointLedger.type,
  amount: pointLedger.amount,
  balanceAfter: pointLedger.balanceAfter,
  referenceId: pointLedger.referenceId,
  description: pointLedger.description,
  createdAt: pointLedger.createdAt,
};

export function serializeEntry(entry: Omit<typeof pointLedger.$inferSelect, "userId">) {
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
    .where(and(
      eq(user.id, userId),
      amount < 0 ? gte(user.points, -amount) : lte(user.points, MAX_POINTS - account.reservedPayout - amount),
    ))
    .returning({ points: user.points });
  if (!updated) throw new WalletError(amount < 0 ? "INSUFFICIENT_POINTS" : "BALANCE_LIMIT");

  const [entry] = await tx.insert(pointLedger).values({
    userId, type, referenceId, description, amount, balanceAfter: updated.points,
    createdAt: createdAt ?? new Date((await readGameClock(tx)).gameMs),
  }).returning(entryFields);
  return { applied: true, points: updated.points, entry: serializeEntry(entry) };
}
