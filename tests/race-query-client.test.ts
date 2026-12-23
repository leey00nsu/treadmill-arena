import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { request as adminRequest, AdminError } from "../src/features/admin/client";
import { applyCollection, collectionQuery, lockerQuery } from "../src/features/collection/use-collection";
import { invalidateAccount, retainAccountPages } from "../src/features/player-profile/account-cache";
import { accountQuery, achievementsQuery, menuQuery } from "../src/features/player-profile/account-request";
import { currentQuery, historyQuery } from "../src/features/player-profile/use-profile";
import { rankingQuery } from "../src/features/rankings/use-rankings";
import { watchSession, watchSessionQueries } from "../src/features/sign-in/session-events";
import { syncGameTime, watchClockChanges } from "../src/shared/game-deadline";
import { onlineManager, QueryObserver } from "@tanstack/react-query";
import {
  createQueryClient, discardSession, readQuery, requestKey, runMutation, type RequestIdentity,
} from "../src/shared/lib/query/client";

const identity: RequestIdentity = { area: "account", scope: "A", endpoint: "/api/bets" };
const aborted = { name: "AbortError" };
const signal = () => new AbortController().signal;

test("two readers share parsed data and only the last cancellation aborts transport", async () => {
  const client = createQueryClient();
  const first = new AbortController();
  const second = new AbortController();
  const pending = Promise.withResolvers<string>();
  const calls: AbortSignal[] = [];
  function read(transport: AbortSignal) {
    calls.push(transport);
    return pending.promise;
  }
  const a = readQuery(client, identity, first.signal, read);
  const b = readQuery(client, { ...identity }, second.signal, read);
  assert.equal(calls.length, 1);
  first.abort();
  await assert.rejects(a, aborted);
  assert.equal(calls[0].aborted, false);
  pending.resolve("shared");
  assert.equal(await b, "shared");

  const last = new AbortController();
  const stale = readQuery(client, identity, last.signal, read);
  last.abort();
  assert.equal(calls[1].aborted, true);
  const fresh = readQuery(client, identity, signal(), async () => "replacement");
  await assert.rejects(stale, aborted);
  assert.equal(await fresh, "replacement");
  await assert.rejects(readQuery(client, identity, last.signal, read), aborted);
  assert.equal(calls.length, 2);
});

test("one changed selector, scope, permission or contract always starts a distinct read", async () => {
  const client = createQueryClient();
  const params = { cursor: "11", period: "week", raceId: "race-1", filter: "all" };
  const base = { ...identity, params };
  for (const change of [
    { params: { ...params, cursor: "10" } }, { params: { ...params, period: "day" } },
    { params: { ...params, raceId: "race-2" } }, { params: { ...params, filter: "won" } },
    { area: "admin" }, { area: "local" }, { scope: "B" }, { scope: null }, { scope: undefined },
    { contract: "receipt" }, { endpoint: "/api/wallet" },
  ] satisfies Partial<RequestIdentity>[]) {
    let calls = 0;
    const read = async () => ++calls;
    const results = await Promise.all([
      readQuery(client, base, signal(), read),
      readQuery(client, { ...base, ...change }, signal(), read),
    ]);
    assert.deepEqual(results, [1, 2]);
    assert.equal(calls, 2);
  }
});

test("session discovery shares only in flight and a failed read waits for explicit retry", async () => {
  const client = createQueryClient();
  const profile: RequestIdentity = { area: "account", endpoint: "/api/profile" };
  let calls = 0;
  const read = () => readQuery(client, profile, signal(), async () => {
    if (++calls === 2) throw new Error("offline");
    return calls;
  });
  assert.deepEqual(await Promise.all([read(), read()]), [1, 1]);
  await assert.rejects(read(), /offline/);
  assert.equal(calls, 2);
  assert.equal(await read(), 3);
  assert.notDeepEqual(requestKey(client, profile), requestKey(client, { ...profile, scope: null }));
});

test("a generation change isolates the same scope and discards late read and write outcomes", async () => {
  for (const fail of [false, true]) {
    const client = createQueryClient();
    const pending = Promise.withResolvers<string>();
    const calls: AbortSignal[] = [];
    const reads: string[] = [];
    function delayed(transport: AbortSignal) {
      calls.push(transport);
      return pending.promise;
    }
    const old = requestKey(client, identity);
    const read = readQuery(client, identity, signal(), transport => {
      reads.push("old");
      return delayed(transport);
    });
    const write = runMutation(client, identity, signal(), delayed);
    await setImmediate();
    assert.equal(calls.length, 2);
    discardSession(client);
    assert.ok(calls.every(call => call.aborted));
    assert.notDeepEqual(requestKey(client, identity), old);
    const fresh = readQuery(client, identity, signal(), async () => {
      reads.push("new");
      return "new";
    });
    assert.deepEqual(reads, ["old", "new"]);
    await Promise.all([assert.rejects(read, aborted), assert.rejects(write, aborted)]);
    if (fail) pending.reject(new Error("old failure"));
    else pending.resolve("old success");
    assert.equal(await fresh, "new");
    await setImmediate();
    assert.equal(client.getQueryData(old), undefined);
    assert.equal(client.getMutationCache().getAll().length, 0);
  }
});

test("focus and visibility share a return, but a cookie change always cancels that generation", async t => {
  const browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const tab = Object.assign(new EventTarget(), { hidden: false });
  const restore: Array<() => void> = [];
  for (const [name, value] of Object.entries({ window: browser, document: tab })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    restore.push(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  const client = createQueryClient();
  const events: string[] = [];
  const stopQueries = watchSessionQueries(client);
  const stop = watchSession({
    pause: () => events.push("pause"), recheck: () => events.push("return"),
    hide: () => events.push("hide"), refresh: () => events.push("change"),
  });
  t.after(() => {
    stop();
    stopQueries();
    restore.forEach(reset => reset());
  });
  for (const first of ["focus", "visibilitychange"]) {
    events.length = 0;
    const cached = menuQuery(client, "A").queryKey;
    client.setQueryData(cached, { name: "A" });
    tab.hidden = true;
    tab.dispatchEvent(new Event("visibilitychange"));
    assert.equal(client.getQueryData(cached), undefined);
    tab.hidden = false;
    const focus = () => browser.dispatchEvent(new Event("focus"));
    if (first === "focus") focus();
    tab.dispatchEvent(new Event("visibilitychange"));
    if (first !== "focus") focus();
    assert.deepEqual(events, ["pause", "return"]);

    const old = requestKey(client, identity);
    const pending = Promise.withResolvers<string>();
    const read = readQuery(client, identity, signal(), () => pending.promise);
    const change = Object.assign(new Event("storage"), { key: "arena-session-changed", newValue: first });
    browser.dispatchEvent(change);
    assert.deepEqual(events, ["pause", "return", "change"]);
    await assert.rejects(read, aborted);
    const fresh = { ...identity, scope: "B" };
    await readQuery(client, fresh, signal(), async () => "B");
    pending.resolve("A");
    await Promise.resolve();
    assert.equal(client.getQueryData(old), undefined);
    assert.equal(client.getQueryData(requestKey(client, fresh)), "B");
  }
  browser.dispatchEvent(new Event("pagehide"));
  browser.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  assert.deepEqual(events.slice(-2), ["hide", "change"]);
});

test("a write invalidated before dispatch never reaches the transport", async () => {
  const client = createQueryClient();
  let calls = 0;
  const write = runMutation(client, identity, signal(), async () => ++calls);
  discardSession(client);
  await assert.rejects(write, aborted);
  await setImmediate();
  assert.equal(calls, 0);
});

test("independent roots never share data or cancellation", async () => {
  const a = createQueryClient();
  const b = createQueryClient();
  const old = readQuery(a, identity, signal(), async () => "A");
  const current = readQuery(b, identity, signal(), async () => "B");
  discardSession(a);
  await assert.rejects(old, aborted);
  assert.equal(await current, "B");
});

test("offline writes fail once and never replay on reconnect", { timeout: 2000 }, async t => {
  const client = createQueryClient();
  const online = onlineManager.isOnline();
  client.mount();
  t.after(() => {
    client.unmount();
    onlineManager.setOnline(online);
  });
  let calls = 0;
  onlineManager.setOnline(false);
  await assert.rejects(runMutation(client, identity, signal(), async () => {
    calls++;
    throw new Error("offline");
  }), /offline/);
  assert.equal(calls, 1);
  onlineManager.setOnline(true);
  await setImmediate();
  assert.equal(calls, 1);
});

const weekly = { category: "hitRate", period: "week", page: 1 } as const;

test("only scoped display projections and cursor rows survive a revisit, with separate 30s and 60s limits", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const client = createQueryClient();
  t.after(() => client.clear());
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    calls++;
    const scope = new Headers(init.headers).get("X-Wallet-Scope") ?? "A";
    return Response.json({
      scope, expiresAt: new Date(Date.now() + 300_000), name: scope, points: calls,
      owned: [scope], equipped: { avatar: scope, title: null }, nextCursor: null,
      ...(path.startsWith("/api/bets") ? { history: [calls], currentBet: { amount: 10 } } : { entries: [calls] }),
      featured: [],
    });
  });
  const menu = menuQuery(client, "A");
  const locker = lockerQuery(client, "A");
  const achievements = achievementsQuery(client, "A");
  const ledger = historyQuery(client, "wallet", "A", "12");
  const bets = historyQuery(client, "bets", "A", "7");
  const read = async () => {
    await client.fetchQuery(menu);
    await client.fetchQuery(locker);
    await client.fetchQuery(achievements);
    await client.fetchQuery(ledger);
    await client.fetchQuery(bets);
  };
  await read();
  assert.deepEqual(client.getQueryData(ledger.queryKey), { entries: [4], nextCursor: null });
  assert.deepEqual(client.getQueryData(bets.queryKey), { history: [5], nextCursor: null });
  assert.ok(!("points" in client.getQueryData(locker.queryKey)!));
  assert.ok(!("scope" in client.getQueryData(menu.queryKey)!));
  t.mock.timers.tick(29_999);
  await read();
  assert.equal(calls, 5);
  t.mock.timers.tick(1);
  await read();
  assert.equal(calls, 8);
  t.mock.timers.tick(30_000);
  await read();
  assert.equal(calls, 13);
  assert.equal((await client.fetchQuery(menuQuery(client, "B"))).name, "B");
  await client.fetchQuery(historyQuery(client, "wallet", "A", "11"));
  assert.equal(calls, 15);
  for (const endpoint of ["/api/profile", "/shop/account"]) {
    const options = accountQuery(client, endpoint, endpoint === "/api/profile" ? undefined : "A");
    await client.fetchQuery(options);
    await client.fetchQuery(options);
  }
  for (let visit = 0; visit < 2; visit++) {
    await client.fetchQuery(currentQuery(client, "wallet", "A"));
    await client.fetchQuery(currentQuery(client, "bets", "A"));
    await client.fetchQuery(collectionQuery(client, "A"));
  }
  assert.equal(calls, 25);
  retainAccountPages(client, "A");
  assert.equal(client.getQueryData(menuQuery(client, "B").queryKey), undefined);
  assert.equal(client.getQueryData(menu.queryKey)?.name, "A");
  discardSession(client);
  assert.equal(client.getQueryData(menu.queryKey), undefined);
  await client.fetchQuery(menuQuery(client, "A"));
  assert.equal(calls, 26);
});

test("a purchase replaces an older shop read and invalidates dormant history without fetching it", async t => {
  const client = createQueryClient();
  t.after(() => client.clear());
  const full = collectionQuery(client, "A");
  const display = lockerQuery(client, "A");
  const ledger = historyQuery(client, "wallet", "A", "11");
  const bets = historyQuery(client, "bets", "A", "12");
  const board = rankingQuery(client, "A", weekly);
  const delayed = Promise.withResolvers<Response>();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return delayed.promise;
  });
  await client.fetchQuery({ ...ledger, queryFn: async () => ({ entries: [], nextCursor: null }) });
  await client.fetchQuery({ ...bets, queryFn: async () => ({ history: [], nextCursor: null }) });
  const observer = new QueryObserver(client, full);
  const stop = observer.subscribe(() => {});
  t.after(stop);
  const purchased = { owned: ["new"], equipped: { avatar: "new", title: null }, points: 12 };
  applyCollection(client, "A", purchased);
  await client.fetchQuery({ ...board, queryFn: async () => ({
    ...weekly, pageSize: 20, asOf: new Date().toISOString(), version: "first", total: 0,
    items: [], startsAt: null, me: null,
  }) });
  await invalidateAccount(client, "purchase", true);
  delayed.resolve(Response.json({ ...purchased, points: 100, scope: "A", expiresAt: new Date(Date.now() + 60_000) }));
  await setImmediate();
  assert.equal(calls, 1);
  assert.deepEqual(observer.getCurrentResult().data, purchased);
  assert.deepEqual(client.getQueryData(display.queryKey)?.owned, ["new"]);
  assert.equal(client.getQueryState(ledger.queryKey)?.isInvalidated, true);
  assert.equal(client.getQueryState(board.queryKey)?.isInvalidated, true);
  assert.equal(client.getQueryState(bets.queryKey)?.isInvalidated, false);
  await invalidateAccount(client, "bet");
  assert.equal(client.getQueryState(bets.queryKey)?.isInvalidated, true);
});

test("a remote change cancels even the initial pending read and fetches only the active page", async t => {
  const client = createQueryClient();
  t.after(() => client.clear());
  const old = Promise.withResolvers<Response>();
  let calls = 0;
  const state = { scope: "A", expiresAt: new Date(Date.now() + 60_000) };
  t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? old.promise :
    Response.json({ ...state, points: 54 }));
  const observer = new QueryObserver(client, collectionQuery(client, "A"));
  const stop = observer.subscribe(() => {});
  t.after(stop);
  await invalidateAccount(client, "purchase");
  assert.equal(calls, 2);
  old.resolve(Response.json({ ...state, points: 99 }));
  await setImmediate();
  assert.equal(observer.getCurrentResult().data?.points, 54);
});

test("rankings separate snapshots, period, scope and expiry, including paused time and clock jumps", async t => {
  const client = createQueryClient();
  t.after(() => client.clear());
  const end = Date.parse("2027-02-01T00:00:00+09:00");
  t.mock.timers.enable({ apis: ["Date"], now: end - 1000 });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    calls++;
    const params = new URL(path, "http://localhost").searchParams;
    const period = params.get("period");
    return Response.json({
      category: "hitRate", period, page: Number(params.get("page")), version: "v" + calls, items: [], me: {},
      asOf: new Date(Date.now()), startsAt: new Date(end - (period === "week" ? 7 : 31) * 86_400_000),
    });
  });
  const week = rankingQuery(client, "A", weekly);
  const month = rankingQuery(client, "A", { ...weekly, period: "month" });
  await client.fetchQuery(week);
  await client.fetchQuery(month);
  await client.fetchQuery(week);
  assert.equal(calls, 2);
  await client.fetchQuery(rankingQuery(client, "B", weekly));
  for (const version of ["1", "2"]) {
    await client.fetchQuery(rankingQuery(client, "A", {
      ...weekly, page: 2, snapshot: { asOf: new Date().toISOString(), version },
    }));
  }
  assert.equal(calls, 5);
  t.mock.timers.tick(1000);
  await client.fetchQuery(week);
  assert.equal(calls, 6);
  syncGameTime(end - 1, { sampleMs: 1, rate: 0, version: 1 });
  const stop = watchClockChanges(() => void invalidateAccount(client, "clock"));
  t.after(stop);
  t.mock.timers.tick(29_999);
  await client.fetchQuery(week);
  assert.equal(calls, 6);
  t.mock.timers.tick(1);
  await client.fetchQuery(week);
  assert.equal(calls, 7);
  syncGameTime(end - 1, { sampleMs: 2, rate: 0, version: 1 });
  assert.equal(client.getQueryState(week.queryKey)?.isInvalidated, false);
  syncGameTime(end + 1, { sampleMs: 3, rate: 2, version: 2 });
  assert.equal(client.getQueryState(week.queryKey)?.isInvalidated, true);
  assert.equal(client.getQueryState(month.queryKey)?.isInvalidated, true);
  assert.equal(calls, 7);
  await client.fetchQuery(week);
  assert.equal(calls, 8);
});

test("admin lists always check server permission again and a 404 revokes the previous result", async t => {
  const client = createQueryClient();
  t.after(() => client.clear());
  let calls = 0;
  let revoked = 0;
  const access = { client, scope: "A", revoke() { revoked++; discardSession(client); } };
  t.mock.method(globalThis, "fetch", async () => ++calls === 1
    ? Response.json({ users: ["first"] }) : new Response(null, { status: 404 }));
  const users = () => adminRequest(access, "users?page=1", signal());
  assert.deepEqual(await users(), { users: ["first"] });
  await assert.rejects(users(), (error: unknown) => error instanceof AdminError && error.code === "NOT_FOUND");
  assert.equal(calls, 2);
  assert.equal(revoked, 1);
  assert.equal(client.getQueryCache().getAll().length, 0);
});
