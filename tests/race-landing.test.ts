import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { test, type TestContext } from "node:test";
import { watchArena, watchLanding, type ArenaState, type LandingState } from "../src/features/arena-playback/controller";
import { serverTimeAt } from "../src/features/arena-playback/sync";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const waiting = { status: "WAITING", sequence: 6, roundNumber: 42, raceId: null, serverTime: iso(0) };
const betting = {
  status: "BETTING", sequence: 1, roundNumber: 43, raceId: "r43", serverTime: iso(1000),
  track: getTrackSettings("STANDARD"), bettingOpen: true, bettingEndsAt: iso(60_000), totalBetPool: 0,
  entries: ["a", "b"].map((racerId, laneIndex) => ({ racerId, laneIndex, name: racerId, userBetPool: 0 })),
};
const counts = { raceId: "r43", viewerCount: 1, participantCount: 0 };
const racing = { ...betting, status: "RACING", sequence: 4, bettingOpen: false,
  raceStartsAt: iso(63_000), raceEndsAt: iso(133_000), serverTime: iso(124_000),
  replayUrl: "/replay.gz", fallsUrl: "/falls.json" };

function browser(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => 100);
  const window = Object.assign(new EventTarget(), {
    setTimeout, clearTimeout, matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
  });
  const document = Object.assign(new EventTarget(), { hidden: false });
  const sources: Source[] = [];
  class Source extends EventTarget {
    closed = false;
    onerror?: () => void;
    constructor(readonly url: string) {
      super();
      sources.push(this);
    }
    close() { this.closed = true; }
    emit(type: string, value: unknown) {
      // 이미 큐에 들어간 이벤트는 close 이후에도 전달한다.
      this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
    }
  }
  for (const [key, value] of Object.entries({ window, document, navigator: { onLine: true }, EventSource: Source })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const requests: { url: string; signal: AbortSignal; resolve: (response: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    requests.push({ url, signal: init.signal!, resolve });
    return promise;
  });
  function visible(show: boolean) {
    document.hidden = !show;
    document.dispatchEvent(new Event("visibilitychange"));
  }
  const states: LandingState[] = [];
  const stop = watchLanding(state => states.push(state));
  function live() {
    const state = states.at(-1)!;
    assert.equal(state.status, "live");
    return state;
  }
  return { window, sources, requests, visible, states, stop, live,
    active: () => sources.filter(source => !source.closed).length };
}

test("홈은 42→43 뒤 늦은 조회와 이전 경기 지표를 버리고 숨김·복귀·해제 때 연결 하나만 관리한다", async t => {
  const { active, sources, states, requests, live, visible, stop, window } = browser(t);
  const first = sources[0];
  assert.equal(active(), 1);
  assert.equal(first.url, "/api/races/events");
  assert.deepEqual(requests.map(r => r.url), ["/api/races/current"]);
  first.emit("race", waiting);
  first.emit("metrics", { ...counts, raceId: null });
  first.emit("race", betting);
  const current = live();
  assert.equal(current.sync.snapshot.roundNumber, 43);
  assert.equal(current.metrics.getSnapshot(), null);
  first.emit("metrics", counts);
  first.emit("race", waiting);
  first.emit("metrics", { ...counts, raceId: null, viewerCount: 4 });
  requests[0].resolve(Response.json(waiting));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(live(), current);
  assert.deepEqual(current.metrics.getSnapshot(), counts);
  assert.equal(serverTimeAt(current.sync, 150), 1050);
  visible(false);
  assert.equal(active(), 0);
  assert.equal(current.metrics.getSnapshot(), null);
  assert.equal(states.at(-1)?.status, "paused");
  t.mock.timers.tick(20_000);
  assert.equal(requests.length, 1);
  visible(true);
  assert.equal(active(), 1);
  const second = sources[1];
  second.emit("race", { ...betting, serverTime: iso(25_000) });
  assert.equal(serverTimeAt(live().sync, 100), 25_000);
  assert.equal(live().metrics.getSnapshot(), null);
  second.emit("metrics", counts);
  stop();
  assert.equal(active(), 0);
  assert.ok(requests[1].signal.aborted);
  assert.equal(current.metrics.getSnapshot(), null);
  visible(true);
  window.dispatchEvent(new Event("online"));
  t.mock.timers.tick(20_000);
  assert.equal(sources.length, 2);
});

test("단절과 pagehide 때 LIVE와 인원을 지우고 복구 후 이전 연결의 응답·지표·오류를 무시한다", async t => {
  const { active, sources, states, requests, live, stop, window } = browser(t);
  const first = sources[0];
  first.emit("race", betting);
  first.emit("metrics", counts);
  const { metrics } = live();
  first.onerror!();
  assert.equal(states.at(-1)?.status, "retrying");
  assert.equal(metrics.getSnapshot(), null);
  assert.equal(active(), 0);
  assert.ok(requests[0].signal.aborted);
  t.mock.timers.tick(1000);
  assert.equal(active(), 1);
  assert.equal(states.at(-1)?.status, "connecting");
  const second = sources[1];
  requests[1].resolve(Response.json({ ...betting, serverTime: iso(3000) }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(states.at(-1)?.status, "connecting");
  second.emit("race", { ...betting, serverTime: iso(2900) });
  assert.equal(serverTimeAt(live().sync, 100), 3000);
  assert.equal(live().metrics.getSnapshot(), null);
  const latest = { ...counts, viewerCount: 2, participantCount: 1 };
  second.emit("metrics", latest);
  const current = live();
  first.emit("metrics", { ...counts, viewerCount: 9, participantCount: 8 });
  first.emit("race", racing);
  first.onerror!();
  requests[0].resolve(Response.json(racing));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(live(), current);
  assert.deepEqual(current.metrics.getSnapshot(), latest);
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(active(), 0);
  assert.equal(current.metrics.getSnapshot(), null);
  assert.equal(states.at(-1)?.status, "paused");
  window.dispatchEvent(new Event("pageshow"));
  assert.equal(active(), 1);
  sources[2].emit("unavailable", {});
  stop();
  t.mock.timers.tick(20_000);
  assert.equal(active(), 0);
  assert.equal(sources.length, 3);
});

test("홈은 응원과 계정 이벤트를 구독하지 않고 경기장 전환 뒤에만 콤보와 환호음을 처리한다", t => {
  const { active, sources, requests, states, live, stop, window } = browser(t);
  const home = sources[0];
  home.emit("race", racing);
  home.emit("metrics", counts);
  const current = live();
  const published = states.length;
  function cheer(source: typeof home) {
    for (const [i, racerId] of ["a", "a", "b"].entries()) {
      source.emit("cheer", { raceId: "r43", racerId, phrase: "WIN", sequence: i + 1,
        combo: i === 1 ? 2 : 1, serverTime: racing.serverTime });
    }
  }
  assert.equal(getEventListeners(home, "cheer").length, 0);
  assert.ok(!("cheers" in current));
  cheer(home);
  window.dispatchEvent(new Event("arena-session-started"));
  assert.equal(states.length, published);
  assert.equal(live(), current);
  assert.equal(serverTimeAt(current.sync, 100), 124_000);
  assert.deepEqual(current.metrics.getSnapshot(), counts);
  assert.deepEqual(requests.map(r => r.url), ["/api/races/current", "/replay.gz", "/falls.json"]);

  let crowd = 0;
  const arena: ArenaState[] = [];
  const leave = watchArena(state => arena.push(state), () => crowd++, () => {});
  assert.ok(home.closed);
  assert.ok(requests.slice(0, 3).every(r => r.signal.aborted));
  stop();
  assert.equal(active(), 1);
  const next = sources[1];
  next.emit("race", racing);
  cheer(next);
  const state = arena.at(-1)!;
  assert.equal(state.status, "live");
  assert.equal(serverTimeAt(state.sync, 100), 124_000);
  assert.deepEqual(state.cheers.getSnapshot().map(e => [e.racerId, e.combo]), [["a", 2], ["b", 1]]);
  assert.equal(crowd, 3);
  next.onerror!();
  assert.deepEqual(state.cheers.getSnapshot(), []);
  t.mock.timers.tick(1000);
  assert.equal(active(), 1);
  leave();
  assert.equal(active(), 0);
});
