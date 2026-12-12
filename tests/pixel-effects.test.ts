import assert from "node:assert/strict";
import test from "node:test";
import { EffectTimeline, type EffectEvent } from "../src/shared/ui/pixel/effect-timeline";

const start = { round: "a", id: "start", kind: "countdown", startsAt: 5000 } as const;

test("no signal before reservation or the last three seconds", () => {
  const fx = new EffectTimeline();
  fx.receive({ ...start, id: "pending", startsAt: null }, 0);
  assert.deepEqual(fx.sample(500), { frame: { kind: "countdown", remaining: null, cue: null } });
  fx.receive(start, 1000);
  assert.deepEqual(fx.sample(1000), {
    frame: { kind: "countdown", remaining: 4000, cue: null },
    sound: undefined, nextMs: 1000,
  });
});

test("corrected clock skips missed cues, emits each sound once, and clears GO", () => {
  for (const [times, expected] of [
    [[3000, 2000, 1000, 0, -100], [3, 2, 1, "GO!"]],
    [[3000, 800, 0], [3, 1, "GO!"]],
    [[800, 0], [1, "GO!"]],
    [[-100], []],
  ] as const) {
    const fx = new EffectTimeline();
    fx.receive(start, 5000 - times[0]);
    const samples = times.map((left) => fx.sample(5000 - left));
    const labels = samples.map(({ frame }) => frame?.kind === "countdown" && frame.cue);
    assert.deepEqual(labels.filter((cue, i) => cue && cue !== labels[i - 1]), expected);
    assert.deepEqual(samples.map((s) => s.sound).filter(Boolean), expected);
    assert.deepEqual(fx.sample(6000), { frame: null });
  }
});

test("cancel at 800ms, ignore replay in same round, allow a new round", () => {
  const fx = new EffectTimeline();
  fx.receive(start, 2000);
  assert.equal(fx.sample(4200).sound, 1);
  fx.stop();
  assert.equal(fx.receive(start, 4500), false);
  assert.deepEqual(fx.sample(5000), { frame: null });
  assert.equal(fx.receive({ ...start, round: "b", startsAt: 8000 }, 5000), true);
  assert.equal(fx.sample(5000).sound, 3);
});

test("a duplicate knockout doesn't restart or extend a simultaneous pair", () => {
  const fx = new EffectTimeline();
  const pair: EffectEvent = {
    round: "a", id: "ko", kind: "knockout",
    players: [{ name: "귤", x: 24, y: 60 }, { name: "체리", x: 76, y: 60 }],
  };
  fx.receive(pair, 0);
  assert.deepEqual(fx.sample(0).frame, pair);
  assert.equal(fx.receive(pair, 1000), false);
  assert.equal(fx.sample(2100).frame, null);
});

test("winner shows supplied positive points only and plays one fanfare", () => {
  const fx = new EffectTimeline();
  const win = { round: "a", kind: "winner", name: "귤" } as const;
  function points(now: number, reduced = false) {
    const { frame } = fx.sample(now, reduced);
    assert.equal(frame?.kind, "winner");
    return frame.points;
  }
  fx.receive({ ...win, id: "one" }, 0);
  assert.equal(points(1000), undefined);
  fx.receive({ ...win, id: "two", reward: 0 }, 1000);
  assert.equal(points(2000), undefined);
  fx.receive({ ...win, id: "three", reward: 32 }, 2000);
  assert.equal(fx.sample(2000).sound, "winner");
  assert.equal(points(2000), 0);
  assert.equal(points(2475), 16);
  assert.equal(points(3000), 32);
  assert.equal(fx.sample(3000).sound, undefined);
  fx.receive({ ...win, id: "four", reward: 32 }, 3000);
  assert.equal(points(3000, true), 32);
});

test("cheer uses the supplied combo and expires 2.5s from the latest unique update", () => {
  const fx = new EffectTimeline();
  const cheer = { round: "a", kind: "cheer", name: "귤", message: "힘내!" } as const;
  const first = { ...cheer, id: "1", combo: 1 };
  const last = { ...cheer, id: "2", combo: 5 };
  fx.receive(first, 0);
  assert.deepEqual(fx.sample(0).frame, first);
  fx.receive(last, 1500);
  assert.equal(fx.receive(first, 2000), false);
  assert.deepEqual(fx.sample(3999).frame, last);
  assert.equal(fx.sample(4000).frame, null);
});
