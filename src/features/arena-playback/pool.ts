import type { RaceSnapshot } from "../race-lifecycle/snapshot";

export type BetPool = {
  raceId: string;
  total: number;
  amounts: ReadonlyMap<string, number>;
  highest: number;
};

type Race = Exclude<RaceSnapshot, { status: "WAITING" | "CANCELLED" }>;

function readPool(race: Race, value: unknown, previous: BetPool | null): BetPool | null {
  const next = value as {
    raceId: string;
    totalBetPool: number;
    entries: { racerId: string; userBetPool: number }[];
  };
  if (!next || next.raceId !== race.raceId || !Number.isSafeInteger(next.totalBetPool) ||
    next.totalBetPool < 0 || (previous && next.totalBetPool <= previous.total) ||
    !Array.isArray(next.entries) || !next.entries.length || next.entries.length !== race.entries.length) return previous;

  const entrants = new Set(race.entries.map(entry => entry.racerId));
  const amounts = new Map<string, number>();
  let total = 0;
  for (const entry of next.entries) {
    if (!entry || !entrants.delete(entry.racerId) || !Number.isSafeInteger(entry.userBetPool) ||
      entry.userBetPool < (previous?.amounts.get(entry.racerId) ?? 0)) return previous;
    amounts.set(entry.racerId, entry.userBetPool);
    total += entry.userBetPool;
  }
  if (total !== next.totalBetPool) return previous;
  return { raceId: race.raceId, total, amounts, highest: Math.max(0, ...amounts.values()) };
}

// 금액은 경기 시계와 재생 상태를 교체하지 않고 명단에만 알린다.
export function createPoolStore() {
  const listeners = new Set<() => void>();
  let current: BetPool | null = null;
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    getSnapshot: () => current,
    receive(race: RaceSnapshot, value: unknown) {
      const next = race.status === "CANCELLED" || race.status === "WAITING" ? null :
        readPool(race, value, race.raceId === current?.raceId ? current : null);
      if (next === current) return;
      current = next;
      for (const listener of listeners) listener();
    },
  };
}

export type PoolStore = Pick<ReturnType<typeof createPoolStore>, "subscribe" | "getSnapshot">;
