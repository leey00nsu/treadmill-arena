import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { arenaSoundDefaults, EffectAudio, type ArenaSound } from "../src/shared/ui/pixel/effect-audio";

const c2Path = "/pixel/audio/marquee-c2.mp3";
const c2 = readFileSync("public" + c2Path);
const c2Hash = "5a18b8db2351acd2d2b7555c82a015b0023a76df5a209a9c4ffd2e0d551a5170";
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
  const failures = { storage: false, resume: false, missingC2: false, decodeC2: false };
  class Context {
    state = "suspended";
    resumes = 0;
    currentTime = 2;
    destination = {};
    constructor() { contexts.push(this); }
    async resume() {
      this.resumes++;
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
    async decodeAudioData(bytes: ArrayBuffer) {
      const data = Buffer.from(bytes);
      if (!data.equals(c2)) return data.toString();
      if (failures.decodeC2) throw new Error("invalid MP3");
      return createHash("sha256").update(data).digest("hex");
    }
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
    if (url === c2Path) return failures.missingC2 ? new Response(null, { status: 404 }) : new Response(c2);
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

const savedLevels = { bgm: 0, effects: 23, crowd: 81, announcer: 37 };

for (const enabled of [false, true]) {
  test(`다른 탭에서 ${enabled ? "켜기" : "끄기"}를 확정하면 이전 음소거 값을 버린다`, async t => {
    const { audio, storage, settings, contexts } = fixture(t);
    storage.set(storageKey, JSON.stringify({ ...savedLevels, muted: enabled }));
    audio.restoreSettings();
    audio.blockPlayback(true);
    storage.set(storageKey, JSON.stringify({ ...savedLevels, muted: !enabled }));
    audio.blockPlayback(false);
    assert.deepEqual(settings(), { ...savedLevels, muted: !enabled });
    assert.equal(contexts.length, 0);
    audio.activate();
    await settle();
    assert.equal(!!audio.mixer, enabled);
  });

  test(`첫 방문 중 저장된 ON을 차단하고 ${enabled ? "켜기" : "끄기"} 확정 시 네 음량을 보존한다`, async t => {
    const { audio, storage, settings, contexts, starts, requests } = fixture(t);
    const saved = { ...savedLevels, muted: false };
    storage.set(storageKey, JSON.stringify(saved));
    audio.restoreSettings();
    audio.blockPlayback(true);
    audio.activate();
    audio.interact();
    audio.activate(true);
    audio.play("winner");
    await settle();
    assert.deepEqual(contexts.map(c => c.resumes), []);
    assert.deepEqual(requests, []);
    assert.deepEqual(JSON.parse(storage.get(storageKey)!), saved);
    audio.confirmSound(enabled);
    assert.deepEqual(contexts.map(c => c.resumes), enabled ? [1] : []);
    await settle();
    assert.equal(starts.length, 0);
    assert.deepEqual(settings(), { ...savedLevels, muted: !enabled });
    assert.deepEqual(JSON.parse(storage.get(storageKey)!), settings());
    assert.equal(!!audio.mixer, enabled);
    if (enabled) {
      const { bgm, effects, crowd, announcer } = audio.mixer!.inputs;
      assert.deepEqual([bgm, effects, crowd, announcer].map(n => n.gain.value), [0, 0.23, 0.81, 0.37]);
    }
  });
}

test("안내 진입은 기존 출력과 재생 대기 중인 클릭을 함께 끊는다", async t => {
  const { audio, contexts, starts, stops, connections, status } = fixture(t);
  audio.toggle();
  await settle();
  audio.setMotor(true);
  audio.blockPlayback(true);
  assert.deepEqual(stops, ["motor.wav"]);
  assert.equal(connections.size, 0);
  assert.equal(audio.mixer, undefined);
  audio.blockPlayback(false);
  audio.interact();
  audio.blockPlayback(true);
  audio.interact();
  await settle();
  assert.equal(status(), "off");
  assert.deepEqual(contexts.map(c => c.state), ["closed", "closed"]);
  assert.deepEqual(starts.map(s => s.clip), ["motor.wav"]);
  assert.equal(connections.size, 0);
});

test("켜기 확정 후 재생이 거부되어도 선택을 유지하고 설정에서 재시도한다", async t => {
  const { audio, contexts, storage, settings, status, failures } = fixture(t);
  storage.set(storageKey, JSON.stringify({ ...savedLevels, muted: true }));
  audio.restoreSettings();
  audio.blockPlayback(true);
  failures.resume = true;
  audio.confirmSound(true);
  await settle();
  assert.equal(status(), "failed");
  assert.deepEqual(settings(), { ...savedLevels, muted: false });
  assert.deepEqual(JSON.parse(storage.get(storageKey)!), settings());
  failures.resume = false;
  audio.interact();
  assert.deepEqual(contexts.map(c => c.resumes), [1]);
  audio.activate(true);
  await settle();
  assert.deepEqual(contexts.map(c => c.resumes), [1, 1]);
  assert.equal(status(), "on");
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
  assert.equal(requests.length, 22);
  assert.equal(new Set(requests).size, requests.length);
});

test("경기장 C2 원본만 효과음 채널을 따르고 미로딩·0·중단·전체 무음에서 놓친 신호는 버린다", async t => {
  const { audio, requests, starts, stops, contexts } = fixture(t);
  audio.setChannel("effects", 25);
  audio.play("marquee-c2");
  assert.equal(contexts.length, 0);
  audio.toggle();
  audio.play("marquee-c2");
  await settle();
  assert.equal(requests.filter(url => url === c2Path).length, 1);
  assert.equal(starts.length, 0);
  const { bgm, effects, crowd, announcer } = audio.mixer!.inputs;
  audio.play("marquee-c2");
  assert.deepEqual(starts.map(s => s.clip), [c2Hash]);
  assert.equal(starts[0].input, effects);
  audio.stopEffects();
  assert.deepEqual(stops, [], "장면 교체 중에도 광고 시작음은 이어진다");
  const gains = () => [bgm, starts[0].input, crowd, announcer].map(input => input.gain.value);
  assert.deepEqual(gains(), [0.4, 0.25, 0.5, 0.9]);
  audio.setChannel("effects", 75);
  assert.deepEqual(gains(), [0.4, 0.75, 0.5, 0.9]);
  audio.setChannel("effects", 0);
  assert.deepEqual(stops, [c2Hash]);
  audio.play("marquee-c2");
  audio.setChannel("effects", 75);
  contexts[0].state = "suspended";
  audio.play("marquee-c2");
  await contexts[0].resume();
  audio.toggle();
  audio.play("marquee-c2");
  audio.toggle();
  await settle();
  assert.equal(starts.length, 1);
  audio.play("marquee-c2");
  assert.deepEqual(starts.map(s => s.clip), [c2Hash, c2Hash]);
});

test("홈과 미리보기는 전광판 음원을 요청하거나 재생하지 않는다", async t => {
  const { requests, starts } = fixture(t);
  for (const mode of ["home", "showcase"] as const) {
    const audio = new EffectAudio(() => {}, mode);
    t.after(() => audio.dispose());
    audio.setVolume(50);
    await settle();
    audio.play("marquee-c2");
    audio.play("click");
  }
  assert.equal(requests.includes(c2Path), false);
  assert.deepEqual(starts.map(s => s.clip), ["click.wav", "click.wav"]);
});

for (const failure of ["missingC2", "decodeC2"] as const) {
  test(`전광판 음원 오류(${failure})는 다른 효과음을 막지 않는다`, async t => {
    const { audio, requests, starts, failures, status } = fixture(t);
    failures[failure] = true;
    audio.toggle();
    await settle();
    assert.equal(status(), "on");
    audio.play("marquee-c2");
    audio.play("select");
    assert.equal(requests.filter(url => url === c2Path).length, 1);
    assert.deepEqual(starts.map(s => s.clip), ["select.wav"]);
    assert.equal(starts[0].input, audio.mixer!.inputs.effects);
  });
}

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

test("무효와 반환 효과음은 효과음 채널에서만 재생하고 무음 구간을 따라잡지 않는다", async t => {
  const { audio, starts, stops } = fixture(t);
  audio.toggle();
  await settle();
  audio.play("all-out");
  audio.play("refund-coin");
  assert.deepEqual(starts.map(s => s.clip), ["all-out.wav", "refund-coin.wav"]);
  assert.ok(starts.every(s => s.input === audio.mixer!.inputs.effects));
  audio.setChannel("effects", 0);
  assert.deepEqual(stops, ["all-out.wav", "refund-coin.wav"]);
  audio.play("all-out");
  audio.play("refund-coin");
  audio.setChannel("effects", 50);
  assert.equal(starts.length, 2);
});
