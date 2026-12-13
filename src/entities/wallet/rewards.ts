import "server-only";

import { eq, sql } from "drizzle-orm";
import { races, user } from "@/shared/db/schema";
import { recordAchievementActivity } from "../achievements/store.server";
import { dailyStatus } from "./day";
import { changePoints, lockWallet, type WalletSession, type WalletTransaction } from "./store";

async function databaseClock(tx: WalletTransaction) {
  const { rows } = await tx.execute<{ ms: string }>(sql`select extract(epoch from clock_timestamp()) * 1000 as ms`);
  return new Date(Number(rows[0].ms));
}

// The caller owns the transaction. Only the displayed date comes from the request.
export async function claimDaily(
  tx: WalletTransaction,
  session: WalletSession,
  displayedDate: string,
  clock = databaseClock,
) {
  const userId = session.user.id;
  const account = await lockWallet(tx, userId);
  const now = await clock(tx);
  const day = dailyStatus(now, account.lastDailyClaimAt);
  if (displayedDate !== day.date) {
    return { status: "expired", points: account.points, ...day } as const;
  }
  if (day.claimedToday) {
    return { status: "already_claimed", points: account.points, ...day } as const;
  }

  const result = await changePoints(tx, {
    userId, type: "DAILY", referenceId: day.date, description: "일일 출석 보상",
    direction: "credit", amount: 10, createdAt: now,
  });
  if (result.applied) {
    await tx.update(user).set({ lastDailyClaimAt: now }).where(eq(user.id, userId));
    await recordAchievementActivity(tx, userId, day.date, {
      type: "daily", kstDate: day.date, balanceAfter: result.points,
    }, now);
  }
  return {
    status: result.applied ? "claimed" : "already_claimed",
    points: result.points, ...day, claimedToday: true,
  } as const;
}

type ReliefEvent = { raceId: string; reason: "ENTER" | "NEW_ROUND" };

export type ReliefEligibility = {
  race: Pick<typeof races.$inferSelect, "id" | "status" | "bettingEndsAt"> | null;
  observer: { userId: string; raceId: string; authenticated: boolean; active: boolean } | null;
  hasUnsettledBet: boolean | null;
};

// The server provider must lock the race in tx before reading live authenticated
// connections and unsettled bets. Bet changes must take the same wallet lock first.
type ReadEligibility = (
  tx: WalletTransaction,
  target: { userId: string; raceId: string },
) => Promise<ReliefEligibility | null>;

export async function grantRelief(
  tx: WalletTransaction,
  session: WalletSession,
  event: ReliefEvent,
  readEligibility: ReadEligibility,
  clock = databaseClock,
) {
  const userId = session.user.id;
  const { raceId, reason } = event;
  if (!raceId.trim() || (reason !== "ENTER" && reason !== "NEW_ROUND")) return false;

  const account = await lockWallet(tx, userId);
  if (account.points !== 0) return false;
  const eligibility = await readEligibility(tx, { userId, raceId });
  if (eligibility?.hasUnsettledBet !== false) return false;
  const { observer, race } = eligibility;
  if (observer?.authenticated !== true || observer.active !== true ||
      observer.userId !== userId || observer.raceId !== raceId ||
      race?.id !== raceId || race.status !== "BETTING") return false;

  const now = await clock(tx);
  if (!(race.bettingEndsAt instanceof Date && now < race.bettingEndsAt)) return false;
  const result = await changePoints(tx, {
    userId, type: "RELIEF", referenceId: raceId, description: "파산 구제",
    direction: "credit", amount: 1, createdAt: now,
  });
  if (result.applied) {
    await recordAchievementActivity(tx, userId, raceId, { type: "relief", balanceAfter: result.points }, now);
  }
  return result.applied;
}
