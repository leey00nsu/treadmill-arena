import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { arenaSoundDefaults, EffectAudio, type ArenaSound } from "../src/shared/ui/pixel/effect-audio";

const defaults = { muted: true, bgm: 40, effects: 50, crowd: 50, announcer: 90 };
const storageKey = "treadmill-arena.audio.v1";
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function replaceGlobal(t: TestContext, name: string, value: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
}

function fixture(t: TestContext) {
  const storage = new Map<string, string>();
  const requests: string[] = [];
  const starts: { clip: string; input: GainNode }[] = [];
  const stops: string[] = [];
  const connections = new Map<unknown, GainNode>();
  const automation: [unknown, string, number, number?][] = [];
  const contexts: Context[] = [];
  const failures = { storage: false, resume: false };
  class Context {
    state = "suspended";
    currentTime = 2;
    destination = {};
    constructor() { contexts.push(this); }
    async resume() {
      if (failures.resume) throw new Error("suspended");
      this.state = "running";
    }
    async close() { this.state = "closed"; }
    createGain() {
      const node = {
        gain: {
          value: 1,
          cancelScheduledValues(at: number) { automation.push([node, "cancel", at]); },
          setValueAtTime(value: number, at: number) { automation.push([node, "set", value, at]); },
          linearRampToValueAtTime(value: number, at: number) {
            automation.push([node, "ramp", value, at]);
            this.value = value;
          },
        },
        connect(input: GainNode) { connections.set(node, input); },
        disconnect() { connections.delete(node); },
      };
      return node;
    }
    async decodeAudioData(bytes: ArrayBuffer) { return new TextDecoder().decode(bytes); }
    createBufferSource() {
      let input: GainNode;
      return {
        buffer: "",
        connect(node: GainNode) { input = node; },
        disconnect() {},
        start() { starts.push({ clip: this.buffer, input }); },
        stop() { stops.push(this.buffer); },
      };
    }
  }
  replaceGlobal(t, "AudioContext", Context);
  replaceGlobal(t, "localStorage", {
    getItem(key: string) {
      if (failures.storage) throw new Error("read denied");
      return storage.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (failures.storage) throw new Error("write denied");
      storage.set(key, value);
    },
  });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    requests.push(url);
    return new Response(url.split("/").pop());
  });
  t.mock.method(Math, "random", () => 0);
  let settings: ArenaSound | undefined;
  let status: string;
  const audio = new EffectAudio((_, state, levels) => {
    status = state;
    settings = levels;
  }, "arena");
  t.after(() => audio.dispose());
  return {
    audio, storage, contexts, requests, starts, stops, connections, automation, failures,
    settings: () => settings, status: () => status,
  };
}

test("이전 음량과 직전 양수는 효과음·관중에만 승계하고 0은 전체 무음을 유지한다", async t => {
  assert.deepEqual(arenaSoundDefaults(), defaults);
  assert.deepEqual(arenaSoundDefaults(32, 17), { ...defaults, muted: false, effects: 32, crowd: 32 });
  assert.deepEqual(arenaSoundDefaults(0, 17), { ...defaults, effects: 17, crowd: 17 });
  const { audio, settings, contexts } = fixture(t);
  audio.restoreSettings();
  audio.activate();
  assert.equal(contexts.length, 0);
  audio.setVolume(23);
  await settle();
  audio.setVolume(0);
  assert.deepEqual(settings(), { ...defaults, effects: 23, crowd: 23 });
  audio.toggle();
  await settle();
  assert.deepEqual(settings(), { ...defaults, muted: false, effects: 23, crowd: 23 });
});

test("네 값과 전체 무음을 따로 저장하고 복원만으로 컨텍스트를 열지 않는다", async t => {
  const { audio, contexts, storage, settings, requests } = fixture(t);
  audio.setChannel("bgm", 0);
  audio.setChannel("effects", 12.6);
  audio.setChannel("crowd", 105);
  audio.setChannel("announcer", -1);
  const levels = { bgm: 0, effects: 13, crowd: 100, announcer: 0 };
  assert.deepEqual(JSON.parse(storage.get(storageKey)!), { ...levels, muted: true });
  assert.equal(contexts.length, 0);
  audio.toggle();
  await settle();
  audio.toggle();
  assert.deepEqual(settings(), { ...levels, muted: true });
  assert.deepEqual(contexts.map(c => c.state), ["closed"]);
  audio.toggle();
  await settle();
  assert.deepEqual(settings(), { ...levels, muted: false });
  audio.dispose();
  const count = contexts.length;
  requests.length = 0;
  const restored = new EffectAudio((_, __, sound) => assert.deepEqual(sound, { ...levels, muted: false }), "arena");
  t.after(() => restored.dispose());
  restored.restoreSettings();
  restored.play("click");
  assert.equal(contexts.length, count);
  assert.deepEqual(requests, []);
  restored.activate();
  restored.activate();
  await settle();
  assert.equal(contexts.length, count + 1);
  const { bgm, effects, crowd, announcer } = restored.mixer!.inputs;
  assert.deepEqual([bgm, effects, crowd, announcer].map(input => input.gain.value), [0, 0.13, 1, 0]);
});

test("손상된 값과 저장 거부 시 안전한 기본값으로 시작하고 메모리에서 변경을 유지한다", async t => {
  const { audio, storage, failures, settings } = fixture(t);
  for (const invalid of ["{", "null", '{"muted":false}', ...[101, -1, 0.5, "10", null].map(crowd =>
    JSON.stringify({ ...defaults, muted: false, crowd }))]) {
    storage.set(storageKey, invalid);
    audio.restoreSettings();
    assert.deepEqual(settings(), defaults);
  }
  failures.storage = true;
  audio.restoreSettings();
  assert.deepEqual(settings(), defaults);
  audio.setChannel("crowd", 17);
  audio.toggle();
  await settle();
  assert.equal(audio.mixer!.inputs.crowd.gain.value, 0.17);
  audio.toggle();
  assert.deepEqual(settings(), { ...defaults, crowd: 17 });
});

test("재생 거부 후 명시적으로 재시도하고 일시 중단은 같은 컨텍스트에서 재개한다", async t => {
  const { audio, failures, contexts, requests, status } = fixture(t);
  failures.resume = true;
  audio.toggle();
  await settle();
  assert.equal(status(), "failed");
  assert.deepEqual(requests, []);
  audio.activate();
  assert.equal(contexts.length, 1);
  failures.resume = false;
  audio.activate(true);
  await settle();
  assert.equal(status(), "on");
  contexts[1].state = "suspended";
  audio.activate();
  await settle();
  assert.deepEqual(contexts.map(c => c.state), ["closed", "running"]);
  assert.equal(requests.length, 19);
  assert.equal(new Set(requests).size, requests.length);
});

test("모터·충돌·팡파르와 단체 환호는 별도 채널로 보내고 0은 해당 재생과 예약만 끈다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { audio, connections, starts, stops, contexts } = fixture(t);
  audio.toggle();
  await settle();
  const { effects, crowd } = audio.mixer!.inputs;
  audio.setMotor(true);
  audio.play("impact-max");
  audio.play("winner");
  assert.deepEqual(starts.map(s => s.clip), ["motor.wav", "impact-max.wav", "winner.wav", "crowd-swell.mp3"]);
  assert.equal(starts[0].input, effects);
  assert.equal(connections.get(starts[1].input), effects);
  assert.equal(starts[1].input.gain.value, 0.65);
  assert.equal(starts[2].input, effects);
  assert.equal(starts[3].input, crowd);
  audio.setChannel("effects", 0);
  assert.deepEqual(stops, ["motor.wav", "impact-max.wav", "winner.wav"]);
  audio.stopCrowd();
  audio.setMotor(true);
  audio.play("winner");
  assert.deepEqual(starts.slice(4).map(s => s.clip), ["crowd-roar.mp3"]);
  audio.setChannel("crowd", 0);
  assert.equal(stops.at(-1), "crowd-roar.mp3");
  audio.setChannel("crowd", 10);
  audio.crowd("boo");
  t.mock.timers.tick(150);
  assert.equal(starts[5].clip, "crowd-jeer.mp3");
  assert.equal(starts[5].input, crowd);
  audio.setChannel("crowd", 0);
  audio.setChannel("effects", 20);
  audio.play("impact-light");
  audio.play("winner");
  audio.crowd("boo");
  audio.setChannel("crowd", 10);
  t.mock.timers.tick(150);
  audio.crowd("cheer");
  t.mock.timers.tick(149);
  audio.setChannel("crowd", 0);
  audio.setChannel("crowd", 10);
  t.mock.timers.tick(1);
  assert.deepEqual(starts.slice(6).map(s => s.clip), ["impact-light.wav", "winner.wav"]);
  assert.equal(contexts.length, 1);
});

test("발화 중 세 채널만 감쇠하고 취소·발화 종료·아나운서 0에서 최신 값으로 복귀한다", async t => {
  const { audio, connections, automation, contexts } = fixture(t);
  audio.toggle();
  await settle();
  const mixer = audio.mixer!;
  const { bgm, effects, crowd, announcer } = mixer.inputs;
  const attenuation = connections.get(bgm)!;
  assert.equal(connections.get(effects), attenuation);
  assert.equal(connections.get(crowd), attenuation);
  assert.equal(connections.get(announcer), connections.get(attenuation));
  assert.equal(connections.get(connections.get(announcer)!), contexts[0].destination);
  const end = mixer.duck()!;
  assert.deepEqual(automation, [
    [attenuation, "cancel", 2], [attenuation, "set", 1, 2], [attenuation, "ramp", 0.46, 2.06],
  ]);
  audio.setChannel("bgm", 27);
  audio.setChannel("crowd", 0);
  assert.equal(attenuation.gain.value, 0.46);
  contexts[0].currentTime = 3;
  audio.stop();
  assert.deepEqual(automation.slice(3), [
    [attenuation, "cancel", 3], [attenuation, "set", 0.46, 3], [attenuation, "ramp", 1, 3.12],
  ]);
  assert.deepEqual([bgm, effects, crowd, announcer].map(input => input.gain.value), [0.27, 0.5, 0, 0.9]);
  const next = mixer.duck()!;
  end();
  assert.equal(attenuation.gain.value, 0.46);
  next();
  assert.equal(attenuation.gain.value, 1);
  mixer.duck();
  audio.setChannel("announcer", 0);
  assert.equal(attenuation.gain.value, 1);
  const count = automation.length;
  assert.equal(mixer.duck(), undefined);
  assert.equal(automation.length, count);
  audio.toggle();
  assert.equal(connections.size, 0);
});
