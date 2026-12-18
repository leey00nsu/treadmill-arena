import assert from "node:assert/strict";
import { test } from "node:test";
import { createQueryClient } from "../src/shared/lib/query/client";
import { betPollDelay } from "../src/features/arena-playback/bet-poll";
import { lookupBet, readBetBook, submitBet } from "../src/features/arena-playback/bet-requests";
import type { Ticket } from "../src/features/arena-playback/bet-ticket";
import type { ArenaSync } from "../src/features/arena-playback/sync";

function clock(left: number, rate = 1, status = "BETTING"): ArenaSync {
  const offsetMs = 1_000_000;
  const raceMs = 2_000_000;
  return {
    receivedAt: 0, offsetMs, floorMs: raceMs,
    snapshot: {
      status, bettingOpen: status === "BETTING", bettingEndsAt: new Date(raceMs + left).toISOString(),
      clock: { realMs: offsetMs, raceMs, rate },
    } as ArenaSync["snapshot"],
  };
}

function wakeups(sync: ArenaSync, end: number) {
  const reads: number[] = [];
  let last = 0;
  for (let now = 0; now <= end;) {
    const delay = betPollDelay(sync, now, last, false, false);
    if (delay > 0) now += delay;
    else {
      assert.ok(now > last, "no duplicate request at the boundary");
      reads.push(now);
      last = now;
    }
  }
  return reads;
}

test("wake at ten game seconds, preserve the last two wall seconds and stop at close", () => {
  assert.deepEqual(wakeups(clock(18_000), 20_000), [5000, 8000, 10000, 12000, 14000, 16000]);
  assert.deepEqual(wakeups(clock(16_000), 20_000), [5000, 7000, 9000, 11000, 13000, 15000]);
  assert.equal(betPollDelay(clock(13_000), 2999, 0, false, false), 1);
  assert.equal(betPollDelay(clock(13_000), 3000, 0, false, false), 0);
  assert.equal(betPollDelay(clock(13_000), 3001, 3000, false, false), 1999);
});

test("pause, double speed and jumps change game deadlines without scaling the poll interval", () => {
  assert.deepEqual(wakeups(clock(10_001, 0), 12_000), [5000, 10000]);
  assert.deepEqual(wakeups(clock(10_000, 0), 9000), [2000, 4000, 6000, 8000]);
  assert.deepEqual(wakeups(clock(17_000, 2), 9000), [3500, 5500, 7500]);
  assert.equal(betPollDelay(clock(60_000), 2500, 0, false, false), 2500);
  assert.equal(betPollDelay(clock(9000, 0), 2500, 0, false, false), 0);
  assert.equal(betPollDelay(clock(0, 0), 2500, 0, false, false), Infinity);
});

test("pending settlement and unknown delivery each keep checking after close", () => {
  for (const sync of [clock(60_000), clock(0), clock(-1000, 1, "LOCKED"), clock(-5000, 1, "RESULT")]) {
    assert.equal(betPollDelay(sync, 700, 0, true, false), 1300);
    assert.equal(betPollDelay(sync, 700, 0, false, true), 1300);
    assert.equal(betPollDelay(sync, 3000, 0, true, true), 0);
  }
  assert.equal(betPollDelay(clock(1000, 1, "LOCKED"), 0, 0, false, false), Infinity);
  assert.equal(betPollDelay(null, 0, 0, false, false), Infinity);
});

const ticket: Ticket = {
  scope: "scope", round: 7, name: "cup",
  body: { raceId: "race", racerId: "cup", requestId: "first", amount: 5, expectedBet: 0 },
};
const receipt = { ...ticket.body, amount: 5, allIn: false };
const snapshot = {
  scope: ticket.scope, expiresAt: "2099-01-01T00:00:00Z", currentRaceId: "race",
  points: 35, currentBet: receipt, pending: true,
};
const signal = () => new AbortController().signal;

test("one lost write, shared slow receipt and independent wallet reads across closure", async t => {
  const client = createQueryClient();
  const held = Promise.withResolvers<Response>();
  let posts = 0;
  let lookups = 0;
  let wallets = 0;
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    assert.equal(headers.get("X-Wallet-Scope"), ticket.scope);
    if (init.method === "POST") {
      posts++;
      assert.deepEqual(JSON.parse(String(init.body)), ticket.body);
      throw new Error("lost response");
    }
    if (path === "/api/bets/receipt") {
      assert.equal(headers.get("X-Bet-Request-Id"), ticket.body.requestId);
      lookups++;
      return held.promise;
    }
    assert.equal(path, "/api/bets");
    wallets++;
    return Response.json(snapshot);
  });
  await assert.rejects(submitBet(client, signal(), ticket), /lost response/);
  const first = lookupBet(client, signal(), ticket);
  const other = lookupBet(client, signal(), { ...ticket, body: { ...ticket.body, amount: 1 } });
  const sync = clock(3000);
  for (const now of [2000, 4000, 6000]) {
    assert.equal(betPollDelay(sync, now, now - 2000, false, true), 0);
    const read = () => readBetBook(client, signal(), ticket.scope);
    const [a, b] = await Promise.all([read(), read()]);
    assert.equal(a.points, 35);
    assert.equal(b.currentBet?.amount, 5);
  }
  assert.deepEqual([posts, lookups, wallets], [1, 1, 3]);
  held.resolve(Response.json({ scope: ticket.scope, requestId: receipt.requestId, receipt }));
  await Promise.all([assert.rejects(other, /Unexpected bet receipt/), first.then(x => assert.deepEqual(x, { amount: 5 }))]);
  assert.equal(posts, 1);
});

test("different ticket IDs never share a receipt and a rejection does not retry", async t => {
  const client = createQueryClient();
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    if (init.method === "POST") {
      calls.push("POST");
      return Response.json({ code: "BET_CHANGED" }, { status: 409 });
    }
    const requestId = new Headers(init.headers).get("X-Bet-Request-Id")!;
    calls.push(requestId);
    return Response.json({
      scope: ticket.scope, requestId, receipt: requestId === "first" ? receipt : null, openRaceId: null,
    });
  });
  const second = { ...ticket, body: { ...ticket.body, requestId: "second" } };
  assert.deepEqual(await submitBet(client, signal(), second), { code: "BET_CHANGED" });
  assert.deepEqual(await Promise.all([lookupBet(client, signal(), ticket), lookupBet(client, signal(), second)]),
    [{ amount: 5 }, { openRaceId: null }]);
  assert.deepEqual(calls, ["POST", "first", "second"]);
});

test("post-transaction balance cannot join an older read for the same cursor", async t => {
  const client = createQueryClient();
  const held = Promise.withResolvers<Response>();
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    assert.equal(path, "/api/bets?cursor=17");
    return ++reads === 1 ? held.promise : Response.json(snapshot);
  });
  const old = new AbortController();
  const stale = readBetBook(client, old.signal, ticket.scope, "17");
  const shared = readBetBook(client, signal(), ticket.scope, "17");
  old.abort();
  await assert.rejects(stale, { name: "AbortError" });
  const fresh = await readBetBook(client, signal(), ticket.scope, "17", true);
  held.resolve(Response.json({ ...snapshot, points: 40, currentBet: null }));
  assert.equal((await shared).points, 40);
  assert.equal(fresh.points, 35);
  assert.equal(reads, 2);
});
