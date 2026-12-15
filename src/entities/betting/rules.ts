import type { bets, user } from "../../shared/db/schema";
import { MAX_POINTS } from "../wallet/limits";

export const PAYOUT_MULTIPLIERS = [3, 2, 1.5, 1, 0] as const;

type BetStatus = Exclude<typeof bets.$inferSelect.status, "PENDING">;
export type BetRecord = Pick<typeof user.$inferSelect, "betWins" | "betLosses" | "currentStreak" | "maxWinStreak">;

const labels = { PENDING: "정산 대기", WON: "지급 · 승", DRAW: "지급 · 무승부", LOST: "미지급 · 패", REFUNDED: "취소 환불" };

export function betStatusLabel(bet: { status: keyof typeof labels; resultReason?: "ALL_OUT" }) {
  if (bet.resultReason === "ALL_OUT") {
    return bet.status === "REFUNDED" ? "전원 탈락 · 환불 완료" : "전원 탈락 · 환불 중";
  }
  return labels[bet.status];
}

export function maximumPayout(amount: number) {
  return amount * PAYOUT_MULTIPLIERS[0];
}

// Check the new stake only. Existing pending bets already have their full payouts reserved.
export function canReserveBet(
  account: Pick<typeof user.$inferSelect, "points" | "reservedPayout">,
  pools: { totalBetPool: number; userBetPool: number },
  amount: number,
) {
  return Number.isInteger(amount) && amount > 0 && amount <= account.points &&
    account.points - amount + account.reservedPayout + maximumPayout(amount) <= MAX_POINTS &&
    pools.totalBetPool + amount <= MAX_POINTS && pools.userBetPool + amount <= MAX_POINTS;
}

// Settle the single accumulated stake once, including the principal in payout.
export function settleBet(total: number, result: number | "CANCELLED" | "ALL_OUT") {
  if (!Number.isInteger(total) || total <= 0 || maximumPayout(total) > MAX_POINTS) {
    throw new RangeError("Invalid total stake");
  }
  if (result === "CANCELLED" || result === "ALL_OUT") {
    return { status: "REFUNDED", payout: total, net: 0 } as const;
  }
  if (!Number.isInteger(result) || result < 1 || result > 10) {
    throw new RangeError("Invalid final rank");
  }

  const multiplier = PAYOUT_MULTIPLIERS[Math.min(result, PAYOUT_MULTIPLIERS.length) - 1];
  const payout = Math.floor(total * multiplier);
  const net = payout - total;
  const status = net > 0 ? "WON" : net < 0 ? "LOST" : "DRAW";
  return { status, payout, net } as const;
}

export function nextBetRecord(record: BetRecord, status: BetStatus): BetRecord {
  let { betWins, betLosses, currentStreak, maxWinStreak } = record;
  if (status === "WON") {
    betWins++;
    currentStreak = Math.max(0, currentStreak) + 1;
    maxWinStreak = Math.max(maxWinStreak, currentStreak);
  } else if (status === "LOST") {
    betLosses++;
    currentStreak = Math.min(0, currentStreak) - 1;
  }
  return { betWins, betLosses, currentStreak, maxWinStreak };
}

export function hitRate({ betWins, betLosses }: Pick<BetRecord, "betWins" | "betLosses">) {
  const played = betWins + betLosses;
  return played === 0 ? null : betWins / played;
}
