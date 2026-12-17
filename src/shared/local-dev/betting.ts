import { MAX_SPECTATORS } from "./crowd";

export const stakes = [1, 5, 10, "random", "all"] as const;
export type Stake = typeof stakes[number];
export type Distribution =
  | { mode: "random" }
  | { mode: "single" | "exclude"; lane: number }
  | { mode: "focus"; lane: number; percent: number }
  | { mode: "direct"; counts: number[] };

export type BetOrder = {
  action: "bet"; op: "now" | "next"; raceId: string;
  count: number; stake: Stake; distribution: Distribution;
};
export type BetAction = BetOrder | { action: "bet"; op: "pause" | "resume" | "stop"; reservationId: string };

function integer(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function isBetRequest(body: Record<string, unknown>, uuid: RegExp) {
  const size = Object.keys(body).length;
  if (size === 4) return ["pause", "resume", "stop"].some(op => op === body.op) &&
    typeof body.reservationId === "string" && uuid.test(body.reservationId);
  const d = body.distribution;
  if (size !== 7 || (body.op !== "now" && body.op !== "next") ||
      typeof body.raceId !== "string" || !uuid.test(body.raceId) ||
      !integer(body.count, 1, MAX_SPECTATORS) || !stakes.some(s => s === body.stake) ||
      !d || typeof d !== "object" || !("mode" in d)) return false;
  const fields = Object.keys(d).length;
  if (d.mode === "random") return fields === 1;
  if (d.mode === "direct") return fields === 2 && "counts" in d && Array.isArray(d.counts) &&
    d.counts.length >= 1 && d.counts.length <= 10 && d.counts.every(n => integer(n, 0, MAX_SPECTATORS)) &&
    d.counts.reduce((sum, n) => sum + n, 0) === body.count;
  if (!("lane" in d) || !integer(d.lane, 1, 10)) return false;
  if (d.mode === "focus") return fields === 3 && "percent" in d && integer(d.percent, 1, 99);
  return fields === 2 && (d.mode === "single" || d.mode === "exclude");
}
