import type { BetAction, BetOrder, Distribution, Stake } from "@/shared/local-dev/betting";
import { EditError } from "./editor";

export type BetCommand = BetAction & { requestId: string };
export type Bettor = { userId: string; sessionId: string; points: number; entered: boolean };
export type Reservation = {
  order: BetOrder & { requestId: string };
  targets: Pick<Bettor, "userId" | "sessionId">[];
  paused: boolean;
};

export function selectBettors(pool: Bettor[], order: BetOrder) {
  const minimum = typeof order.stake === "number" ? order.stake : 1;
  let duplicate = 0;
  let poor = 0;
  const targets = [];
  for (const { userId, sessionId, points, entered } of pool) {
    if (targets.length === order.count) break;
    if (order.op === "now" && entered) duplicate++;
    else if (points < minimum) poor++;
    else targets.push({ userId, sessionId });
  }
  const shortage = order.count - targets.length;
  return { targets, shortage, duplicate: Math.min(duplicate, shortage), poor: Math.min(poor, Math.max(0, shortage - duplicate)) };
}

export function controlReservation(current: Reservation | undefined, command: Extract<BetCommand, { reservationId: string }>) {
  if (!current || current.order.requestId !== command.reservationId ||
      (command.op !== "stop" && current.paused !== (command.op === "resume"))) {
    throw new EditError("베팅 예약 상태가 변경됐습니다. 다시 확인하세요.");
  }
  if (command.op !== "stop") return { ...current, paused: command.op === "pause" };
}

export function bettingOpen(race: { status: string; bettingEndsAt: Date }, now: Date) {
  return race.status === "BETTING" && race.bettingEndsAt > now;
}

type Draw = (bound: number) => number;
export function stakeFor(stake: Stake, points: number, draw: Draw) {
  if (stake === "all") return { allIn: true, amount: points } as const;
  const choices = ([1, 5, 10] as const).filter(amount => amount <= points);
  const amount = stake === "random" ? choices[draw(choices.length)] : stake;
  return { allIn: false, amount } as const;
}

// Public lane numbers start at one. A direct allocation never moves money
// from an absent lane to a different racer.
export function distribute(d: Distribution, count: number, lanes: number, draw: Draw) {
  if (d.mode === "direct") return d.counts.flatMap((n, i) => Array<number>(n).fill(i + 1)).slice(0, count);
  if (d.mode === "random") return Array.from({ length: count }, () => draw(lanes) + 1);
  const fixed = d.mode === "focus" ? Math.round(count * d.percent / 100) : d.mode === "single" ? count : 0;
  return Array.from({ length: count }, (_, i) => {
    if (i < fixed || d.lane > lanes) return d.lane;
    const other = draw(lanes - 1) + 1;
    return other >= d.lane ? other + 1 : other;
  });
}
