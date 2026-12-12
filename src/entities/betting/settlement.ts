import { and, asc, eq, sql } from "drizzle-orm";
import { bets, raceEntries, races, user } from "../../shared/db/schema";
import { changePoints, lockWallet, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import { maximumPayout, nextBetRecord, settleBet } from "./rules";

const confirmed = sql<boolean>`(
  (${races.status} = 'FINISHED' and ${races.finishedAt} <= clock_timestamp()) or
  (${races.status} = 'CANCELLED' and ${races.cancelledAt} <= clock_timestamp())
)`;

// Always re-read after acquiring the same account lock as acceptance and relief.
// Never skip an older pending bet, even if a later result is already available.
async function settleOldest(tx: WalletTransaction, userId: string) {
  const account = await lockWallet(tx, userId);
  const [bet] = await tx.select({
    id: bets.id, amount: bets.amount, raceStatus: races.status, confirmed,
    rank: raceEntries.finalRank, betWins: user.betWins, betLosses: user.betLosses,
    currentStreak: user.currentStreak, maxWinStreak: user.maxWinStreak,
  }).from(bets)
    .innerJoin(user, eq(bets.userId, user.id))
    .innerJoin(races, eq(bets.raceId, races.id))
    .innerJoin(raceEntries, eq(bets.entryId, raceEntries.id))
    .where(and(eq(bets.userId, userId), eq(bets.status, "PENDING")))
    .orderBy(asc(races.roundNumber)).limit(1);
  if (!bet?.confirmed) return false;
  const result = bet.raceStatus === "CANCELLED" ? "CANCELLED" : bet.rank;
  if (result === null) throw new Error("Missing final rank");
  const { status, payout } = settleBet(bet.amount, result);
  const [settled] = await tx.update(bets).set({ status, payout, settledAt: sql`clock_timestamp()` })
    .where(and(eq(bets.id, bet.id), eq(bets.status, "PENDING"))).returning({ at: bets.settledAt });
  if (!settled?.at) throw new Error("Missing settlement");

  await tx.update(user).set({
    reservedPayout: account.reservedPayout - maximumPayout(bet.amount),
    ...nextBetRecord(bet, status),
  }).where(eq(user.id, userId));
  if (payout > 0) {
    const refund = status === "REFUNDED";
    const credit = await changePoints(tx, {
      userId, type: refund ? "REFUND" : "PAYOUT", referenceId: bet.id,
      description: refund ? "경기 취소 환불" : "경기 베팅 지급",
      direction: "credit", amount: payout, createdAt: settled.at,
    });
    if (!credit.applied) throw new Error("Unexpected credit for pending bet");
  }
  return true;
}

export async function settlePending(db: Pick<WalletDatabase, "selectDistinct" | "transaction">, stop?: AbortSignal) {
  const accounts = await db.selectDistinct({ userId: bets.userId }).from(bets)
    .innerJoin(races, eq(bets.raceId, races.id))
    .where(and(eq(bets.status, "PENDING"), confirmed));
  let failed = 0;
  for (const { userId } of accounts) {
    if (stop?.aborted) break;
    try {
      while (!stop?.aborted) {
        const applied = await db.transaction(tx => settleOldest(tx, userId));
        if (!applied) break;
      }
    } catch {
      // A failed or uncertain commit is reconciled from PENDING on the next pass.
      failed++;
    }
  }
  return failed;
}
