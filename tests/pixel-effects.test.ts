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

test("a single cheer lasts 2.5s and duplicate signals never renew it", () => {
  const fx = new EffectTimeline();
  const cheer = { round: "a", kind: "cheer", name: "귤", phrase: "WIN" } as const;
  const first = { ...cheer, id: "1" };
  const last = { ...cheer, id: "2", phrase: "SLIP" } as const;
  fx.receive(first, 0);
  assert.deepEqual(fx.sample(0).frame, first);
  assert.equal(fx.receive(first, 1000), false);
  assert.equal(fx.sample(1499, true).nextMs, 1001);
  fx.receive(last, 1500);
  assert.equal(fx.receive(first, 2000), false);
  assert.deepEqual(fx.sample(3999).frame, last);
  assert.equal(fx.sample(4000).frame, null);
});

function audioFixture(t: TestContext, decode = async (clip: string) => clip, mode?: "arena" | "showcase" | "home", resume = async () => {}) {
  const starts: string[] = [];
  const stops: string[] = [];
  const requests: string[] = [];
  const gains: { value: number }[] = [];
  const states: [number, string][] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  class Context {
    state = "running";
    resume = resume;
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
  const audio = new EffectAudio((volume, status) => states.push([volume, status]), mode);
  t.after(() => audio.dispose());
  return { audio, starts, stops, gains, states, requests };
}

const settle = () => new Promise<void>(resolve => setImmediate(resolve));

test("첫 조작은 활성화와 디코딩을 한 번씩 기다리고 다음 조작과 합쳐지지 않는다", async t => {
  const ready = Promise.withResolvers<void>();
  const decoded = Promise.withResolvers<string>();
  const { audio, starts, requests } = audioFixture(t, () => decoded.promise, "home", () => ready.promise);
  audio.toggle();
  audio.activate();
  audio.interact();
  assert.deepEqual(requests, []);
  ready.resolve();
  await settle();
  audio.activate();
  audio.interact();
  assert.deepEqual(starts, []);
  decoded.resolve("click");
  await settle();
  assert.deepEqual(starts, ["click", "click"]);
  audio.interact();
  assert.deepEqual(starts, ["click", "click", "click"]);
  assert.deepEqual(requests, ["/pixel/audio/click.wav"]);
});

for (const reason of ["mute", "zero", "hidden", "failure"] as const) {
  test(`첫 효과음 대기 중 ${reason} 발생 시 나중에 재생하지 않는다`, async t => {
    const late = Promise.withResolvers<string>();
    const { audio, starts } = audioFixture(t, () => late.promise, "home");
    audio.interact();
    audio.toggle();
    audio.interact();
    await settle();
    if (reason === "mute") {
      audio.toggle();
      audio.interact();
      audio.toggle();
    } else if (reason === "zero") {
      audio.setChannel("effects", 0);
      audio.interact();
      audio.setChannel("effects", 50);
    } else if (reason === "hidden") audio.stop();
    if (reason === "failure") late.reject(new Error("decode"));
    else late.resolve("click");
    await settle();
    assert.deepEqual(starts, []);
    audio.interact();
    await settle();
    assert.deepEqual(starts, reason === "failure" ? [] : ["click"]);
  });
}

test("경기장 이탈은 중계와 예약을 정리하지만 이동 클릭과 전용 선택음을 끊지 않는다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const first = Promise.withResolvers<string>();
  const { audio, starts, stops, requests } = audioFixture(t, async clip =>
    clip === "click" ? first.promise : clip, "home");
  audio.toggle();
  await settle();
  assert.deepEqual(requests, ["/pixel/audio/click.wav"]);
  const leave = audio.enterArena();
  await settle();
  audio.interact("select");
  audio.setMotor(true);
  audio.crowd("cheer");
  audio.interact();
  leave();
  first.resolve("click");
  await settle();
  t.mock.timers.tick(150);
  audio.setMotor(true);
  assert.deepEqual(starts, ["select", "motor:loop", "click"]);
  assert.deepEqual(stops, ["motor"]);
  assert.equal(requests.filter(url => url.endsWith("select.wav")).length, 1);
  audio.stop();
  assert.deepEqual(stops, ["motor", "select", "click"]);
});

test("업적은 새 컨텍스트를 열지 않고 공통 출력의 선택음 한 건만 취소한다", async t => {
  const { audio, requests, starts, stops } = audioFixture(t, undefined, "home");
  audio.playNotice();
  assert.deepEqual(requests, []);
  audio.toggle();
  await settle();
  const cancel = audio.playNotice();
  await settle();
  audio.interact();
  cancel?.();
  assert.deepEqual(starts, ["select", "click"]);
  assert.deepEqual(stops, ["select"]);
  assert.deepEqual(requests, ["/pixel/audio/click.wav", "/pixel/audio/select.wav"]);
});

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

for (const mode of ["arena", "showcase"] as const) {
  test(`${mode}에서 일반 관중 음원을 한 번씩 불러오고 경기장만 황금·전광판 음원을 추가한다`, async t => {
    const { audio, requests } = audioFixture(t, undefined, mode);
    audio.toggle();
    await settle();
    audio.toggle();
    audio.toggle();
    await settle();
    assert.deepEqual(requests.filter(path => path.endsWith(".mp3")).sort(), [
      ...(mode === "arena" ? [
        "/pixel/audio/crowd-golden-airhorn.mp3", "/pixel/audio/crowd-golden-drum.mp3", "/pixel/audio/crowd-golden-fanfare.mp3",
      ] : []),
      "/pixel/audio/crowd-jeer.mp3", "/pixel/audio/crowd-roar.mp3", "/pixel/audio/crowd-short.mp3",
      "/pixel/audio/crowd-swell.mp3", "/pixel/audio/crowd-whistle.mp3",
      ...(mode === "arena" ? ["/pixel/audio/marquee-c2.mp3"] : []),
    ]);
  });
}

for (const [draw, clip] of [[0, "short"], [0.5, "swell"], [0.99, "roar"]] as const) {
  for (const count of [1, 3]) {
    test(`응원 ${count}건은 난수 ${draw}에서 ${clip}을 한 번 재생한다`, async t => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      t.mock.method(Math, "random", () => draw);
      const { audio, starts } = audioFixture(t, undefined, "arena");
      audio.toggle();
      await settle();
      for (let i = 0; i < count; i++) audio.crowd("cheer");
      t.mock.timers.tick(150);
      assert.deepEqual(starts, [`crowd-${clip}.mp3`]);
    });
  }
}

for (const [draw, first, second] of [[0, "jeer", "whistle"], [0.99, "whistle", "jeer"]] as const) {
  test(`야유는 ${first}부터 시작해 환호와 별개로 번갈아 재생한다`, async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    t.mock.method(Math, "random", () => draw);
    const { audio, starts } = audioFixture(t, undefined, "arena");
    audio.toggle();
    await settle();
    for (const kind of ["boo", "cheer", "boo", "boo"] as const) {
      audio.crowd(kind);
      t.mock.timers.tick(150);
      audio.stopCrowd();
    }
    assert.deepEqual(starts, [
      `crowd-${first}.mp3`, draw === 0 ? "crowd-short.mp3" : "crowd-roar.mp3",
      `crowd-${second}.mp3`, `crowd-${first}.mp3`,
    ]);
  });
}

test("응원과 우승은 마지막 환호를 공유하고 우승은 단체 환호만 쓴다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let draw = 0.5;
  t.mock.method(Math, "random", () => draw);
  const { audio, starts } = audioFixture(t, undefined, "arena");
  audio.toggle();
  await settle();
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  audio.stopCrowd();
  draw = 0;
  audio.play("winner");
  audio.stopCrowd();
  draw = 0.99;
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  audio.stopCrowd();
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  assert.deepEqual(starts, [
    "crowd-swell.mp3", "winner", "crowd-roar.mp3", "crowd-swell.mp3", "crowd-roar.mp3",
  ]);
});

test("무음과 숨김·종료 시 예약을 비우고 디코딩 실패를 다른 종류로 대체하지 않는다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { audio, starts, stops } = audioFixture(t, async clip => {
    if (clip.startsWith("crowd-") && clip !== "crowd-short.mp3") throw new Error("decode");
    return clip;
  }, "arena");
  audio.crowd("boo");
  audio.toggle();
  await settle();
  audio.crowd("boo");
  t.mock.timers.tick(150);
  audio.crowd("cheer");
  audio.stop();
  t.mock.timers.tick(150);
  assert.deepEqual(starts, []);
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  audio.stopCrowd();
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  assert.deepEqual(starts, ["crowd-short.mp3"]);
  assert.deepEqual(stops, starts);
});

test("관중 음원이 모두 손상되면 응원·야유는 무음이고 우승 신호만 남는다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { audio, starts } = audioFixture(t, async clip => {
    if (clip.startsWith("crowd-")) throw new Error("decode");
    return clip;
  }, "arena");
  audio.toggle();
  await settle();
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  audio.crowd("boo");
  t.mock.timers.tick(150);
  audio.play("winner");
  assert.deepEqual(starts, ["winner"]);
});

test("홈은 소리를 켜도 관중 음원을 요청하거나 재생하지 않는다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { audio, requests, starts } = audioFixture(t, undefined, "home");
  audio.toggle();
  await settle();
  audio.crowd("cheer");
  audio.crowd("boo");
  audio.play("winner");
  t.mock.timers.tick(150);
  assert.deepEqual(requests, ["/pixel/audio/click.wav"]);
  assert.deepEqual(starts, []);
});

for (const [draw, first, gain, next] of [
  [0, "fanfare", 0.5754399373371568, "airhorn"],
  [0.5, "airhorn", 0.5248074602497725, "drum"],
  [0.99, "drum", 1.0115794542598986, "airhorn"],
] as const) {
  test(`황금 동시 세 건은 ${first} 한 번만 울리고 음소거 해제 후에도 직전 음원을 제외한다`, async t => {
    t.mock.method(Math, "random", () => draw);
    const { audio, starts, stops, gains } = audioFixture(t, undefined, "arena");
    audio.toggle();
    await settle();
    audio.setChannel("effects", 0);
    const ids = ["left", "front", "right"];
    audio.mixer!.goldenCrowd(ids, ids);
    assert.deepEqual(starts, [`crowd-golden-${first}.mp3`]);
    assert.equal(gains.at(-1)!.value, gain);
    audio.mixer!.goldenCrowd(["other"], ["front", "other"]);
    assert.equal(starts.length, 1);
    assert.equal(stops.length, 0);
    audio.toggle();
    assert.deepEqual(stops, starts);
    audio.toggle();
    await settle();
    audio.mixer!.goldenCrowd([], ids);
    assert.equal(starts.length, 1);
    audio.mixer!.goldenCrowd(["next"], ["next"]);
    assert.equal(starts[1], `crowd-golden-${next}.mp3`);
  });
}

test("황금 음원은 늦게 준비되거나 직전 성공만 남아 있으면 예약하거나 대체 재생하지 않는다", async t => {
  const delayed = Promise.withResolvers<string>();
  const { audio, starts } = audioFixture(t, async clip => {
    if (clip === "crowd-golden-drum.mp3") return delayed.promise;
    if (clip.startsWith("crowd-golden-")) throw new Error("decode");
    return clip;
  }, "arena");
  audio.toggle();
  await settle();
  audio.mixer!.goldenCrowd(["a"], ["a"]);
  delayed.resolve("crowd-golden-drum.mp3");
  await settle();
  audio.mixer!.goldenCrowd([], ["a"]);
  assert.deepEqual(starts, []);
  audio.mixer!.goldenCrowd(["b"], ["b"]);
  audio.mixer!.goldenCrowd([], []);
  audio.mixer!.goldenCrowd(["c"], ["c"]);
  assert.deepEqual(starts, ["crowd-golden-drum.mp3"]);
});
