import { RACE_TICK_CAP } from "./track.js";
import type { Elimination, RaceRanking } from "../../shared/replay/result";
export type { Elimination, RaceRanking } from "../../shared/replay/result";

type Standing = Omit<RaceRanking, "rank"> & { seedPriority: number };

function seededPriorities(racerIds: readonly string[], seed: number) {
  const order = [...racerIds].sort();
  // 입력 순서가 동률 판정에 영향을 주지 않도록 ID를 정렬한 후 32비트 난수로 Fisher–Yates 셔플을 한다.
  let state = seed;
  for (let index = order.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swapIndex = Math.floor(state / 0x100000000 * (index + 1));
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  return new Map(order.map((id, priority) => [id, priority]));
}

export class RaceStandings {
  private readonly entries: Standing[];
  private readonly events: Elimination[] = [];
  private survivors: number;

  constructor(racerIds: readonly string[], initialProgress: readonly number[], seed: number) {
    const priorities = seededPriorities(racerIds, seed);
    this.entries = racerIds.map((racerId, index) => ({
      racerId,
      eliminatedAtTick: null,
      progressMeters: initialProgress[index],
      seedPriority: priorities.get(racerId)!,
    }));
    this.survivors = racerIds.length;
  }

  // 트랙 이탈은 null로 표시한다. 동시 탈락 판정을 위해 마지막 유효 위치를 보존한다.
  recordTick(tick: number, progress: readonly (number | null)[]): boolean {
    this.entries.forEach((entry, index) => {
      if (entry.eliminatedAtTick !== null) return;

      const position = progress[index];
      if (position !== null) {
        entry.progressMeters = position;
        return;
      }

      entry.eliminatedAtTick = tick;
      this.survivors -= 1;
      this.events.push({
        racerId: entry.racerId,
        tick,
        lastValidProgressMeters: entry.progressMeters,
      });
    });

    return this.survivors <= 1 || tick === RACE_TICK_CAP;
  }

  result() {
    const survivorOrder = RACE_TICK_CAP + 1;
    const rankings = [...this.entries].sort((a, b) =>
      (b.eliminatedAtTick ?? survivorOrder) - (a.eliminatedAtTick ?? survivorOrder)
      || b.progressMeters - a.progressMeters
      || a.seedPriority - b.seedPriority,
    ).map(({ racerId, eliminatedAtTick, progressMeters }, index): RaceRanking => ({
      racerId,
      rank: index + 1,
      eliminatedAtTick,
      progressMeters,
    }));
    return { rankings, eliminations: [...this.events] };
  }
}
