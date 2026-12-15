import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceAchievements, initialAchievementProgress } from "../src/entities/achievements/rules.server";
import { prepareFalls } from "../src/features/race-lifecycle/publication";
import type { CollisionRow } from "../src/shared/replay/collisions";

const race = { racerIds: ["egg", "tennis-ball", "brick"], endTick: 5400, falls: [] };

test("validated contacts count both racers, never the rail, before either public file layout", () => {
  const collisions: CollisionRow[] = [
    [1, 0, 1, 0, 0, 0, 599], [2, 0, 1, 0, 0, 0, 600],
    [3, 1, -3, 0, 0, 0, 601], [4, 1, 2, 0, 0, 0, 65535],
  ];
  const expected = { egg: 1, "tennis-ball": 3, brick: 1 };
  const inline = prepareFalls({ ...race, collisions });
  assert.deepEqual(inline.strongCollisions, expected);
  assert.equal(inline.external, undefined);
  const common = { ...race, propIds: race.racerIds };
  assert.deepEqual(JSON.parse(inline.falls.toString()), { ...common, collisions });

  for (let tick = 5; tick <= 5400; tick++) {
    for (const wall of [-3, -2, -1]) collisions.push([tick, 0, wall, -32768, 32767, -32768, 599]);
  }
  const split = prepareFalls({ ...race, collisions });
  assert.deepEqual(split.strongCollisions, expected);
  assert.deepEqual(JSON.parse(split.falls.toString()), { ...common, collisionsExternal: true });
  assert.ok(split.external);
  assert.deepEqual(JSON.parse(split.external.toString()), { racerIds: race.racerIds, endTick: 5400, collisions });
  assert.equal(prepareFalls(race).strongCollisions, null);
  assert.deepEqual(prepareFalls({ ...race, collisions: [] }).strongCollisions, { egg: 0, "tennis-ball": 0, brick: 0 });
  assert.throws(() => prepareFalls({ ...race, collisions: [[1, 0, 3, 0, 0, 0, 600]] }), /Invalid worker/);
});

function winner(pools: number[], contacts: number) {
  const collisions = Array.from({ length: contacts }, (_, i): CollisionRow => [i + 1, 1, -1, 0, 0, 0, 600]);
  const { strongCollisions } = prepareFalls({ ...race, collisions });
  return advanceAchievements(initialAchievementProgress(), {
    type: "settlement", amount: pools[1], entryId: "second", firstEquipment: null,
    balanceAfter: 30, hasPendingBet: false, receipts: [], track: "STANDARD", endTick: 5400, overtimePlaybackRate: 3,
    entries: race.racerIds.map((racerId, i) => ({
      id: ["first", "second", "third"][i], racerId, finalRank: [3, 1, 2][i],
      userBetPool: pools[i], eliminatedAtTick: null, strongCollisions: strongCollisions![racerId],
    })),
  }, { sequence: "1", completed: [], owned: [] }).unlocked.map(a => a.id);
}

test("tennis winner uses its own 4/5 and 9/10 contact boundaries, independent of lane and rank", () => {
  for (const count of [4, 5, 9, 10]) {
    const earned = winner([5, 5, 5], count);
    assert.equal(earned.includes("bulldozer"), count >= 5);
    assert.equal(earned.includes("rolling"), count >= 10);
  }
});

test("only funded pools count, including ties at the positive minimum", () => {
  for (const [pools, expected] of [
    [[0, 5, 0], false], [[0, 5, 5], true], [[5, 5, 5], true], [[5, 5, 10], true], [[5, 10, 5], false],
  ] as const) {
    assert.equal(winner([...pools], 0).includes("underdog"), expected);
  }
});

test("연장 마지막 틱까지의 충돌만 업적과 공개 효과에 반영한다", () => {
  const last: CollisionRow = [10800, 1, 2, 0, 0, 0, 600];
  const input = { ...race, endTick: 10800, collisions: [last] };
  const prepared = prepareFalls(input);
  assert.deepEqual(prepared.impactTicks, [10800]);
  assert.equal(prepared.strongCollisions?.brick, 1);
  assert.throws(() => prepareFalls({ ...input, endTick: 10799 }));
  assert.throws(() => prepareFalls({ ...input, collisions: [last, last] }));
});
