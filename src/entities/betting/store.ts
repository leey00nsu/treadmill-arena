import "server-only";

import { raceTimestamp, readGameClock } from "../../shared/local-dev/clock-db";
import { and, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { betReceipts, bets, collectionEquipment, collectionOwnership, raceEntries, races, user } from "@/shared/db/schema";
import { readRuntimeState } from "@/features/race-lifecycle/runtime";
import { DISPLAY_MS } from "@/shared/replay/timing";
import {
  changePoints, HISTORY_PAGE_SIZE, lockWallet, parseWalletCursor, WalletError,
  type WalletDatabase, type WalletSession, type WalletTransaction,
} from "../wallet/store";
import { publicCatalog } from "../collection/catalog";
import { canReserveBet, hitRate, maximumPayout } from "./rules";

export type BetRequest = Pick<typeof betReceipts.$inferSelect, "raceId" | "racerId" | "requestId"> & { expectedBet?: number } & (
  { allIn: false; amount: 1 | 5 | 10 } | { allIn: true; amount: number }
);

export class BetConflict extends Error {
  constructor(readonly code: "KEY_CONFLICT" | "BETTING_CLOSED" | "NOT_ENTERED" | "TARGET_LOCKED" |
    "BET_CHANGED" | "BALANCE_CHANGED" | "INSUFFICIENT_POINTS" | "BET_LIMIT") {
    super(code);
  }
}

const receiptFields = {
  requestId: betReceipts.requestId, raceId: betReceipts.raceId, racerId: betReceipts.racerId,
  allIn: betReceipts.allIn, amount: betReceipts.amount, acceptedAt: betReceipts.acceptedAt,
};

async function findReceipt(tx: WalletTransaction, userId: string, requestId: string) {
  const [prior] = await tx.select(receiptFields).from(betReceipts).where(and(
    eq(betReceipts.userId, userId), eq(betReceipts.requestId, requestId),
  ));
  return prior ?? null;
}

// Wait for any in-flight debit before deciding whether a missing ticket can
// still land. A later POST must acquire this same lock and check the deadline.
export function readReceipt(db: WalletDatabase, session: WalletSession, requestId: string) {
  return db.transaction(async tx => {
    const userId = session.user.id;
    await lockWallet(tx, userId);
    const receipt = await findReceipt(tx, userId, requestId);
    if (receipt) return { requestId, receipt, openRaceId: null };
    const [latest] = await tx.select({
      openRaceId: sql<string | null>`case when ${races.status} = 'BETTING'
        and ${races.bettingEndsAt} > ${raceTimestamp()}
        and ${bets.id} is null then ${races.id} end`,
    }).from(races).leftJoin(bets, and(eq(bets.userId, userId), eq(bets.raceId, races.id)))
      .orderBy(desc(races.roundNumber)).limit(1);
    return { requestId, receipt: null, openRaceId: latest?.openRaceId ?? null };
  });
}

// The account lock serializes this snapshot with purchases and equipment changes.
// Unowned or stale reward IDs must never establish a fandom match.
async function firstEquipment(tx: WalletTransaction, userId: string) {
  const { avatar, title } = collectionEquipment;
  const owned = await tx.select({ avatar, title, id: collectionOwnership.itemId }).from(collectionEquipment)
    .leftJoin(collectionOwnership, and(
      eq(collectionOwnership.userId, collectionEquipment.userId),
      or(eq(collectionOwnership.itemId, avatar), eq(collectionOwnership.itemId, title)),
    )).where(eq(collectionEquipment.userId, userId));
  const [equipped] = owned;
  if (!equipped) return { avatar: "default", title: null };
  const free = publicCatalog.some(item => item.source === "free" && item.id === equipped.avatar);
  return {
    avatar: free || owned.some(item => item.id === equipped.avatar) ? equipped.avatar : "default",
    title: owned.some(item => item.id === equipped.title) ? equipped.title : null,
  };
}

// The caller commits the receipt and all its effects in the same transaction.
export async function placeBet(tx: WalletTransaction, session: WalletSession, request: BetRequest) {
  const userId = session.user.id;
  const { raceId, racerId, requestId, allIn, amount } = request;
  const account = await lockWallet(tx, userId);
  const prior = await findReceipt(tx, userId, requestId);
  if (prior) {
    if (prior.raceId !== raceId || prior.racerId !== racerId || prior.allIn !== allIn || prior.amount !== amount) {
      throw new BetConflict("KEY_CONFLICT");
    }
    return prior;
  }

  const [race] = await tx.select({
    open: sql<boolean>`${races.status} = 'BETTING' and ${races.bettingEndsAt} > ${raceTimestamp()}`,
    bettingEndsAt: races.bettingEndsAt, totalBetPool: races.totalBetPool,
  }).from(races).where(eq(races.id, raceId)).for("update");
  if (!race?.open) throw new BetConflict("BETTING_CLOSED");
  // The switch boundary takes this same race lock. Replays above remain idempotent.
  const runtime = await readRuntimeState(tx);
  if ((runtime.deployment && runtime.phase === "SWITCHING") ||
    (process.env.RUNTIME_VERSION && runtime.currentVersion !== process.env.RUNTIME_VERSION)) {
    throw new BetConflict("BETTING_CLOSED");
  }
  const [entry] = await tx.select({ id: raceEntries.id, userBetPool: raceEntries.userBetPool })
    .from(raceEntries).where(and(eq(raceEntries.raceId, raceId), eq(raceEntries.racerId, racerId))).for("update");
  if (!entry) throw new BetConflict("NOT_ENTERED");
  const [bet] = await tx.select({ entryId: bets.entryId })
    .from(bets).where(and(eq(bets.userId, userId), eq(bets.raceId, raceId))).for("update");
  if (bet) throw new BetConflict(bet.entryId === entry.id ? "BET_CHANGED" : "TARGET_LOCKED");
  if (request.expectedBet !== undefined && request.expectedBet !== 0) throw new BetConflict("BET_CHANGED");
  if (allIn && account.points !== amount) throw new BetConflict("BALANCE_CHANGED");
  if (amount > account.points) throw new BetConflict("INSUFFICIENT_POINTS");
  const pools = { totalBetPool: race.totalBetPool, userBetPool: entry.userBetPool };
  if (!canReserveBet(account, pools, amount)) throw new BetConflict("BET_LIMIT");

  // Sample after all row locks. Both stored timestamps have millisecond precision.
  const acceptedAt = new Date((await readGameClock(tx)).gameMs);
  if (acceptedAt >= race.bettingEndsAt) throw new BetConflict("BETTING_CLOSED");

  await tx.insert(bets).values({
    userId, raceId, entryId: entry.id, amount, firstEquipment: await firstEquipment(tx, userId),
  });
  await tx.update(races).set({ totalBetPool: race.totalBetPool + amount }).where(eq(races.id, raceId));
  await tx.update(raceEntries).set({ userBetPool: entry.userBetPool + amount }).where(eq(raceEntries.id, entry.id));
  const debit = await changePoints(tx, {
    userId, type: "BET", referenceId: requestId, description: "경기 베팅",
    direction: "debit", amount, createdAt: acceptedAt,
  });
  if (!debit.applied) throw new Error("BET ledger entry without receipt");
  await tx.update(user).set({ reservedPayout: account.reservedPayout + maximumPayout(amount) })
    .where(eq(user.id, userId));
  const [receipt] = await tx.insert(betReceipts).values({ raceId, racerId, requestId, allIn, amount, userId, acceptedAt }).returning(receiptFields);
  if (!receipt) throw new Error("Missing bet receipt");
  return receipt;
}

function historyQuery(tx: WalletTransaction, userId: string, filter?: SQL) {
  return tx.select({
    roundDate: races.roundDate, dailyRoundNumber: races.dailyRoundNumber,
    raceId: bets.raceId, roundNumber: races.roundNumber, racerId: raceEntries.racerId,
    name: sql<string>`${raceEntries.snapshot}->>'name'`,
    amount: bets.amount, status: bets.status, payout: bets.payout, settledAt: bets.settledAt,
    resultReason: sql<"ALL_OUT" | null>`case when ${races.status} = 'FINISHED' and ${races.finishedAt} <= ${raceTimestamp("now()")}
      then ${races.resultReason} end`,
    finalRank: sql<number | null>`case when ${races.status} = 'FINISHED' and ${races.resultReason} is null and ${races.finishedAt} <= ${raceTimestamp("now()")}
      then ${raceEntries.finalRank} end`,
  }).from(bets).innerJoin(races, eq(races.id, bets.raceId))
    .innerJoin(raceEntries, eq(raceEntries.id, bets.entryId))
    .where(and(eq(bets.userId, userId), filter)).orderBy(desc(races.roundNumber));
}

function historyItem({ finalRank, resultReason, ...bet }: Awaited<ReturnType<typeof historyQuery>>[number]) {
  return {
    ...bet, net: bet.payout === null ? null : bet.payout - bet.amount,
    ...(resultReason && { resultReason }),
    ...(finalRank === null ? {} : { finalRank }),
  };
}

export async function readBets(db: WalletDatabase, session: WalletSession, cursor?: string) {
  const userId = session.user.id;
  const before = cursor === undefined ? undefined : parseWalletCursor(cursor);
  return db.transaction(async tx => {
    const [account] = await tx.select({
      date: sql<string>`to_char(${raceTimestamp("now()")} at time zone 'Asia/Seoul', 'YYYY-MM-DD')`,
      name: user.name, image: user.image, points: user.points, betWins: user.betWins, betLosses: user.betLosses,
      // Outstanding settlements can be outside both currentBet and the visible page.
      pending: sql<boolean>`exists (select 1 from ${bets} where ${bets.userId} = ${userId} and ${bets.status} = 'PENDING')`,
      currentStreak: user.currentStreak, maxWinStreak: user.maxWinStreak,
    }).from(user).where(eq(user.id, userId));
    if (!account) throw new WalletError("ACCOUNT_MISSING");
    const { date, name, image, points, pending, ...record } = account;
    const [latest] = await tx.select({
      id: races.id,
      visible: sql<boolean>`coalesce(${races.cancelledAt}, ${races.raceEndsAt}, 'infinity'::timestamptz)
        + ${DISPLAY_MS} * interval '1 millisecond' > ${raceTimestamp("now()")}`,
      participantCount: tx.$count(bets, eq(bets.raceId, races.id)),
    }).from(races).orderBy(desc(races.roundNumber)).limit(1);
    const currentRaceId = latest?.visible ? latest.id : null;
    const rows = await historyQuery(tx, userId, before === undefined ? undefined : sql`${races.roundNumber} < ${before}`)
      .limit(HISTORY_PAGE_SIZE + 1);
    const history = rows.slice(0, HISTORY_PAGE_SIZE).map(historyItem);
    // On the first page a current bet, if present, is always the first item.
    let currentBet = history[0]?.raceId === currentRaceId ? history[0] : null;
    if (currentRaceId && before !== undefined) {
      const [current] = await historyQuery(tx, userId, eq(bets.raceId, currentRaceId));
      currentBet = current ? historyItem(current) : null;
    }
    return {
      date, profile: { name, image }, points, pending, record: { ...record, hitRate: hitRate(record) },
      currentRaceId, currentBet, participantCount: currentRaceId ? latest.participantCount : 0,
      history, nextCursor: rows.length > HISTORY_PAGE_SIZE ? String(history[HISTORY_PAGE_SIZE - 1].roundNumber) : null,
    };
  }, { isolationLevel: "repeatable read", accessMode: "read only" });
}
