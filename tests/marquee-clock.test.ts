import assert from "node:assert/strict";
import { test } from "node:test";
import { estimate, sampleClock } from "../src/entities/marquee/clock";

const saved = { workers: { first: 12_000 }, observedAt: new Date(12_000), checkpointAt: new Date(12_000) };

test("the last worker checkpoint tolerates exactly 3s, longer gaps preserve all 18s", () => {
  for (const [delay, left] of [[2999, 15_001], [3000, 15_000], [3001, 18_000], [600_000, 18_000]]) {
    const now = new Date(12_000 + delay);
    const read = sampleClock(saved, now);
    assert.equal(read.paused, delay > 3000);
    assert.equal(18_000 - read.elapsed, left);
    const restart = sampleClock(saved, now, { workerId: "second" });
    assert.equal(restart.paused, false);
    assert.equal(restart.changed, delay > 3000);
    assert.equal(18_000 - restart.elapsed, left);
  }
});

test("web projections never renew a heartbeat, and an old sample cannot move time backward", () => {
  const read = sampleClock(saved, new Date(14_500));
  assert.deepEqual(read.workers, { first: 12_000 });
  const state = { ...saved, workers: read.workers, observedAt: new Date(read.now) };
  assert.equal(sampleClock(state, new Date(11_000)).now, 14_500);
  const stopped = sampleClock(state, new Date(15_001));
  assert.equal(stopped.elapsed, 0);
  assert.equal(stopped.paused, true);
  const frozen = { ...state, workers: stopped.workers, observedAt: new Date(stopped.now) };
  for (const at of [15_005, 16_000, 50_000]) {
    const next = sampleClock(frozen, new Date(at));
    assert.deepEqual([next.paused, next.elapsed, next.changed], [true, 0, false]);
  }
  assert.equal(sampleClock(frozen, new Date(80_000), { workerId: "second" }).elapsed, 0);
});

test("shutdown checkpoints the final fraction and pauses only when the last worker leaves", () => {
  const first = sampleClock({ ...saved, workers: { first: 12_000, second: 11_500 } },
    new Date(12_120), { workerId: "first", stopping: true });
  assert.deepEqual([first.elapsed, first.paused, first.workers], [120, false, { second: 11_500 }]);
  const last = sampleClock({ workers: first.workers, observedAt: new Date(first.now), checkpointAt: new Date(first.now) },
    new Date(12_500), { workerId: "second", stopping: true });
  assert.deepEqual([last.elapsed, last.paused, last.changed], [380, true, true]);
});

test("queue estimates exclude the active order and suppress wall time when paused", () => {
  assert.deepEqual(estimate(20_000, false, null, 0), { position: null, waitMs: 0, startsAtMs: 20_000 });
  assert.deepEqual(estimate(20_000, false, 10_000, 3), { position: 4, waitMs: 100_000, startsAtMs: 120_000 });
  assert.deepEqual(estimate(20_000, false, 10_000, 2), { position: 3, waitMs: 70_000, startsAtMs: 90_000 });
  assert.deepEqual(estimate(20_000, true, 10_000, 2), { position: 3, waitMs: 70_000, startsAtMs: null });
});
