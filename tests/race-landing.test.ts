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

function browser(t: TestContext, version?: string) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(performance, "now", () => 100);
  const storage = new Map<string, string>();
  const window = Object.assign(new EventTarget(), {
    location: { reload: t.mock.fn() },
    sessionStorage: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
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
  const requests: { url: string; method: string; signal: AbortSignal; resolve: (response: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    requests.push({ url, method: init.method ?? "GET", signal: init.signal!, resolve });
    return promise;
  });
  function visible(show: boolean) {
    document.hidden = !show;
    document.dispatchEvent(new Event("visibilitychange"));
  }
  const states: LandingState[] = [];
  const stop = watchLanding(state => states.push(state), version);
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

test("홈은 응원을 구독하지 않고 경기장 전환 뒤에만 개별 응원과 환호음을 처리한다", t => {
  const { active, sources, requests, states, live, stop, window } = browser(t);
  const home = sources[0];
  home.emit("race", racing);
  home.emit("metrics", counts);
  const current = live();
  const published = states.length;
  function cheer(source: typeof home) {
    for (const [i, racerId] of ["a", "a", "b"].entries()) {
      source.emit("cheer", { raceId: "r43", racerId, phrase: "WIN", sequence: i + 1,
        senderKey: String(i + 1), nickname: ["코드오랑우탄", "관객#00012345", "빨간사과"][i], serverTime: racing.serverTime });
    }
  }
  assert.equal(getEventListeners(home, "cheer").length, 0);
  assert.equal(getEventListeners(home, "marquee").length, 0);
  assert.ok(!("marquee" in current));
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
  const members = ["1", "2", "3"].map((key, i) => ({ key, order: i + 1, avatar: "default", title: null }));
  next.emit("audience-self", { key: "1", proof: "private" });
  next.emit("audience", { type: "snapshot", sequence: 3, members });
  cheer(next);
  cheer(next);
  const state = arena.at(-1)!;
  assert.equal(state.status, "live");
  assert.equal(serverTimeAt(state.sync, 100), 124_000);
  const sign = { revision: 1, serverTimeMs: 124_000, paused: false,
    active: { nickname: "사과", title: null, message: "응원해", remainingMs: 5000, endsAtMs: 129_000 } };
  next.emit("marquee", sign);
  assert.equal(state.marquee.current(124_000, 100)?.message, "응원해");
  assert.deepEqual(state.cheers.getSnapshot().map(e => [e.racerId, e.senderKey, e.nickname]), [
    ["a", "1", "코드오랑우탄"], ["a", "2", "관객#00012345"], ["b", "3", "빨간사과"],
  ]);
  assert.equal(crowd, 3);
  next.emit("audience", { type: "leave", sequence: 4, key: "2" });
  assert.deepEqual(state.cheers.getSnapshot().map(e => e.senderKey), ["1", "3"]);
  next.emit("cheer", { raceId: "r43", racerId: "a", phrase: "WIN", sequence: 4,
    senderKey: "2", serverTime: racing.serverTime });
  assert.equal(crowd, 3);
  next.onerror!();
  assert.equal(state.marquee.current(124_000, 100), null);
  assert.deepEqual(state.cheers.getSnapshot(), []);
  t.mock.timers.tick(1000);
  const fresh = sources.at(-1)!;
  fresh.emit("race", { ...racing, serverTime: iso(125_000) });
  next.emit("marquee", { ...sign, revision: 99 });
  assert.equal(state.marquee.current(125_000, 100), null);
  fresh.emit("marquee", { ...sign, serverTimeMs: 125_000, active: { ...sign.active, remainingMs: 4000 } });
  assert.equal(state.marquee.current(125_000, 100)?.message, "응원해");
  fresh.emit("audience-self", { key: "3", proof: "fresh" });
  fresh.emit("audience", { type: "snapshot", sequence: 5, members });
  cheer(next);
  assert.equal(crowd, 3);
  cheer(fresh);
  assert.deepEqual(state.cheers.getSnapshot(), []);
  assert.equal(crowd, 3);
  fresh.emit("cheer", { raceId: "r43", racerId: "a", phrase: "WIN", sequence: 5,
    senderKey: "3", serverTime: iso(125_000) });
  assert.equal(crowd, 4);
  fresh.emit("race", { ...betting, roundNumber: 44, raceId: "r44", serverTime: iso(140_000) });
  cheer(fresh);
  assert.deepEqual(state.cheers.getSnapshot(), []);
  assert.equal(crowd, 4);
  assert.equal(active(), 1);
  leave();
  assert.equal(active(), 0);
});

test("홈의 한 연결에서 만석·장착·라운드 교체·세션 변경과 순번 유실을 처리한다", t => {
  const { active, sources, window, requests, live, stop, visible } = browser(t);
  const home = sources[0];
  const members = Array.from({ length: 49 }, (_, i) => ({
    key: String(i + 1), order: i + 1, avatar: "default", title: null,
  }));
  home.emit("race", betting);
  const { audience } = live();
  home.emit("audience-self", { key: "49", proof: "private" });
  home.emit("audience", { type: "snapshot", sequence: 80, members });
  home.emit("metrics", { ...counts, viewerCount: 49 });
  const keys = () => audience.getPlacement()?.seats.map(m => m?.key);
  const order = [
    1, 4, 5, 8, 9, 12, 13, 16, 17, 20, 21, 24, 25, 28, 29, 32, 33, 36, 37, 40, 41, 44,
    2, 3, 6, 7, 10, 11, 14, 15, 18, 19, 22, 23, 26, 27, 30, 31, 34, 35, 38, 39, 42, 43, 45, 46,
  ].map(String);
  const initial = [...order.slice(0, 45), "49"];
  assert.deepEqual(keys(), initial);
  assert.equal(live().metrics.getSnapshot()?.viewerCount, 49);
  assert.equal(audience.getProof(), "private");
  home.emit("audience", { type: "leave", sequence: 81, key: "1" });
  home.emit("audience", { type: "appearance", sequence: 82,
    member: { ...members[48], avatar: "avatar-cap", title: "title-brick" } });
  home.emit("race", { ...betting, roundNumber: 44, raceId: "r44", serverTime: iso(10_000) });
  assert.equal(live().audience, audience);
  assert.deepEqual(keys(), ["46", ...initial.slice(1)]);
  assert.equal(audience.getPlacement()?.seats[45]?.title, "title-brick");
  assert.equal(sources.length, 1);
  window.dispatchEvent(new Event("arena-session-changed"));
  assert.equal(active(), 1);
  assert.equal(home.closed, true);
  assert.equal(audience.getProof(), undefined);
  assert.equal(keys(), undefined);
  home.emit("audience-self", { key: "1", proof: "stale" });
  assert.equal(audience.getProof(), undefined);
  const next = sources[1];
  next.emit("audience-self", { key: "2", proof: "fresh" });
  next.emit("audience", { type: "snapshot", sequence: 90, members });
  assert.deepEqual(keys(), order);
  next.emit("audience", { type: "leave", sequence: 91, key: "1" });
  assert.deepEqual(keys(), ["47", ...order.slice(1)]);
  next.emit("audience", { type: "leave", sequence: 93, key: "3" });
  assert.equal(active(), 0);
  assert.equal(audience.getSnapshot(), null);
  t.mock.timers.tick(1000);
  assert.equal(active(), 1);
  visible(false);
  assert.equal(active(), 0);
  visible(true);
  assert.equal(active(), 1);
  assert.ok(requests.every(r => r.url === "/api/races/current"));
  assert.ok(sources.every(s => getEventListeners(s, "cheer").length === 0));
  stop();
  assert.equal(getEventListeners(window, "arena-session-changed").length, 0);
  assert.equal(active(), 0);
});

test("경기장 로그인과 로그아웃은 이전 좌석을 지우고 같은 채널에서 새 본인을 보장한다", t => {
  const { active, sources, window, stop } = browser(t);
  stop();
  const states: ArenaState[] = [];
  const leave = watchArena(state => states.push(state), () => assert.fail(), () => {});
  for (const key of ["47", "1", "49"]) {
    const source = sources.at(-1)!;
    source.emit("race", betting);
    source.emit("audience-self", { key, proof: "proof-" + key });
    source.emit("audience", { type: "snapshot", sequence: 1, members: Array.from({ length: 49 }, (_, i) =>
      ({ key: String(i + 1), order: i + 1, avatar: "default", title: null })) });
    const current = states.at(-1)!;
    assert.equal(current.status, "live");
    const { audience } = current;
    assert.equal(audience.getPlacement()?.seats.filter(m => m?.key === key).length, 1);
    assert.equal(active(), 1);
    window.dispatchEvent(new Event("arena-session-changed"));
    assert.equal(source.closed, true);
    assert.equal(audience.getSnapshot(), null);
    assert.equal(audience.getProof(), undefined);
    assert.equal(active(), 1);
  }
  leave();
  assert.equal(active(), 0);
});

const activeRuntime = { phase: "ACTIVE", version: "v1" };
const draining = { ...activeRuntime, phase: "DRAINING" };
const switching = { ...waiting, roundNumber: 43, serverTime: iso(150_000),
  runtime: { ...activeRuntime, phase: "SWITCHING" } };
const restored = { ...switching, serverTime: iso(160_000), runtime: activeRuntime };
const upgraded = { ...restored, runtime: { ...activeRuntime, version: "v2" } };
const settle = () => new Promise(resolve => setImmediate(resolve));

test("홈은 결과를 유지하고 교체 중 준비 실패와 조기 준비를 재시도한 뒤 대상별 한 번만 로드한다", async t => {
  const { active, sources, requests, states, live, window, stop } = browser(t, "v1");
  const source = sources[0];
  source.emit("race", { ...betting, runtime: activeRuntime });
  const seats = live().audience;
  source.emit("race", { ...betting, serverTime: iso(1100), runtime: draining });
  requests[0].resolve(Response.json({ ...betting, runtime: activeRuntime }));
  await settle();
  assert.deepEqual(live().sync.snapshot.runtime, draining);
  assert.equal(live().audience, seats);
  assert.equal(sources.length, 1);
  source.emit("race", { ...racing, status: "RESULT", sequence: 5, serverTime: iso(133_000), runtime: draining,
    winnerRacerId: "a", rankings: [{ racerId: "a", rank: 1 }, { racerId: "b", rank: 2 }] });
  assert.equal(live().sync.snapshot.status, "RESULT");
  source.onerror!();
  const interrupted = states.at(-1)!;
  assert.equal(interrupted.status, "updating");
  assert.equal(interrupted.draining?.status, "RESULT");
  interrupted.retry();
  const beforeSwitch = states.at(-1);
  sources[1].emit("race", switching);
  assert.equal(active(), 0);
  t.mock.timers.tick(14_999);
  assert.equal(requests.at(-1)?.url, "/api/races/current");
  assert.equal(states.at(-1), beforeSwitch);
  t.mock.timers.tick(1);
  assert.equal(states.at(-1)?.status, "updating");
  assert.equal(requests.at(-1)?.url, "/api/runtime/ready");
  requests.at(-1)!.resolve(new Response(null, { status: 503 }));
  await settle();
  const delayed = states.at(-1)!;
  assert.equal(delayed.status, "updating");
  assert.equal(delayed.delaySeconds, 2);
  delayed.retry();
  async function ready(current: typeof upgraded) {
    assert.equal(requests.at(-1)?.url, "/api/runtime/ready");
    requests.at(-1)!.resolve(Response.json({ status: "ready", active: true, version: "v2" }));
    await settle();
    assert.equal(requests.at(-1)?.url, "/api/races/current");
    requests.at(-1)!.resolve(Response.json(current));
    await settle();
  }
  await ready(switching);
  assert.equal(window.location.reload.mock.callCount(), 0);
  t.mock.timers.tick(4000);
  await ready(upgraded);
  assert.equal(window.location.reload.mock.callCount(), 1);
  source.emit("race", switching);
  t.mock.timers.tick(60_000);
  assert.equal(active(), 0);
  stop();

  // A stale document served again in this tab must not reload itself.
  const leave = watchLanding(state => states.push(state), "v1");
  sources.at(-1)!.emit("race", upgraded);
  await ready(upgraded);
  const manual = states.at(-1)!;
  assert.equal(manual.status, "updating");
  assert.equal(manual.manualLoad, true);
  assert.equal(window.location.reload.mock.callCount(), 1);
  assert.ok(requests.every(r => r.method === "GET"));
  leave();
});

test("경기장 복귀는 온라인 전환과 수동 확인이 겹쳐도 시각과 좌석을 한 번만 복원한다", async t => {
  const { active, sources, requests, window, stop, visible } = browser(t);
  stop();
  const states: ArenaState[] = [];
  const leave = watchArena(state => states.push(state), () => {}, () => {}, undefined, undefined, "v1");
  const first = sources.at(-1)!;
  first.emit("race", { ...betting, runtime: draining });
  first.emit("audience-self", { key: "1", proof: "old" });
  first.emit("race", { ...betting, status: "CANCELLED", sequence: 5, serverTime: iso(70_000),
    bettingOpen: false, cancelledAt: iso(70_000), refund: "FULL", runtime: draining });
  const cancelled = states.at(-1)!;
  assert.equal(cancelled.status, "live");
  assert.equal(cancelled.sync.snapshot.status, "CANCELLED");
  first.emit("race", switching);
  t.mock.timers.tick(14_999);
  assert.equal(active(), 0);
  assert.equal(states.at(-1), cancelled);
  t.mock.timers.tick(1);
  const stale = requests.at(-1)!;
  assert.equal(stale.url, "/api/runtime/ready");
  visible(false);
  assert.equal(states.at(-1)?.status, "updating");
  assert.ok(stale.signal.aborted);
  visible(true);
  const manual = states.at(-1)!;
  assert.equal(manual.status, "updating");
  const pending = requests.at(-1)!;
  manual.retry();
  assert.ok(pending.signal.aborted);
  stale.resolve(Response.json({ status: "ready", active: true, version: "v2" }));
  pending.resolve(Response.json({ status: "ready", active: true, version: "v2" }));
  requests.at(-1)!.resolve(Response.json({ status: "ready", active: true, version: "v1", publicPending: true }));
  await settle();
  assert.equal(active(), 0);
  assert.equal(requests.at(-1)?.url, "/api/runtime/ready");
  t.mock.timers.tick(1000);
  const latest = requests.at(-1)!;
  latest.resolve(Response.json({ status: "ready", active: true, version: "v1" }));
  await settle();
  assert.equal(requests.at(-2), latest);
  requests.at(-1)!.resolve(Response.json(restored));
  await settle();
  assert.equal(active(), 1);
  const fresh = sources.at(-1)!;
  fresh.emit("race", { ...betting, roundNumber: 44, raceId: "r44", serverTime: iso(161_000), runtime: activeRuntime });
  fresh.emit("audience-self", { key: "2", proof: "new" });
  fresh.emit("audience", { type: "snapshot", sequence: 1,
    members: [{ key: "2", order: 1, avatar: "default", title: null }] });
  const live = states.at(-1)!;
  assert.equal(live.status, "live");
  assert.equal(serverTimeAt(live.sync, 100), 161_000);
  assert.equal(live.audience.getProof(), "new");
  assert.equal(live.audience.getPlacement()?.seats.filter(Boolean).length, 1);
  assert.equal(window.location.reload.mock.callCount(), 0);
  assert.ok(requests.every(r => r.method === "GET"));
  leave();
  assert.equal(active(), 0);
});

test("업데이트 확인은 16초 상한을 지키고 일반 오프라인에서는 준비 API를 호출하지 않는다", async t => {
  const { active, sources, requests, states, window, stop } = browser(t);
  sources[0].emit("race", betting);
  Object.assign(navigator, { onLine: false });
  window.dispatchEvent(new Event("offline"));
  assert.equal(states.at(-1)?.status, "offline");
  assert.equal(active(), 0);
  t.mock.timers.tick(30_000);
  assert.deepEqual(requests.map(r => r.url), ["/api/races/current"]);
  Object.assign(navigator, { onLine: true });
  window.dispatchEvent(new Event("online"));
  sources.at(-1)!.emit("race", switching);
  for (const seconds of [1, 2, 4, 8, 16, 16]) {
    const last = requests.at(-1)!;
    assert.equal(last.url, "/api/runtime/ready");
    last.resolve(new Response(null, { status: 503 }));
    await settle();
    const state = states.at(-1)!;
    assert.equal(state.status, "updating");
    assert.equal(state.delaySeconds, seconds);
    t.mock.timers.tick(seconds * 1000);
  }
  stop();
  assert.ok(requests.at(-1)!.signal.aborted);
});

test("GET으로 발견한 버전 변경은 준비 버전과 실제 송출이 일치해야 하고 저장소가 차단되면 수동 갱신한다", async t => {
  const { active, sources, requests, states, window, stop } = browser(t, "v1");
  t.mock.method(window.sessionStorage, "setItem", () => { throw new Error("storage unavailable"); });
  requests[0].resolve(Response.json(upgraded));
  await settle();
  assert.equal(active(), 0);
  assert.equal(states.at(-1)?.status, "updating");
  assert.equal(requests.at(-1)?.url, "/api/runtime/ready");
  requests.at(-1)!.resolve(Response.json({ status: "ready", active: true, version: "v2" }));
  await settle();
  requests.at(-1)!.resolve(Response.json(restored));
  await settle();
  const delayed = states.at(-1)!;
  assert.equal(delayed.status, "updating");
  assert.equal(delayed.delaySeconds, 1);
  delayed.retry();
  requests.at(-1)!.resolve(Response.json({ status: "ready", active: true, version: "v2" }));
  await settle();
  requests.at(-1)!.resolve(Response.json(upgraded));
  await settle();
  const manual = states.at(-1)!;
  assert.equal(manual.status, "updating");
  assert.equal(manual.manualLoad, true);
  t.mock.timers.tick(60_000);
  assert.equal(sources.length, 1);
  assert.equal(window.location.reload.mock.callCount(), 0);
  manual.retry();
  assert.equal(window.location.reload.mock.callCount(), 1);
  assert.ok(requests.every(r => r.method === "GET"));
  stop();
});
