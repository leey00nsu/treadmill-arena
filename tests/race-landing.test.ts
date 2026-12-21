import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { test, type TestContext } from "node:test";
import { watchArena, watchLanding, type ArenaState, type LandingState } from "../src/features/arena-playback/controller";
import { broadcastWaiting, onBroadcastWaitChange } from "../src/shared/broadcast-wait";
import { serverTimeAt } from "../src/features/arena-playback/sync";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const waiting = { status: "WAITING", sequence: 6, roundNumber: 42, raceId: null, serverTime: iso(0) };
const betting = {
  status: "BETTING", sequence: 1, roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 43, raceId: "r43", serverTime: iso(1000),
  track: getTrackSettings("STANDARD", "v2"), bettingOpen: true, bettingEndsAt: iso(60_000), totalBetPool: 0,
  entries: ["a", "b"].map((racerId, laneIndex) => ({ racerId, laneIndex, name: racerId, userBetPool: 0 })),
};
const counts = { raceId: "r43", viewerCount: 1, participantCount: 0 };
const racing = { ...betting, status: "RACING", sequence: 4, bettingOpen: false,
  timing: raceTiming(5400, 3), raceStartsAt: iso(63_000), raceEndsAt: iso(133_000), serverTime: iso(124_000),
  replayUrl: "/replay.gz", fallsUrl: "/falls.json" };

function browser(t: TestContext, version?: string) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100 });
  t.mock.method(performance, "now", () => Date.now());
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
  const members = Array.from({ length: 72 }, (_, i) => ({
    key: String(i + 1), order: i + 1, avatar: "default", title: null,
  }));
  home.emit("race", betting);
  const { audience } = live();
  home.emit("audience-self", { key: "72", proof: "private" });
  home.emit("audience", { type: "snapshot", sequence: 80, members });
  home.emit("metrics", { ...counts, viewerCount: 72 });
  const keys = () => audience.getPlacement()?.seats.map(m => m?.key);
  const order = [
    1, 4, 5, 8, 9, 12, 13, 16, 17, 20, 21, 24, 25, 28, 29, 32, 33, 36, 37, 40, 41, 44, 45, 48, 49, 52, 53, 56, 57, 60, 61, 64, 65,
    2, 3, 6, 7, 10, 11, 14, 15, 18, 19, 22, 23, 26, 27, 30, 31, 34, 35, 38, 39, 42, 43,
    46, 47, 50, 51, 54, 55, 58, 59, 62, 63, 66, 67, 68, 69,
  ].map(String);
  const initial = [...order.slice(0, 68), "72"];
  assert.deepEqual(keys(), initial);
  assert.equal(live().metrics.getSnapshot()?.viewerCount, 72);
  assert.equal(audience.getProof(), "private");
  home.emit("audience", { type: "leave", sequence: 81, key: "1" });
  home.emit("audience", { type: "appearance", sequence: 82,
    member: { ...members[71], avatar: "avatar-cap", title: "title-brick" } });
  home.emit("race", { ...betting, roundNumber: 44, raceId: "r44", serverTime: iso(10_000) });
  assert.equal(live().audience, audience);
  assert.deepEqual(keys(), ["69", ...initial.slice(1)]);
  assert.equal(audience.getPlacement()?.seats[68]?.title, "title-brick");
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
  assert.deepEqual(keys(), ["70", ...order.slice(1)]);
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
  for (const key of ["70", "1", "72"]) {
    const source = sources.at(-1)!;
    source.emit("race", betting);
    source.emit("audience-self", { key, proof: "proof-" + key });
    source.emit("audience", { type: "snapshot", sequence: 1, members: Array.from({ length: 72 }, (_, i) =>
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

const directA = "direct." + "a".repeat(40) + ".12345678-1234-4123-8123-123456789000";
const directB = directA.slice(0, -1) + "1";
const build = (version: string, buildId?: string) => ({ status: "ready", active: true, publicPending: false, version, buildId });
const result = { ...racing, status: "RESULT", sequence: 5, serverTime: iso(133_000), runtime: draining,
  winnerRacerId: "a", rankings: [{ racerId: "a", rank: 1 }, { racerId: "b", rank: 2 }] };
const nextRace = { ...betting, roundNumber: 44, raceId: "r44", serverTime: iso(161_000), bettingEndsAt: iso(221_000),
  runtime: { phase: "ACTIVE", version: directB } };

function updating(states: LandingState[]) {
  const state = states.at(-1)!;
  assert.equal(state.status, "updating");
  return state;
}

async function answer(requests: ReturnType<typeof browser>["requests"], url: string, body: unknown) {
  const request = requests.at(-1)!;
  assert.equal(request.url, "/api/" + url);
  assert.ok(!request.signal.aborted);
  request.resolve(Response.json(body));
  await settle();
}

test("홈은 15초 결과와 첫 대기 시각을 보존하고 2초 heartbeat 중에도 30초에 안내한 뒤 같은 빌드로 복귀한다", async t => {
  const { active, sources, requests, states, live, window, stop } = browser(t, directA);
  const transitions: boolean[] = [];
  t.after(onBroadcastWaitChange(() => transitions.push(broadcastWaiting())));
  const source = sources[0];
  source.emit("race", { ...betting, runtime: { ...activeRuntime, version: directA } });
  await answer(requests, "runtime/ready", build(directA, "build-1"));
  const runtime = { ...draining, version: directA };
  source.emit("race", { ...betting, serverTime: iso(1100), runtime });
  requests[0].resolve(Response.json({ ...betting, runtime: { ...activeRuntime, version: directA } }));
  await settle();
  assert.deepEqual(live().sync.snapshot.runtime, runtime);
  const seats = live().audience;
  source.emit("audience-self", { key: "old", proof: "private" });
  source.emit("race", { ...result, runtime });
  const last = live();
  assert.equal(last.sync.snapshot.status, "RESULT");
  source.emit("race", switching);
  source.emit("handoff", { waiting: true });
  source.emit("audience-self", { key: "old", proof: "late" });
  assert.equal(seats.getProof(), undefined);
  assert.equal(updating(states).frame, last);
  assert.equal(updating(states).holding, true);
  source.onerror!();
  assert.equal(active(), 0);
  t.mock.timers.tick(1000);
  const waiting = sources[1];
  const start = requests.length;
  for (let second = 1; second <= 41; second += 2) {
    waiting.emit("handoff", { waiting: true });
    assert.equal(updating(states).frame, last);
    assert.equal(updating(states).holding, second < 15);
    assert.equal(updating(states).delayed, second >= 30);
    assert.equal(active(), 1);
    t.mock.timers.tick(1000);
    if (second === 29) assert.equal(updating(states).delayed, true);
    if (second < 41) t.mock.timers.tick(1000);
  }
  assert.equal(updating(states).delayed, true);
  assert.deepEqual(transitions, [true]);
  assert.equal(requests.length, start);
  assert.equal(sources.length, 2);
  waiting.emit("reconnect", {});
  waiting.onerror!();
  assert.equal(active(), 0);
  await answer(requests, "runtime/ready", build(directB, "build-1"));
  await answer(requests, "races/current", nextRace);
  assert.equal(active(), 1);
  const previousNotice = updating(states);
  assert.equal(previousNotice.frame, last);
  t.mock.timers.tick(200);
  sources[2].emit("race", { ...nextRace, serverTime: iso(161_100) });
  previousNotice.retry();
  assert.equal(sources.length, 3);
  assert.equal(active(), 1);
  assert.deepEqual(transitions, [true, false]);
  assert.equal(live().sync.snapshot.raceId, "r44");
  assert.equal(live().sync.snapshot.runtime?.version, directB);
  assert.equal(serverTimeAt(live().sync, performance.now()), 161_200);
  assert.equal(window.location.reload.mock.callCount(), 0);
  assert.ok(requests.every(r => r.method === "GET"));
  stop();
  assert.equal(active(), 0);
});

test("경기장은 취소 화면을 유지하며 숨김·오프라인·로그인 변경과 늦은 응답 뒤에 한 구독만 복원한다", async t => {
  const { active, sources, requests, window, stop, visible } = browser(t);
  stop();
  const states: ArenaState[] = [];
  const crowd = t.mock.fn();
  const leave = watchArena(state => states.push(state), crowd, () => {}, undefined, undefined, "v1");
  const first = sources.at(-1)!;
  first.emit("race", { ...betting, runtime: draining });
  first.emit("audience-self", { key: "1", proof: "old" });
  first.emit("audience", { type: "snapshot", sequence: 80,
    members: [{ key: "1", order: 1, avatar: "default", title: null }] });
  first.emit("race", { ...betting, status: "CANCELLED", sequence: 5, serverTime: iso(70_000),
    bettingOpen: false, cancelledAt: iso(70_000), refund: "FULL", runtime: draining });
  const cancelled = states.at(-1)!;
  assert.equal(cancelled.status, "live");
  first.emit("race", switching);
  first.emit("handoff", { waiting: true });
  first.onerror!();
  assert.equal(cancelled.audience.getProof(), undefined);
  assert.equal(cancelled.audience.getSnapshot(), null);
  t.mock.timers.tick(1000);
  const waiting = sources.at(-1)!;
  waiting.emit("handoff", { waiting: true });
  waiting.emit("reconnect", {});
  t.mock.timers.tick(13_999);
  assert.equal(updating(states).holding, true);
  assert.equal(updating(states).frame?.sync.snapshot.status, "CANCELLED");
  t.mock.timers.tick(1);
  const stale = requests.at(-1)!;
  assert.equal(stale.url, "/api/runtime/ready");
  visible(false);
  assert.ok(stale.signal.aborted);
  t.mock.timers.tick(16_000);
  assert.equal(active(), 0);
  assert.equal(requests.at(-1), stale);
  visible(true);
  assert.equal(updating(states).delayed, true);
  assert.equal(active(), 1);
  Object.assign(navigator, { onLine: false });
  window.dispatchEvent(new Event("offline"));
  t.mock.timers.tick(30_000);
  assert.equal(active(), 0);
  Object.assign(navigator, { onLine: true });
  window.dispatchEvent(new Event("online"));
  const old = sources.at(-1)!;
  old.emit("handoff", { waiting: true });
  window.dispatchEvent(new Event("arena-session-changed"));
  assert.equal(active(), 1);
  assert.ok(old.closed);
  old.emit("race", upgraded);
  old.emit("reconnect", {});
  stale.resolve(Response.json(build("v2")));
  await settle();
  assert.equal(requests.at(-1), stale);
  const manual = updating(states);
  manual.retry();
  manual.retry();
  assert.equal(active(), 0);
  await answer(requests, "runtime/ready", { ...build("v1"), publicPending: true });
  assert.equal(updating(states).delayed, true);
  assert.equal(window.location.reload.mock.callCount(), 0);
  updating(states).retry();
  await answer(requests, "runtime/ready", build("v1"));
  const next = { ...nextRace, runtime: activeRuntime };
  await answer(requests, "races/current", next);
  const fresh = sources.at(-1)!;
  fresh.emit("race", next);
  fresh.emit("audience-self", { key: "2", proof: "new" });
  fresh.emit("audience", { type: "snapshot", sequence: 1,
    members: [{ key: "2", order: 1, avatar: "default", title: null }] });
  fresh.emit("metrics", { ...counts, raceId: "r44" });
  fresh.emit("pool", { ...next, totalBetPool: 20,
    entries: next.entries.map(entry => ({ ...entry, userBetPool: 10 })) });
  const sign = { revision: 1, serverTimeMs: 161_000, paused: false, active: { nickname: "사과", title: null,
    startedAtMs: 160_000, message: "응원해", remainingMs: 5000, endsAtMs: 166_000 } };
  fresh.emit("marquee", sign);
  old.emit("cheer", { raceId: "r44", racerId: "a", phrase: "WIN", sequence: 1, senderKey: "2", serverTime: next.serverTime });
  const live = states.at(-1)!;
  assert.equal(live.status, "live");
  assert.equal(live.audience.getProof(), "new");
  assert.equal(live.audience.getPlacement()?.seats.filter(Boolean).length, 1);
  assert.equal(live.metrics.getSnapshot()?.viewerCount, 1);
  assert.equal(live.pool.getSnapshot()?.total, 20);
  const ad = live.marquee.current(161_000, performance.now());
  assert.equal(ad?.message, "응원해");
  assert.equal(live.marquee.consumeStart(ad, true), false);
  assert.equal(crowd.mock.callCount(), 0);
  assert.equal(window.location.reload.mock.callCount(), 0);
  assert.equal(active(), 1);
  assert.ok(requests.every(r => r.method === "GET"));
  leave();
  t.mock.timers.tick(60_000);
  assert.equal(active(), 0);
});

test("예고와 전환 신호가 모두 유실되어도 이전 화면에서 준비와 current 대조 후에만 복귀한다", async t => {
  const { sources, requests, live, states, active, stop } = browser(t, "v1");
  const first = sources[0];
  first.emit("race", { ...betting, runtime: activeRuntime });
  const held = live();
  first.onerror!();
  t.mock.timers.tick(1000);
  assert.equal(updating(states).frame, held);
  sources[1].emit("race", restored);
  await answer(requests, "runtime/ready", build("v1"));
  await answer(requests, "races/current", { ...nextRace, runtime: activeRuntime });
  assert.equal(active(), 0);
  assert.equal(updating(states).frame, held);
  t.mock.timers.tick(2000);
  const fresh = sources.at(-1)!;
  fresh.emit("race", { ...betting, runtime: draining });
  await answer(requests, "runtime/ready", build("v1"));
  await answer(requests, "races/current", { ...betting, runtime: draining, serverTime: iso(3000) });
  assert.equal(live().sync.snapshot.runtime?.phase, "DRAINING");
  assert.equal(serverTimeAt(live().sync, performance.now()), 3000);
  fresh.onerror!();
  t.mock.timers.tick(1000);
  await answer(requests, "runtime/ready", build("v1"));
  await answer(requests, "races/current", restored);
  sources.at(-1)!.emit("race", restored);
  assert.equal(live().sync.snapshot.status, "WAITING");
  assert.equal(active(), 1);
  stop();
});

test("대기 heartbeat 유실과 오류는 16초 상한으로 재시도하고 해제 시 타이머를 회수한다", t => {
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
  sources.at(-1)!.emit("handoff", { waiting: true });
  t.mock.timers.tick(10_000);
  for (const seconds of [1, 2, 4, 8, 16, 16]) {
    assert.equal(updating(states).delaySeconds, seconds);
    assert.equal(active(), 0);
    t.mock.timers.tick(seconds * 1000);
    assert.equal(active(), 1);
    sources.at(-1)!.onerror!();
  }
  const total = sources.length;
  stop();
  t.mock.timers.tick(60_000);
  assert.equal(sources.length, total);
});

test("다른 빌드와 오래된 문서의 자동 새로고침은 대상당 한 번으로 제한한다", async t => {
  const { sources, requests, window, states, active, stop, live } = browser(t, directA);
  sources[0].emit("race", { ...betting, runtime: { ...activeRuntime, version: directA } });
  const previous = live().audience;
  sources[0].emit("audience-pending", { proof: "old" });
  await answer(requests, "runtime/ready", build(directA, "old"));
  sources[0].emit("race", nextRace);
  await answer(requests, "runtime/ready", build(directB, "new"));
  await answer(requests, "races/current", nextRace);
  assert.equal(window.location.reload.mock.callCount(), 1);
  assert.equal(active(), 0);
  stop();
  assert.equal(previous.getProof(), undefined);
  const leave = watchLanding(state => states.push(state), directA);
  sources.at(-1)!.emit("race", nextRace);
  await answer(requests, "runtime/ready", build(directB));
  await answer(requests, "races/current", nextRace);
  assert.equal(updating(states).manualLoad, true);
  t.mock.timers.tick(60_000);
  assert.equal(window.location.reload.mock.callCount(), 1);
  assert.equal(active(), 0);
  leave();
  const rollback = { ...nextRace, runtime: { ...activeRuntime, version: directA } };
  for (let attempt = 0; attempt < 2; attempt++) {
    const end = watchLanding(state => states.push(state), directB);
    sources.at(-1)!.emit("race", rollback);
    await answer(requests, "runtime/ready", build(directA, "old"));
    await answer(requests, "races/current", rollback);
    assert.equal(window.location.reload.mock.callCount(), 2);
    assert.equal(active(), 0);
    end();
  }
});

test("GET으로 발견한 버전 변경은 준비 버전과 실제 송출이 일치해야 하고 저장소가 차단되면 수동 갱신한다", async t => {
  const { active, sources, requests, states, window, stop } = browser(t, "v1");
  t.mock.method(window.sessionStorage, "setItem", () => { throw new Error("storage unavailable"); });
  requests[0].resolve(Response.json(upgraded));
  await settle();
  assert.equal(active(), 0);
  assert.equal(states.at(-1)?.status, "updating");
  assert.equal(requests.at(-1)?.url, "/api/runtime/ready");
  requests.at(-1)!.resolve(Response.json(build("v2")));
  await settle();
  requests.at(-1)!.resolve(Response.json(restored));
  await settle();
  const delayed = states.at(-1)!;
  assert.equal(delayed.status, "updating");
  assert.equal(delayed.delaySeconds, 1);
  delayed.retry();
  requests.at(-1)!.resolve(Response.json(build("v2")));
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

test("예고 직후 연결이 끊기고 준비 조회가 실패해도 대기 GET으로 돌아가 공개 확인 전에는 복귀하지 않는다", async t => {
  const { sources, requests, states, active, stop, window } = browser(t, "v1");
  sources[0].emit("race", { ...betting, runtime: draining });
  sources[0].onerror!();
  t.mock.timers.tick(1000);
  await answer(requests, "runtime/ready", { ...build("v1"), publicPending: true });
  assert.equal(active(), 0);
  t.mock.timers.tick(2000);
  const waiting = sources.at(-1)!;
  assert.equal(active(), 1);
  waiting.emit("handoff", { waiting: true });
  waiting.emit("race", restored);
  waiting.emit("audience-self", { key: "late", proof: "old" });
  const held = updating(states).frame!;
  assert.equal(held.sync.snapshot.status, "BETTING");
  assert.equal(held.audience.getProof(), undefined);
  waiting.emit("reconnect", {});
  await answer(requests, "runtime/ready", { status: "ready", version: "v1", active: true });
  assert.equal(active(), 0);
  assert.equal(requests.at(-1)?.url, "/api/runtime/ready");
  updating(states).retry();
  await answer(requests, "runtime/ready", build("v1"));
  await answer(requests, "races/current", restored);
  const stream = sources.at(-1)!;
  stream.emit("race", restored);
  assert.equal(states.at(-1)?.status, "live");
  assert.equal(active(), 1);
  assert.equal(window.location.reload.mock.callCount(), 0);
  stop();
});

test("복귀 확인이 1초를 넘어도 정상 중계를 유지하고 시각 표본만 재측정한다", async t => {
  const { sources, requests, live, active, stop } = browser(t, "v1");
  const race = { ...betting, runtime: activeRuntime };
  sources[0].emit("race", race);
  sources[0].onerror!();
  t.mock.timers.tick(1000);
  const feed = sources[1];
  feed.emit("race", race);
  await answer(requests, "runtime/ready", build("v1"));
  t.mock.timers.tick(1200);
  await answer(requests, "races/current", race);
  assert.equal(live().sync.snapshot.raceId, race.raceId);
  for (const ms of [1500, 50]) {
    const count = requests.length;
    t.mock.timers.tick(1000);
    assert.equal(requests.length, count + 1);
    t.mock.timers.tick(ms);
    await answer(requests, "races/current", { ...race, serverTime: iso(5000 + ms) });
    assert.equal(active(), 1);
    assert.equal(sources.length, 2);
  }
  stop();
});

test("인증 대기와 같은 순번의 본인 전환 중에도 중계를 유지하고 재로그인 때 이전 구독을 버린다", t => {
  const { sources, window, active, live, stop } = browser(t);
  const source = sources[0];
  source.emit("race", betting);
  const { audience } = live();
  const proof = "view";
  source.emit("audience-pending", { proof });
  source.emit("audience-preview", { type: "snapshot", sequence: 0, members: [] });
  source.emit("metrics", { ...counts, viewerCount: 0 });
  assert.equal(live().metrics.getSnapshot()?.viewerCount, 0);
  assert.deepEqual(audience.getSnapshot()?.members, []);
  assert.equal(audience.getProof(), proof);
  assert.equal(audience.getCheerProof(), undefined);
  const member = { key: "A", order: 1, avatar: "default", title: null };
  const snapshot = { type: "snapshot", sequence: 1, members: [member] };
  source.emit("audience-preview", { type: "join", sequence: 1, member });
  source.emit("metrics", counts);
  assert.equal(audience.getPlacement()?.seats[0]?.key, "A");
  assert.equal(audience.getSnapshot()?.selfKey, undefined);
  source.emit("audience-self", { key: "A", proof });
  assert.equal(audience.getCheerProof(), undefined);
  source.emit("audience", snapshot);
  assert.equal(audience.getSnapshot()?.selfKey, "A");
  assert.equal(audience.getCheerProof(), proof);
  source.emit("audience-transition", { key: null });
  assert.equal(audience.getSnapshot()?.selfKey, undefined);
  assert.equal(audience.getCheerProof(), undefined);
  source.emit("audience-preview", snapshot);
  source.emit("race", racing);
  assert.equal(live().sync.snapshot.status, "RACING");
  assert.equal(audience.getPlacement()?.seats[0]?.key, "A");
  source.emit("audience-transition", { key: "A" });
  source.emit("audience", snapshot);
  assert.equal(audience.getCheerProof(), proof);
  source.emit("audience-transition", { key: "replacement" });
  source.emit("audience-preview", { ...snapshot, sequence: 2, members: [{ ...member, key: "replacement", order: 2 }] });
  assert.equal(audience.getSnapshot()?.selfKey, "replacement");
  assert.equal(audience.getProof(), proof);
  assert.equal(sources.length, 1);
  window.dispatchEvent(new Event("arena-session-changed"));
  const rollback = sources[1];
  rollback.emit("race", racing);
  rollback.emit("audience-self", { key: "B", proof: "fresh" });
  rollback.emit("audience", { ...snapshot, sequence: 2, members: [member, { ...member, key: "B", order: 2 }] });
  rollback.emit("metrics", { ...counts, viewerCount: 2 });
  source.emit("audience-pending", { proof });
  source.emit("audience-transition", { key: null });
  source.emit("audience-preview", snapshot);
  assert.equal(audience.getCheerProof(), "fresh");
  assert.equal(audience.getSnapshot()?.selfKey, "B");
  assert.deepEqual(audience.getPlacement()?.seats.slice(0, 1), [member]);
  assert.equal(live().metrics.getSnapshot()?.viewerCount, 2);
  assert.equal(active(), 1);
  assert.equal(sources.length, 2);
  stop();
});

test("경기장 current가 첫 중계와 같은 시각에 먼저 도착해도 10초 후 본인 구독을 다시 열지 않는다", async t => {
  const { sources, requests, stop, active } = browser(t);
  stop();
  const arena: ArenaState[] = [];
  const leave = watchArena(state => arena.push(state), () => {}, () => {});
  await answer(requests, "races/current", betting);
  const state = arena.at(-1)!;
  assert.equal(state.status, "live");
  const source = sources[1];
  source.emit("race", betting);
  source.emit("audience-pending", { proof: "current" });
  source.emit("audience-preview", { type: "snapshot", sequence: 0, members: [] });
  source.emit("audience-self", { key: "A", proof: "current" });
  source.emit("audience", { type: "snapshot", sequence: 1,
    members: [{ key: "A", order: 1, avatar: "default", title: null }] });
  t.mock.timers.tick(15_000);
  assert.equal(sources.length, 2);
  assert.equal(active(), 1);
  assert.equal(state.audience.getSnapshot()?.selfKey, "A");
  leave();
});

test("전환 신호 유실 뒤 일일 번호가 없는 구버전은 빌드 대조 후 한 번 갱신한다", async t => {
  const { sources, requests, window, active, stop } = browser(t, "v1");
  sources[0].emit("race", { ...betting, runtime: activeRuntime });
  sources[0].onerror!();
  t.mock.timers.tick(1000);
  const legacy = { ...nextRace, roundDate: undefined, dailyRoundNumber: undefined };
  sources[1].emit("race", legacy);
  await answer(requests, "runtime/ready", build(directB, "old"));
  assert.equal(window.location.reload.mock.callCount(), 0);
  await answer(requests, "races/current", legacy);
  t.mock.timers.tick(31_000);
  assert.equal(window.location.reload.mock.callCount(), 1);
  assert.equal(active(), 0);
  stop();
});
