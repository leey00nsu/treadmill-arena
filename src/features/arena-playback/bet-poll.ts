import { raceDelay, serverTimeAt, type ArenaSync } from "./sync";

export const recoveryInterval = 2000;

// A timer wake is not necessarily a read. Recompute at the game-time
// boundary and on clock changes, keeping the last request's wall time.
export function betPollDelay(sync: ArenaSync | null, now: number, started: number,
  pending: boolean, unknown: boolean) {
  const elapsed = now - started;
  const fast = Math.max(0, recoveryInterval - elapsed);
  if (pending || unknown) return fast;
  if (!sync || sync.snapshot.status !== "BETTING" || !sync.snapshot.bettingOpen) return Infinity;
  const left = Date.parse(sync.snapshot.bettingEndsAt) - serverTimeAt(sync, now);
  if (left <= 0) return Infinity;
  if (left <= 10_000) return fast;
  return Math.min(Math.max(0, 5000 - elapsed), raceDelay(sync, left - 10_000));
}
