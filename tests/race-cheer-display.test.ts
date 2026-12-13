import assert from "node:assert/strict";
import { test } from "node:test";
import { CheerBoard } from "../src/features/arena-playback/cheer-board";
import { nextCheerChoice, type CheerChoice } from "../src/features/arena-playback/cheer-selection";
import { createArenaSync } from "../src/features/arena-playback/sync";
import { EffectAudio } from "../src/shared/ui/pixel/effect-audio";

const sync = createArenaSync().receive({
  raceId: "race", roundNumber: 1, sequence: 4, status: "RACING", serverTime: new Date(0).toISOString(),
  raceStartsAt: new Date(0).toISOString(), raceEndsAt: new Date(60000).toISOString(),
  bettingOpen: false, bettingEndsAt: new Date(0).toISOString(),
  track: { preset: "STANDARD", startInclineDegrees: 1 },
  entries: ["수박", "러버덕", "미니카", "콜라 캔"].map((name, laneIndex) => ({ name, racerId: name, laneIndex })),
}, 0)!;

function cheer(sequence: number, racerId: string, phrase: string, combo = 1) {
  return { raceId: "race", sequence, racerId, phrase, combo, serverTime: new Date().toISOString() };
}

test("이번 경기 내 접수만 기본 선택하고 늦은 조회와 추가 접수보다 직접 선택을 우선한다", () => {
  const alive = new Set<string>();
  assert.equal(nextCheerChoice(null, "race", "A", undefined, alive), null);
  assert.equal(nextCheerChoice(null, "race", null, "수박", alive), null);
  assert.deepEqual(nextCheerChoice(null, "race", "A", "수박", alive),
    { raceId: "race", scope: "A", kind: "bet", racerId: "수박" });

  const manual: CheerChoice = { raceId: "race", scope: undefined, kind: "manual", racerId: "러버덕" };
  const confirmed = nextCheerChoice(manual, "race", "A", "수박", alive);
  assert.deepEqual(confirmed, { ...manual, scope: "A" });
  const loading = nextCheerChoice(confirmed, "race", undefined, undefined, alive);
  assert.deepEqual(nextCheerChoice(loading, "race", "A", "수박", alive), confirmed);
  assert.equal(nextCheerChoice(confirmed, "race", null, undefined, alive), null);
  assert.equal(nextCheerChoice(confirmed, "race", "B", undefined, alive), null);
  assert.equal(nextCheerChoice(confirmed, "next", "A", undefined, alive), null);
});

test("탈락 후 재조회로 베팅 대상에 복귀하지 않고 새 계정과 새 경기에서는 다시 초기화한다", () => {
  const out = new Set(["러버덕"]);
  assert.equal(nextCheerChoice(null, "race", "A", "러버덕", out), null);
  const manual: CheerChoice = { raceId: "race", scope: "A", kind: "manual", racerId: "러버덕" };
  const lost = nextCheerChoice(manual, "race", "A", "수박", out);
  assert.deepEqual(lost, { raceId: "race", scope: "A", kind: "lost", racerId: null });
  assert.deepEqual(nextCheerChoice(lost, "race", "A", "수박", out), lost);
  assert.deepEqual(nextCheerChoice(lost, "race", "B", "미니카", out),
    { raceId: "race", scope: "B", kind: "bet", racerId: "미니카" });
  const next = nextCheerChoice(lost, "next", "A", "수박", out);
  assert.deepEqual(next, { raceId: "next", scope: "A", kind: "bet", racerId: "수박" });
  assert.equal(nextCheerChoice(next, "next", "A", "수박", new Set(["수박"]))?.kind, "lost");
});

for (const limit of [3, 4] as const) {
  test(`${limit}자리에서 A 갱신 뒤 B 자리만 교체하고, 이전 만료 시각에 갱신된 두 자리 유지`, t => {
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
    const board = new CheerBoard(limit, Date.now);
    const slots = () => board.getSnapshot().slice().sort((a, b) => a.slot - b.slot)
      .map(item => [item.slot, item.name, item.phrase, item.combo]);
    const a = cheer(1, "수박", "WIN");
    assert(board.receive(a, sync));
    assert(board.receive(cheer(2, "러버덕", "HOLD_ON"), sync));
    t.mock.timers.tick(100);
    assert(board.receive(cheer(3, "수박", "PUSH"), sync));
    if (limit === 4) assert(board.receive(cheer(4, "미니카", "ALL_IN"), sync));
    const before = slots();
    assert.equal(before.length, limit);
    t.mock.timers.tick(400);
    assert(board.receive(cheer(5, "수박", "WIN", 5), sync));
    assert(board.receive(cheer(6, "콜라 캔", "WIN"), sync));
    assert.equal(board.receive(a, sync), false);
    assert.equal(board.receive({ ...a, sequence: 7, raceId: "old" }, sync), false);
    t.mock.timers.tick(2000);
    const changed = [[0, "수박", "WIN", 5], [1, "콜라 캔", "WIN", 1]];
    assert.deepEqual(slots(), [...changed, ...before.slice(2)]);
    assert.equal(board.receive({ ...a, sequence: 8 }, sync), false);
    t.mock.timers.tick(499);
    assert.deepEqual(slots(), changed);
    t.mock.timers.tick(1);
    assert.deepEqual(slots(), []);
  });
}

test("축소하면 최근 세 조합만 남고 확장과 재연결로 과거 응원을 복원하지 않는다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(4, Date.now);
  for (const [index, name] of ["수박", "러버덕", "미니카", "콜라 캔", "수박"].entries()) {
    board.receive(cheer(index + 1, name, "WIN"), sync);
  }
  board.resize(3);
  board.resize(4);
  assert.deepEqual(board.getSnapshot().map(item => [item.name, item.slot]), [["미니카", 2], ["콜라 캔", 1], ["수박", 0]]);
  board.clear();
  assert.deepEqual(board.getSnapshot(), []);
});

test("150ms 안의 관중 환호는 한 번만 재생하고 무음은 대기와 재생을 즉시 취소한다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const started: string[] = [];
  const stopped: string[] = [];
  let ended: (() => void) | undefined;
  class Context {
    state = "running";
    async resume() {}
    async close() {}
    createGain() { return { gain: { value: 0 }, connect() {}, disconnect() {} }; }
    async decodeAudioData(bytes: ArrayBuffer) { return new TextDecoder().decode(bytes); }
    createBufferSource() {
      return {
        buffer: "", onended: undefined, connect() {}, disconnect() {},
        start() { started.push(this.buffer); ended = this.onended; },
        stop() { stopped.push(this.buffer); },
      };
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: Context });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "AudioContext", original);
    else Reflect.deleteProperty(globalThis, "AudioContext");
  });
  t.mock.method(globalThis, "fetch", async (path: string) => new Response(path));
  const audio = new EffectAudio(() => {}, "arena");
  audio.toggle();
  await new Promise(resolve => setImmediate(resolve));
  audio.crowd();
  t.mock.timers.tick(149);
  assert.deepEqual(started, []);
  t.mock.timers.tick(1);
  assert.deepEqual(started, ["/pixel/audio/crowd-short.mp3"]);
  audio.crowd();
  ended!();
  t.mock.timers.tick(150);
  assert.equal(started.length, 1);
  audio.crowd();
  t.mock.timers.tick(149);
  audio.crowd();
  audio.crowd();
  t.mock.timers.tick(1);
  assert.deepEqual(started, ["/pixel/audio/crowd-short.mp3", "/pixel/audio/crowd-swell.mp3"]);
  audio.toggle();
  assert.deepEqual(stopped, ["/pixel/audio/crowd-swell.mp3"]);
  audio.toggle();
  audio.crowd();
  audio.setVolume(0);
  audio.toggle();
  t.mock.timers.tick(150);
  assert.equal(started.length, 2);
  audio.dispose();
});
