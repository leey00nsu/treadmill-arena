import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { EffectAudio } from "../src/shared/ui/pixel/effect-audio";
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

function audioFixture(t: TestContext, decode = async (clip: string) => clip) {
  const starts: string[] = [];
  const stops: string[] = [];
  const requests: string[] = [];
  const gains: { value: number }[] = [];
  const states: [number, string][] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  class Context {
    state = "running";
    async resume() {}
    async close() {}
    createGain() {
      const gain = { value: 1 };
      gains.push(gain);
      return { gain, connect() {}, disconnect() {} };
    }
    decodeAudioData(bytes: ArrayBuffer) {
      return decode(new TextDecoder().decode(bytes));
    }
    createBufferSource() {
      return {
        buffer: "", loop: false, connect() {}, disconnect() {},
        start() { starts.push(this.buffer + (this.loop ? ":loop" : "")); },
        stop() { stops.push(this.buffer); },
      };
    }
  }
  Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: Context });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "AudioContext", original);
    else Reflect.deleteProperty(globalThis, "AudioContext");
  });
  t.mock.method(globalThis, "fetch", async (path: string) => {
    requests.push(path);
    return new Response(path.replace("/pixel/audio/", "").replace(".wav", ""));
  });
  const audio = new EffectAudio((volume, status) => states.push([volume, status]));
  t.after(() => audio.dispose());
  return { audio, starts, stops, gains, states, requests };
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve));

test("무음 → 50 → 23 → 음소거 → 23, 모터를 한 번만 시작하고 종료한다", async t => {
  const { audio, gains, starts, stops, states, requests } = audioFixture(t);
  audio.play("GO!");
  audio.setMotor(true);
  assert.deepEqual([gains.length, requests.length, starts.length], [0, 0, 0]);
  audio.toggle();
  await settle();
  assert.deepEqual(states.at(-1), [50, "on"]);
  assert.equal(gains[0].value, 0.5);
  assert.equal(requests.length, 11);
  assert.ok(!requests.includes("/pixel/audio/cheer.wav"));
  audio.setMotor(true);
  audio.setMotor(true);
  audio.setVolume(23);
  assert.equal(gains[0].value, 0.23);
  audio.play(1);
  audio.play("GO!");
  audio.toggle();
  audio.setMotor(true);
  audio.play("winner");
  assert.deepEqual(states.at(-1), [0, "off"]);
  assert.deepEqual(starts, ["motor:loop", "countdown", "go"]);
  assert.deepEqual(stops, ["motor", "countdown", "go"]);
  audio.toggle();
  await settle();
  assert.deepEqual(states.at(-1), [23, "on"]);
  assert.equal(gains[1].value, 0.23);
  audio.setMotor(true);
  audio.setMotor(false);
  audio.setMotor(false);
  audio.stop();
  audio.stop();
  assert.deepEqual(starts.slice(3), ["motor:loop"]);
  assert.deepEqual(stops.slice(3), ["motor"]);
  audio.setVolume(0);
  audio.toggle();
  await settle();
  assert.deepEqual(states.at(-1), [23, "on"]);
});

test("늦은 신호를 재생하지 않고 손상된 음원만 생략한다", async t => {
  const late = Promise.withResolvers<string>();
  const motor = Promise.withResolvers<string>();
  const { audio, starts } = audioFixture(t, async clip => {
    if (clip === "motor") return motor.promise;
    if (clip === "eliminated") return late.promise;
    if (clip === "click") throw new Error("invalid audio");
    return clip;
  });
  audio.toggle();
  await settle();
  audio.setMotor(true);
  audio.play("eliminated");
  audio.stop();
  late.resolve("eliminated");
  motor.resolve("motor");
  await settle();
  audio.play("click");
  assert.deepEqual(starts, []);
  audio.play("select");
  audio.play("eliminated");
  audio.play("impact-light");
  audio.play("impact-medium");
  audio.play("impact-heavy");
  audio.play("impact-max");
  audio.play("winner");
  assert.deepEqual(starts, [
    "select", "eliminated", "impact-light", "impact-medium", "impact-heavy", "impact-max", "winner",
  ]);
});

test("음소거 전에 요청한 디코딩이 새 오디오의 버퍼를 덮어쓰지 않는다", async t => {
  const late = Promise.withResolvers<string>();
  let first = true;
  const { audio, starts } = audioFixture(t, async clip => {
    if (clip !== "motor" || !first) return clip;
    first = false;
    return late.promise;
  });
  audio.toggle();
  await settle();
  audio.toggle();
  audio.toggle();
  await settle();
  late.resolve("stale");
  await settle();
  audio.setMotor(true);
  assert.deepEqual(starts, ["motor:loop"]);
});
