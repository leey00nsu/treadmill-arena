import { RACE_TICK_CAP } from "./track.js";

export type Elimination = {
  propId: string;
  tick: number;
  lastValidProgressMeters: number;
};

export type RaceRanking = {
  propId: string;
  rank: number;
  eliminatedAtTick: number | null;
  progressMeters: number;
};

type Standing = Omit<RaceRanking, "rank"> & { seedPriority: number };

function seededPriorities(propIds: readonly string[], seed: number) {
  const order = [...propIds].sort();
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

  constructor(propIds: readonly string[], initialProgress: readonly number[], seed: number) {
    const priorities = seededPriorities(propIds, seed);
    this.entries = propIds.map((propId, index) => ({
      propId,
      eliminatedAtTick: null,
      progressMeters: initialProgress[index],
      seedPriority: priorities.get(propId)!,
    }));
    this.survivors = propIds.length;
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
        propId: entry.propId,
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
    ).map(({ propId, eliminatedAtTick, progressMeters }, index): RaceRanking => ({
      propId,
      rank: index + 1,
      eliminatedAtTick,
      progressMeters,
    }));
    return { rankings, eliminations: [...this.events] };
  }
}
