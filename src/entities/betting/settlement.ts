import { toolsConfig } from "../../shared/local-dev/database";
import { raceTimestamp, readGameClock } from "../../shared/local-dev/clock-db";
import { and, asc, eq, sql } from "drizzle-orm";
import { betReceipts, bets, raceEntries, races, user } from "../../shared/db/schema";
import { overtimeRate } from "../../shared/replay/track";
import { recordAchievementActivity } from "../achievements/store.server";
import { changePoints, lockWallet, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import { maximumPayout, nextBetRecord, settleBet } from "./rules";

// The owner checks this again under the same runtime lock as clock changes.
// A manual next-round step explicitly drains the finished round while paused.
const confirmed = (at = raceTimestamp("statement_timestamp()")) => sql<boolean>`${toolsConfig()
  ? sql`(select rate>0 or advancing from devtools.clock where id=1) and`
  : sql``} (
  (${races.status} = 'FINISHED' and ${races.finishedAt} <= ${at}) or
  (${races.status} = 'CANCELLED' and ${races.cancelledAt} <= ${at})
)`;

// Always re-read after acquiring the same account lock as acceptance and relief.
// Never skip an older pending bet, even if a later result is already available.
async function settleOldest(tx: WalletTransaction, userId: string) {
  const account = await lockWallet(tx, userId);
  const settledAt = new Date((await readGameClock(tx)).gameMs);
  const [bet] = await tx.select({
    id: bets.id, amount: bets.amount, raceStatus: races.status, resultReason: races.resultReason,
    confirmed: confirmed(sql`${settledAt.toISOString()}::timestamptz`),
    raceId: bets.raceId, entryId: bets.entryId, firstEquipment: bets.firstEquipment,
    track: races.trackCondition, trackConfig: races.trackConfig, strongCollisions: races.strongCollisions,
    endTick: sql<number | null>`(${races.preparedResult}->>'endTick')::integer`,
    rank: raceEntries.finalRank, betWins: user.betWins, betLosses: user.betLosses,
    currentStreak: user.currentStreak, maxWinStreak: user.maxWinStreak,
  }).from(bets)
    .innerJoin(user, eq(bets.userId, user.id))
    .innerJoin(races, eq(bets.raceId, races.id))
    .innerJoin(raceEntries, eq(bets.entryId, raceEntries.id))
    .where(and(eq(bets.userId, userId), eq(bets.status, "PENDING")))
    .orderBy(asc(races.roundNumber)).limit(1);
  if (!bet?.confirmed) return false;
  const result = bet.raceStatus === "CANCELLED" ? "CANCELLED" : bet.resultReason ?? bet.rank;
  if (result === null) throw new Error("Missing final rank");
  const { status, payout } = settleBet(bet.amount, result);
  const [settled] = await tx.update(bets).set({ status, payout, firstEquipment: null, settledAt })
    .where(and(eq(bets.id, bet.id), eq(bets.status, "PENDING"))).returning({ at: bets.settledAt });
  if (!settled?.at) throw new Error("Missing settlement");

  await tx.update(user).set({
    reservedPayout: account.reservedPayout - maximumPayout(bet.amount),
    ...nextBetRecord(bet, status),
  }).where(eq(user.id, userId));
  let balanceAfter = account.points;
  if (payout > 0) {
    const refund = status === "REFUNDED";
    const credit = await changePoints(tx, {
      userId, type: refund ? "REFUND" : "PAYOUT", referenceId: bet.id,
      description: result === "ALL_OUT" ? "전원 탈락 · 경기 무효 환불" : refund ? "경기 취소 환불" : "경기 베팅 지급",
      direction: "credit", amount: payout, createdAt: settled.at,
    });
    if (!credit.applied) throw new Error("Unexpected credit for pending bet");
    balanceAfter = credit.points;
  }
  if (status === "REFUNDED") {
    // Only an explicit ALL-IN receipt qualifies, including an additional stake.
    let allOut;
    if (result === "ALL_OUT") {
      const [receipt] = await tx.select({ id: betReceipts.requestId }).from(betReceipts).where(and(
        eq(betReceipts.userId, userId), eq(betReceipts.raceId, bet.raceId), eq(betReceipts.allIn, true),
      )).limit(1);
      allOut = { raceId: bet.raceId, amount: bet.amount, allIn: !!receipt };
    }
    const recorded = await recordAchievementActivity(tx, userId, bet.id, { type: "refund", balanceAfter, allOut }, settled.at);
    if (!recorded) throw new Error("Unexpected refund activity for pending bet");
    return true;
  }

  // No ledger credit exists for a loss. Read remaining reservations only after
  // this bet has left PENDING, while the same account lock is still held.
  const [pending] = await tx.select({ id: bets.id }).from(bets)
    .where(and(eq(bets.userId, userId), eq(bets.status, "PENDING"))).limit(1);
  const entries = await tx.select({
    id: raceEntries.id, racerId: raceEntries.racerId, finalRank: raceEntries.finalRank,
    userBetPool: raceEntries.userBetPool, eliminatedAtTick: raceEntries.eliminatedAtTick,
  }).from(raceEntries).where(eq(raceEntries.raceId, bet.raceId)).orderBy(raceEntries.laneIndex);
  const receipts = await tx.select({ allIn: betReceipts.allIn, amount: betReceipts.amount }).from(betReceipts)
    .where(and(eq(betReceipts.userId, userId), eq(betReceipts.raceId, bet.raceId)))
    .orderBy(betReceipts.acceptedAt, betReceipts.requestId);
  if (!bet.endTick || !entries.some(e => e.finalRank === 1)) throw new Error("Missing race outcome");
  await recordAchievementActivity(tx, userId, bet.id, {
    type: "settlement", entryId: bet.entryId, track: bet.track, endTick: bet.endTick,
    overtimePlaybackRate: overtimeRate(bet.trackConfig),
    amount: bet.amount, receipts, firstEquipment: bet.firstEquipment, balanceAfter, hasPendingBet: !!pending,
    entries: entries.map(({ finalRank, ...entry }) => {
      if (finalRank === null) throw new Error("Missing final rank");
      return { ...entry, finalRank, strongCollisions: bet.strongCollisions?.[entry.racerId] ?? null };
    }),
  }, settled.at);
  return true;
}

export async function settlePending(db: Pick<WalletDatabase, "selectDistinct" | "transaction">, stop?: AbortSignal) {
  const accounts = await db.selectDistinct({ userId: bets.userId }).from(bets)
    .innerJoin(races, eq(bets.raceId, races.id))
    .where(and(eq(bets.status, "PENDING"), confirmed()));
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
