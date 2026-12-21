import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { betsRequest, receiptRequest } from "../src/app/api/bets/handler";
import { cheersRequest } from "../src/app/api/races/cheers/handler";
import type { CheerEvent } from "../src/shared/cheers";
import { arenaObserver, audienceLogin } from "../src/app/api/races/events/observer";
import { settlePending } from "../src/entities/betting/settlement";
import { placeBet, readBets, readReceipt, type BetRequest } from "../src/entities/betting/store";
import { readRankings } from "../src/entities/rankings/store.server";
import { claimDaily } from "../src/entities/wallet/rewards";
import { createCheerReceiver } from "../src/features/race-lifecycle/cheers";
import { readAudienceName, readCheerState, readCurrentRace } from "../src/features/race-lifecycle/current.server";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { seedLegacyReceipt } from "./legacy-bet-fixture";

const url = URL.parse(process.env.BETTING_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/betting_test_[a-f0-9]+$/.test(url.pathname)) {
  throw new Error("BETTING_TEST_DATABASE_URL must target an isolated loopback betting_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const connection = createDatabaseConnection(url.href);
const { db } = connection;

before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000, "PostgreSQL 17 required");
});

after(async () => {
  await Promise.all([connection.close(), oracle.end()]);
});

async function account(points = 10) {
  const id = randomUUID();
  await oracle.query('insert into "user" (id, name, email, points) values ($1, $2, $3, $4)',
    [id, "Bet test", id + "@example.invalid", points]);
  return { user: { id } };
}

async function race(t: TestContext, size = 2, allOut = false, openedAt?: string) {
  const raceId = randomUUID();
  const racers = Array.from({ length: size }, () => randomUUID());
  await oracle.query(`
    insert into races(id, status, track_condition, track_config, seed, created_at, betting_ends_at, result_rule)
    values ($1, 'BETTING', 'STANDARD', '{}', 1, coalesce($3::timestamptz,now()),
      coalesce($3::timestamptz,now()) + interval '60 seconds', $2)
  `, [raceId, allOut ? "VOID_ALL_OUT" : "RANKED", openedAt]);
  async function close() {
    await oracle.query(`update races set status='CANCELLED', cancelled_at=now(), cancel_reason='PREPARATION_FAILED'
      where id=$1 and status='BETTING'`, [raceId]);
  }
  t.after(close);
  await oracle.query(`
    insert into racers(id, name, normalized_name, status)
    select id, id, id, 'GENERATING' from unnest($1::text[]) as t(id)
  `, [racers]);
  await oracle.query(`
    insert into race_entries(race_id, racer_id, lane_index, snapshot, collider_data)
    select $1, id, lane-1, jsonb_build_object('name', id), '{}' from unnest($2::text[]) with ordinality as t(id, lane)
  `, [raceId, racers]);
  function request(amount: 1 | 5 | 10 = 5, lane = 0): BetRequest {
    return { raceId, racerId: racers[lane], requestId: randomUUID(), allIn: false, amount };
  }
  return { raceId, racers, request, close, allOut };
}

type Owner = Awaited<ReturnType<typeof account>>;

function place(owner: Owner, bet: BetRequest) {
  return db.transaction(tx => placeBet(tx, owner, bet));
}

// The observer never uses application code to derive balances, pool totals or counts.
async function state(owner: Owner, raceId: string) {
  const { rows: [row] } = await oracle.query(`
    select u.points, u.reserved_payout, u.last_daily_claim_at, r.total_bet_pool,
      u.bet_wins, u.bet_losses, u.current_streak, u.max_win_streak,
      array(select user_bet_pool from race_entries where race_id=r.id order by lane_index) as pools,
      (select count(*)::int from bets where race_id=r.id) as participants,
      (select json_agg(b order by b.race_id) from bets b where b.user_id=u.id) as bets,
      (select json_agg(l order by l.id) from point_ledger l where l.user_id=u.id) as ledger,
      (select json_agg(x order by x.request_id) from bet_receipts x where x.user_id=u.id) as receipts
    from "user" u cross join races r where u.id=$1 and r.id=$2
  `, [owner.user.id, raceId]);
  return row;
}

async function assertSingle(owner: Owner, bet: BetRequest, initial = 10) {
  const row = await state(owner, bet.raceId);
  assert.equal(row.points, initial - bet.amount);
  assert.equal(row.reserved_payout, bet.amount * 3);
  assert.equal(row.total_bet_pool, bet.amount);
  assert.equal(row.participants, 1);
  assert.equal(row.bets.length, 1);
  assert.equal(row.bets[0].amount, bet.amount);
  assert.equal(row.bets[0].status, "PENDING");
  assert.deepEqual(row.bets[0].first_equipment, { avatar: "default", title: null });
  assert.equal(row.ledger.length, 1);
  assert.equal(row.ledger[0].type, "BET");
  assert.equal(row.ledger[0].amount, -bet.amount);
  assert.equal(row.ledger[0].reference_id, bet.requestId);
  assert.equal(row.ledger[0].balance_after, row.points);
  assert.equal(row.receipts.length, 1);
  assert.equal(row.receipts[0].request_id, bet.requestId);
  assert.equal(row.receipts[0].racer_id, bet.racerId);
  assert.equal(row.receipts[0].amount, bet.amount);
  assert.equal(row.receipts[0].all_in, bet.allIn);
  const { rows } = await oracle.query(`
    select racer_id, user_bet_pool from race_entries where race_id=$1 and user_bet_pool>0
  `, [bet.raceId]);
  assert.deepEqual(rows, [{ racer_id: bet.racerId, user_bet_pool: bet.amount }]);
}

// Wait for distinct PostgreSQL backends to reach the lock before releasing it.
async function blocked(owner: Owner, attempts: BetRequest[], lockRace = false) {
  const pids: number[] = [];
  const raceId = attempts[0].raceId;
  await oracle.query("begin");
  await oracle.query(lockRace ? 'select id from races where id=$1 for update' :
    'select id from "user" where id=$1 for update', [lockRace ? raceId : owner.user.id]);
  const pending = Promise.allSettled(attempts.map(bet => db.transaction(async tx => {
    const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    pids.push(rows[0].pid);
    return placeBet(tx, owner, bet);
  })));
  try {
    const deadline = Date.now() + 5000;
    while (true) {
      const { rows } = await oracle.query(`
        select distinct pid from unnest($1::int[]) t(pid) where cardinality(pg_blocking_pids(pid))>0
      `, [pids]);
      if (rows.length === attempts.length) break;
      assert.ok(Date.now() < deadline, "expected concurrent PostgreSQL lock waits");
      await delay(10);
    }
    if (lockRace) {
      const { rows: [race] } = await oracle.query(`
        select extract(epoch from betting_ends_at-clock_timestamp())::float8 as remaining from races where id=$1
      `, [raceId]);
      assert.ok(race.remaining > 0, "request must block before betting closes");
      await oracle.query("select pg_sleep($1)", [race.remaining + 0.01]);
    }
  } finally {
    await oracle.query("rollback");
    await pending;
  }
  return pending;
}

test("concurrent retries debit once, reject altered keys, and replay the receipt after closing", async t => {
  const owner = await account();
  const round = await race(t);
  const bet = round.request();
  const [a, b] = await blocked(owner, [bet, bet]);
  assert.equal(a.status, "fulfilled");
  assert.deepEqual(a, b);
  await assertSingle(owner, bet);
  const before = await state(owner, bet.raceId);
  for (const changed of [
    { ...round.request(1), requestId: bet.requestId }, { ...bet, raceId: randomUUID() },
    { ...bet, racerId: round.request(5, 1).racerId }, { ...bet, allIn: true as const },
  ]) {
    await assert.rejects(place(owner, changed), { code: "KEY_CONFLICT" });
  }
  await round.close();
  assert.deepEqual(await place(owner, bet), a.value);
  await assert.rejects(place(owner, round.request()), { code: "BETTING_CLOSED" });
  assert.deepEqual(await state(owner, bet.raceId), before);
});

test("receipt lookup waits for an uncommitted debit instead of reporting a missing request", async t => {
  const owner = await account();
  const round = await race(t);
  const bet = round.request();
  let lookup!: ReturnType<typeof readReceipt>;
  const receipt = await db.transaction(async tx => {
    const result = await placeBet(tx, owner, bet);
    const { rows: [{ pid }] } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    lookup = readReceipt(db, owner, bet.requestId);
    const deadline = Date.now() + 5000;
    while (!(await oracle.query(`
      select pid from pg_stat_activity where datname=current_database() and $1=any(pg_blocking_pids(pid))
    `, [pid])).rowCount) {
      assert.ok(Date.now() < deadline, "lookup must wait on the account lock");
      await delay(10);
    }
    return result;
  });
  assert.deepEqual((await lookup).receipt, receipt);
  await assertSingle(owner, bet);
});

for (const lane of [0, 1]) {
  test(`different keys racing for the ${lane ? "other" : "same"} target debit only the winning amount`, async t => {
    const owner = await account(20);
    const round = await race(t);
    const attempts = [round.request(5), round.request(10, lane)];
    const results = await blocked(owner, attempts);
    const winner = results.findIndex(result => result.status === "fulfilled");
    assert.ok(winner >= 0);
    const loser = results[1 - winner];
    assert.equal(loser.status, "rejected");
    assert.equal(loser.reason.code, lane ? "TARGET_LOCKED" : "BET_CHANGED");
    await assertSingle(owner, attempts[winner], 20);
    const requestId = attempts[1 - winner].requestId;
    assert.deepEqual(await readReceipt(db, owner, requestId), { requestId, receipt: null, openRaceId: null });
  });
}

test("participation counts a single stake per account and resets next round", async t => {
  const owner = await account();
  const other = await account();
  const round = await race(t);
  const bet = round.request();
  await place(owner, bet);
  await assertSingle(owner, bet);
  async function checkMetrics(participantCount: number, raceId = round.raceId) {
    const response = await feed.events(new Request(arenaOrigin + "/api/races/events"));
    const reader = response.body!.getReader();
    try {
      const chunk = new TextDecoder().decode((await reader.read()).value);
      const data = chunk.split("event: metrics\ndata: ")[1];
      assert.deepEqual(JSON.parse(data), { raceId, viewerCount: 1, participantCount });
    } finally {
      await reader.cancel();
    }
  }
  await checkMetrics(1);
  const before = await state(owner, round.raceId);
  await place(owner, bet);
  await assert.rejects(place(owner, round.request(1)), { code: "BET_CHANGED" });
  await assert.rejects(place(owner, round.request(1, 1)), { code: "TARGET_LOCKED" });
  assert.deepEqual(await state(owner, round.raceId), before);
  await checkMetrics(1);
  const first = await readBets(db, owner);
  assert.equal(first.currentBet?.amount, 5);
  assert.equal(first.participantCount, 1);
  assert.deepEqual(first.history, [first.currentBet]);
  assert.equal(first.currentBet?.net, null);
  assert.equal(first.currentBet?.payout, null);
  assert.ok(!("finalRank" in first.history[0]));
  assert.equal(first.record.hitRate, null);
  const empty = await readBets(db, other);
  assert.deepEqual(empty.history, []);
  assert.equal(empty.currentBet, null);
  assert.equal(empty.points, 10);
  assert.equal(empty.pending, false);
  await place(other, bet);
  const row = await state(owner, round.raceId);
  assert.equal(row.points, 5);
  assert.equal(row.reserved_payout, 15);
  assert.equal(row.participants, 2);
  assert.equal(row.total_bet_pool, 10);
  assert.deepEqual(row.pools, [10, 0]);
  assert.equal((await readBets(db, owner)).participantCount, 2);
  assert.equal((await readBets(db, other)).history[0].amount, 5);
  await checkMetrics(2);
  await round.close();
  const next = await race(t);
  await checkMetrics(0, next.raceId);
  const nextBet = next.request();
  assert.equal((await readReceipt(db, owner, nextBet.requestId)).openRaceId, next.raceId);
  await place(owner, nextBet);
  await checkMetrics(1, next.raceId);
  assert.equal((await readBets(db, owner)).points, 0);
});

test("wrong race or racer, insufficient points and stale ALL-IN leave no changes", async t => {
  const owner = await account(9);
  const old = await race(t);
  await old.close();
  const round = await race(t);
  const before = await state(owner, round.raceId);
  await assert.rejects(place(owner, old.request()), { code: "BETTING_CLOSED" });
  await assert.rejects(place(owner, { ...round.request(), racerId: old.request().racerId }), { code: "NOT_ENTERED" });
  assert.deepEqual(await state(owner, round.raceId), before);
  const stale = { ...round.request(10), allIn: true as const };
  await assert.rejects(place(owner, round.request(10)), { code: "INSUFFICIENT_POINTS" });
  await assert.rejects(place(owner, stale), { code: "BALANCE_CHANGED" });
  assert.deepEqual(await state(owner, round.raceId), before);
  const all = { ...round.request(), allIn: true as const, amount: 9 };
  const receipt = await place(owner, all);
  assert.deepEqual(await place(owner, all), receipt);
  await assertSingle(owner, all, 9);
});

test("payout headroom protects later deposits and refuses both pool overflows", async t => {
  const round = await race(t);
  const owner = await account(2_147_483_637);
  const bet = round.request();
  await place(owner, bet);
  await assertSingle(owner, bet, 2_147_483_637);
  const before = await state(owner, round.raceId);
  const overflow = await account(2_147_483_646);
  const unchanged = await state(overflow, round.raceId);
  await assert.rejects(place(overflow, round.request(1)), { code: "BET_LIMIT" });
  assert.deepEqual(await state(overflow, round.raceId), unchanged);
  await assert.rejects(db.transaction(tx =>
    claimDaily(tx, owner, "2026-12-12", async () => new Date("2026-12-12T00:00Z"))), { code: "BALANCE_LIMIT" });
  assert.deepEqual(await state(owner, round.raceId), before);

  // Roll back the synthetic pool limits too, so the fixture remains consistent for later settlement.
  const other = await account(2_147_483_627);
  for (const [racePool, entryPool] of [[2147483647, 5], [5, 2147483647]]) {
    await assert.rejects(db.transaction(async tx => {
      await tx.execute(sql`update races set total_bet_pool=${racePool} where id=${round.raceId}`);
      await tx.execute(sql`update race_entries set user_bet_pool=${entryPool}
        where race_id=${round.raceId} and lane_index=0`);
      await placeBet(tx, other, round.request(1));
      assert.fail("expected pool overflow rejection");
    }), { code: "BET_LIMIT" });
    assert.deepEqual(await state(owner, round.raceId), before);
  }
  await place(other, round.request());
  const claim = await db.transaction(tx =>
    claimDaily(tx, other, "2026-12-12", async () => new Date("2026-12-12T00:00Z")));
  assert.equal(claim.status, "claimed");
  const credited = await state(other, round.raceId);
  assert.equal(credited.points, 2_147_483_632);
  assert.equal(credited.reserved_payout, 15);
  assert.equal(credited.ledger[1].amount, 10);
});

test("the database deadline passes while the race lock is held", async t => {
  const owner = await account();
  const round = await race(t);
  await oracle.query(`update races set created_at=now()-interval '59 seconds',
    betting_ends_at=now()+interval '1 second' where id=$1`, [round.raceId]);
  const before = await state(owner, round.raceId);
  const [attempt] = await blocked(owner, [round.request()], true);
  assert.equal(attempt.status, "rejected");
  assert.equal(attempt.reason.code, "BETTING_CLOSED");
  assert.deepEqual(await state(owner, round.raceId), before);
});

for (const table of ["point_ledger", "bet_receipts"]) {
  test(`forced ${table} INSERT failure rolls back all effects, same key succeeds once`, async t => {
    const owner = await account();
    const round = await race(t);
    const bet = round.request();
    const before = await state(owner, round.raceId);
    await assert.rejects(db.transaction(async tx => {
      // DDL and trigger disappear with this transaction, including on a failed assertion.
      await tx.execute(sql`
        create function pg_temp.fail_bet() returns trigger language plpgsql as $$
        begin
          if (select points from "user" where id=new.user_id)=5 then
            raise exception 'forced bet failure';
          end if;
          return new;
        end; $$
      `);
      await tx.execute(sql`create trigger fail_bet before insert on ${sql.identifier(table)}
        for each row execute function pg_temp.fail_bet()`);
      await placeBet(tx, owner, bet);
      assert.fail("expected injected failure");
    }), (error: unknown) => error instanceof Error && error.cause instanceof Error &&
      error.cause.message === "forced bet failure");
    assert.deepEqual(await state(owner, round.raceId), before);
    const receipt = await place(owner, bet);
    assert.deepEqual(await place(owner, bet), receipt);
    await assertSingle(owner, bet);
  });
}

test("private request scope, strict JSON, conflict responses and owner-only history", async t => {
  const origin = "http://127.0.0.1:3432";
  const previous = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = origin;
  t.after(() => {
    if (previous === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previous;
  });
  const owner = await account(20);
  const other = await account();
  const round = await race(t);
  const { raceId, racerId, requestId, amount } = round.request();
  const body = { raceId, racerId, requestId, amount };
  const api = {
    session: async (headers: Headers) => {
      const token = headers.get("cookie");
      if (!token) return null;
      return { ...(token === "session-a" ? owner : other), session: { token, expiresAt: new Date(Date.now() + 60000) } };
    },
    database: () => db,
  };
  const profiles = [
    { name: "테스트 하늘", image: "https://lh3.googleusercontent.com/sky" },
    { name: "테스트 바다", image: "https://lh3.googleusercontent.com/sea" },
  ];
  for (const [index, session] of [owner, other].entries()) {
    const { name, image } = profiles[index];
    await oracle.query('update "user" set name=$1, image=$2 where id=$3', [name, image, session.user.id]);
  }
  async function request(status: number, data?: unknown, headers: Record<string, string> = {}, query = "") {
    const response = await betsRequest(new Request(origin + "/api/bets" + query, {
      method: data === undefined ? "GET" : "POST", body: JSON.stringify(data),
      headers: { origin, cookie: "session-a", "content-type": "application/json", ...headers },
    }), api);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const text = await response.text();
    for (const secret of [owner.user.id, other.user.id, "session-a", "session-b", "userId", "entryId"]) {
      assert.ok(!text.includes(secret));
    }
    const payload = JSON.parse(text);
    if (status === 200 && !payload.receipt) {
      const self = headers.cookie === "session-b" ? 1 : 0;
      assert.deepEqual(payload.profile, profiles[self]);
      assert.ok(!text.includes(profiles[1 - self].name) && !text.includes(profiles[1 - self].image));
      assert.doesNotMatch(text, /"email"|"token"|@example\.invalid/);
    } else {
      assert.ok(!("profile" in payload));
    }
    return payload;
  }

  const { scope } = await request(200);
  const scoped = { "x-wallet-scope": scope };
  const changed = { ...scoped, cookie: "session-b" };
  async function lookup(status: number, id = requestId, headers: Record<string, string> = {}, query = "") {
    const response = await receiptRequest(new Request(origin + "/api/bets/receipt" + query, {
      headers: { cookie: "session-a", ...scoped, "x-bet-request-id": id, ...headers },
    }), api);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const data = await response.json();
    if (status === 200) {
      assert.equal(data.requestId, id);
      assert.equal(data.scope, headers["x-wallet-scope"] ?? scope);
    }
    return data;
  }
  await lookup(401, requestId, { cookie: "" });
  await lookup(409, requestId, changed);
  await lookup(400, "bad");
  await lookup(400, requestId, {}, "?cursor=1");
  const missing = await lookup(200);
  assert.equal(missing.receipt, null);
  assert.equal(missing.openRaceId, raceId);
  await request(401, undefined, { cookie: "" });
  await request(401, body, { cookie: "" });
  await request(403, body, { ...scoped, origin: "https://other.invalid" });
  await request(409, body, changed);
  await request(409, undefined, changed, "?cursor=1");
  await request(400, body);
  await request(400, body, { ...scoped, "content-type": "text/plain" });
  await request(400, body, scoped, "?cursor=1");
  for (const query of ["?userId=other", "?cursor=1&cursor=2", "?cursor=0", "?cursor=9223372036854775808"]) {
    await request(400, undefined, scoped, query);
  }
  for (const invalid of [
    { expectedBet: -1 }, { expectedBet: "1" }, { userId: other.user.id }, { raceId: "1" }, { requestId: null }, { racerId: "" }, { racerId: "\0" },
    { amount: 0 }, { amount: 2 }, { amount: "5" }, { amount: "ALL-IN" }, { displayedPoints: 10 },
    { amount: "ALL-IN", displayedPoints: 1.5 },
  ]) await request(400, { ...body, ...invalid }, scoped);
  const before = await state(owner, raceId);
  assert.equal(before.ledger, null);
  assert.equal((await request(409, { ...body, expectedBet: 5 }, scoped)).code, "BET_CHANGED");
  const all = { ...body, amount: "ALL-IN", requestId: randomUUID() };
  assert.equal((await request(409, { ...all, displayedPoints: 10 }, scoped)).code, "BALANCE_CHANGED");
  assert.deepEqual(await state(owner, raceId), before);

  const { receipt } = await request(200, { ...body, expectedBet: 0 }, scoped);
  assert.equal(receipt.amount, 5);
  assert.equal(receipt.requestId, requestId);
  await assertSingle(owner, { ...body, allIn: false, amount: 5 }, 20);
  const confirmed = await state(owner, raceId);
  const found = await lookup(200);
  assert.deepEqual(found.receipt, receipt);
  assert.equal(found.openRaceId, null);
  const otherScope = (await request(200, undefined, { cookie: "session-b" })).scope;
  const otherHeaders = { cookie: "session-b", "x-wallet-scope": otherScope };
  const otherLookup = await lookup(200, requestId, otherHeaders);
  assert.equal(otherLookup.receipt, null);
  assert.equal(otherLookup.openRaceId, raceId);
  const unaccepted = await lookup(200, randomUUID());
  assert.equal(unaccepted.receipt, null);
  assert.equal(unaccepted.openRaceId, null);
  for (const expectedBet of [undefined, 0, 5]) {
    assert.deepEqual((await request(200, { ...body, expectedBet }, scoped)).receipt, receipt);
    const fresh = { ...body, requestId: randomUUID(), expectedBet };
    assert.equal((await request(409, fresh, scoped)).code, "BET_CHANGED");
    assert.equal((await request(409, { ...fresh, racerId: round.racers[1] }, scoped)).code, "TARGET_LOCKED");
  }
  assert.equal((await request(409, { ...all, expectedBet: 5, displayedPoints: 15 }, scoped)).code, "BET_CHANGED");
  for (const change of [{ amount: 1 }, { racerId: round.racers[1] }, { raceId: randomUUID() },
    { amount: "ALL-IN", displayedPoints: 5 }]) {
    assert.equal((await request(409, { ...body, ...change }, scoped)).code, "KEY_CONFLICT");
  }
  assert.deepEqual(await state(owner, raceId), confirmed);
  const page = await request(200, undefined, scoped);
  assert.equal(page.points, 15);
  assert.equal(page.currentBet.amount, 5);
  assert.equal(page.currentBet.racerId, racerId);
  assert.equal(page.pending, true);
  assert.deepEqual(page.history, [page.currentBet]);
  assert.equal(page.participantCount, 1);
  const empty = await request(200, undefined, { cookie: "session-b" });
  assert.equal(empty.currentBet, null);
  assert.equal(empty.points, 10);
  assert.equal(empty.pending, false);
  assert.deepEqual(empty.history, []);
  const replay = { ...all, displayedPoints: 10 };
  const accepted = await request(200, replay, otherHeaders);
  await round.close();
  assert.deepEqual((await lookup(200, all.requestId, otherHeaders)).receipt, accepted.receipt);
  assert.equal((await lookup(200, randomUUID(), otherHeaders)).openRaceId, null);
  assert.deepEqual((await request(200, replay, otherHeaders)).receipt, accepted.receipt);
  assert.deepEqual((await request(200, body, scoped)).receipt, receipt);
  assert.equal((await request(409, { ...body, requestId: randomUUID() }, scoped)).code, "BETTING_CLOSED");
});

test("history pages use exclusive round cursors while retaining the current bet", async t => {
  const owner = await account(21);
  const empty = await readBets(db, owner);
  assert.deepEqual(empty.history, []);
  assert.equal(empty.nextCursor, null);
  for (let count = 1; count <= 21; count++) {
    const round = await race(t);
    await place(owner, round.request(1));
    if ([10, 11, 21].includes(count)) {
      const { rows } = await oracle.query(`
        select r.round_number, b.race_id, b.amount, u.points
        from bets b join races r on r.id=b.race_id join "user" u on u.id=b.user_id
        where b.user_id=$1 order by r.round_number desc
      `, [owner.user.id]);
      assert.equal(rows.length, count);
      const rounds = rows.map(row => Number(row.round_number));
      const cursors = new Map<number, string>();
      for (const offset of count === 21 ? [0, 10, 20, 10, 0] : count === 11 ? [0, 10, 0] : [0]) {
        const page = await readBets(db, owner, cursors.get(offset));
        assert.deepEqual(page.history.map(bet => bet.roundNumber), rounds.slice(offset, offset + 10));
        assert.equal(page.nextCursor, count > offset + 10 ? String(rounds[offset + 9]) : null);
        if (page.nextCursor) cursors.set(offset + 10, page.nextCursor);
        assert.equal(page.points, rows[0].points);
        assert.equal(page.pending, true);
        assert.equal(page.currentBet?.raceId, rows[0].race_id);
        assert.equal(page.currentBet?.amount, rows[0].amount);
      }
    }
    if (count < 21) await round.close();
  }
});

type Round = Awaited<ReturnType<typeof race>>;

// Give each lane its one-based rank. The prepared order is deliberately private until FINISHED.
async function publish(round: Round, status: "LOCKED" | "RACING" | "FINISHED", closeAt?: string) {
  const elapsed = { LOCKED: 1, RACING: 5, FINISHED: 14 }[status];
  const prepared = {
    endTick: 600, overtimePlaybackRate: 3, secret: "hidden-result", racerIds: round.racers,
    eliminations: round.allOut ? round.racers.map(racerId => ({ racerId, tick: 600 })) : [],
    rankings: round.racers.map((racerId, i) => ({ racerId, rank: i + 1 })),
  };
  if (status === "FINISHED" && !round.allOut) {
    await oracle.query("update race_entries set final_rank=lane_index+1 where race_id=$1", [round.raceId]);
  }
  await oracle.query(`
    update races set status=$2, created_at=t-interval '60 seconds', betting_ends_at=t,
      attempt=1, attempt_expires_at=t+interval '4 seconds', published_at=t,
      race_starts_at=t+interval '3 seconds', race_ends_at=t+interval '13 seconds',
      replay_url='/replay.gz', falls_url='/falls.json', prepared_result=$3,
      finished_at=case when $2='FINISHED' then t+interval '13 seconds' end,
      result_reason=case when $2='FINISHED' and $6 then 'ALL_OUT' end,
      winner_racer_id=case when $2='FINISHED' and not $6 then $4::text end
    from (select coalesce($7::timestamptz,now()-$5*interval '1 second') as t) timing where id=$1
  `, [round.raceId, status, prepared, round.racers[0], elapsed, round.allOut, closeAt]);
}

const arenaOrigin = "http://127.0.0.1:3432";

async function personal(owner: Owner) {
  const response = await betsRequest(new Request(arenaOrigin + "/api/bets"), {
    session: async () => ({ ...owner, session: { token: randomUUID(), expiresAt: new Date(Date.now() + 60000) } }),
    database: () => db,
  });
  assert.equal(response.status, 200);
  return response.json();
}

test("legacy combined 1P requests pay 3P once for third, single 1P and 4th place draws have no hit rate", async t => {
  const round = await race(t, 8);
  const owner = await account();
  const draw = await account();
  const fourth = await account();
  const first = round.request(1, 2);
  await place(owner, first);
  const secondId = await seedLegacyReceipt(oracle, owner, round.raceId, 1);
  const before = await state(owner, round.raceId);
  assert.equal(before.receipts.length, 2);
  await assert.rejects(place(owner, { ...round.request(1, 2), expectedBet: 2 }), { code: "BET_CHANGED" });
  assert.deepEqual(await state(owner, round.raceId), before);
  await place(draw, round.request(1, 2));
  await place(fourth, round.request(5, 3));
  await publish(round, "FINISHED");
  const pending = await personal(owner);
  assert.equal(pending.currentBet.status, "PENDING");
  assert.equal(pending.currentBet.payout, null);
  assert.equal(pending.currentBet.finalRank, 3);
  assert.equal(await settlePending(db), 0);
  const row = await state(owner, round.raceId);
  assert.equal(row.points, 11);
  assert.equal(row.reserved_payout, 0);
  assert.equal(row.bet_wins, 1);
  assert.equal(row.bets.length, 1);
  assert.equal(row.bets[0].payout, 3);
  assert.equal(row.bets[0].status, "WON");
  assert.deepEqual(row.ledger.map((e: { amount: number }) => e.amount), [-1, -1, 3]);
  assert.equal(row.ledger[2].reference_id, row.bets[0].id);
  assert.equal((await personal(owner)).currentBet.net, 1);
  assert.deepEqual(row.receipts, before.receipts);
  for (const requestId of [first.requestId, secondId]) {
    const replay = await place(owner, { ...first, requestId, expectedBet: 1 });
    assert.equal(replay.amount, 1);
    assert.equal(replay.requestId, requestId);
    assert.deepEqual((await readReceipt(db, owner, requestId)).receipt, replay);
  }
  assert.equal(await settlePending(db), 0);
  assert.deepEqual(await state(owner, round.raceId), row);
  for (const player of [draw, fourth]) {
    const page = await personal(player);
    assert.equal(page.currentBet.status, "DRAW");
    assert.equal(page.currentBet.net, 0);
    assert.equal(page.points, 10);
    assert.equal(page.record.hitRate, null);
  }
});

test("preparation cancellation refunds a legacy 5P + 10P stake once and keeps both receipts", async t => {
  const owner = await account(20);
  const round = await race(t);
  await oracle.query('update "user" set bet_wins=5, bet_losses=4, current_streak=-2, max_win_streak=3 where id=$1',
    [owner.user.id]);
  await place(owner, round.request(5));
  await seedLegacyReceipt(oracle, owner, round.raceId, 10);
  const before = await state(owner, round.raceId);
  assert.deepEqual([before.points, before.reserved_payout, before.total_bet_pool, before.participants], [5, 45, 15, 1]);
  assert.equal(before.receipts.length, 2);
  await round.close();
  assert.equal(await settlePending(db), 0);
  const row = await state(owner, round.raceId);
  assert.deepEqual([row.points, row.reserved_payout], [20, 0]);
  assert.deepEqual([row.bet_wins, row.bet_losses, row.current_streak, row.max_win_streak], [5, 4, -2, 3]);
  assert.deepEqual([row.bets[0].status, row.bets[0].payout], ["REFUNDED", 15]);
  assert.deepEqual(row.receipts, before.receipts);
  assert.deepEqual(row.ledger.map((e: { type: string; amount: number }) => [e.type, e.amount]),
    [["BET", -5], ["BET", -10], ["REFUND", 15]]);
  assert.equal(row.ledger[2].reference_id, row.bets[0].id);
  assert.equal(await settlePending(db), 0);
  assert.deepEqual(await state(owner, round.raceId), row);
});

test("all-time hit rate counts one legacy win, excluding cancellation and ALL OUT refunds", async t => {
  const owner = await account(20);
  const peer = await account(20);
  const names = [owner, peer].map(actor => "P" + actor.user.id.slice(0, 8));
  await oracle.query("insert into player_profile(user_id,nickname,rankings_public) values ($1,$2,true),($3,$4,true)",
    [owner.user.id, names[0], peer.user.id, names[1]]);
  const history = ["WON", "LOST", "WON", "LOST", "WON", "LOST", "WON", "LOST", "WON"];
  for (const status of history) {
    const round = await race(t, 5);
    for (const actor of [owner, peer]) await place(actor, round.request(1, status === "WON" ? 1 : 4));
    await publish(round, "FINISHED");
  }
  const cancelled = await race(t);
  await place(owner, cancelled.request(1));
  await cancelled.close();
  const voided = await race(t, 2, true);
  await place(owner, voided.request(1));
  await publish(voided, "FINISHED");
  assert.equal(await settlePending(db), 0);
  const prior = await readBets(db, owner);
  assert.deepEqual([prior.record.betWins, prior.record.betLosses], [5, 4]);
  assert.deepEqual(prior.history.slice(0, 2).map(bet => bet.status), ["REFUNDED", "REFUNDED"]);
  assert.equal(prior.history[0].resultReason, "ALL_OUT");

  const final = await race(t, 5);
  await place(owner, final.request(1, 2));
  await seedLegacyReceipt(oracle, owner, final.raceId, 1);
  await place(peer, final.request(1, 4));
  await publish(final, "FINISHED");
  assert.equal(await settlePending(db), 0);
  const { rows: [{ cutoff }] } = await oracle.query("select clock_timestamp() + interval '1 millisecond' as cutoff");
  const query = { category: "hitRate", period: "all", page: 1, startsAt: null, asOf: cutoff.toISOString() } as const;
  const ranks = await readRankings(db, query, null);
  assert.ok(ranks !== "changed");
  const [winner, control] = names.map(name => ranks.items.find(item => item.nickname === name));
  assert.ok(winner && control && winner.rank < control.rank);
  for (const [actor, entry, last] of [[owner, winner, "WON"], [peer, control, "LOST"]] as const) {
    const expected = [...history, last];
    const wins = expected.filter(status => status === "WON").length;
    const losses = expected.length - wins;
    const { rows } = await oracle.query(`
      select b.status from bets b join races r on r.id=b.race_id
      where b.user_id=$1 and b.status in ('WON','LOST') order by r.round_number
    `, [actor.user.id]);
    assert.deepEqual(rows.map(row => row.status), expected);
    assert.deepEqual([entry.wins, entry.losses, entry.score], [wins, losses, wins / expected.length]);
  }
  const record = await state(owner, final.raceId);
  assert.deepEqual([record.bet_wins, record.bet_losses], [6, 4]);
  assert.equal(await settlePending(db), 0);
  assert.deepEqual(await state(owner, final.raceId), record);
  assert.deepEqual(await readRankings(db, query, null), ranks);
});

test("failed credit rolls back the oldest bet, peers recover, competing workers and restart settle once in order", async t => {
  const owner = await account(50);
  const other = await account();
  let raceId = "";
  for (const rank of [1, 3, 4, null, 5]) {
    const round = await race(t, 8);
    raceId = round.raceId;
    await place(owner, round.request(5, (rank ?? 1) - 1));
    if (rank === 1) await place(other, round.request(5, 1));
    if (rank) await publish(round, "FINISHED");
    else await round.close();
  }
  const before = await state(owner, raceId);
  assert.equal(before.reserved_payout, 75);
  // The outer transaction holds temporary DDL. Each worker transaction is a savepoint here.
  await db.transaction(async tx => {
    await tx.execute(sql`
      create function pg_temp.fail_credit() returns trigger language plpgsql as $$
      begin
        raise exception 'forced settlement failure';
      end; $$
    `);
    await tx.execute(sql`select set_config('test.credit_owner', ${owner.user.id}, true)`);
    await tx.execute(sql`create trigger fail_credit before insert on point_ledger
      for each row when (new.user_id = current_setting('test.credit_owner') and new.type='PAYOUT')
      execute function pg_temp.fail_credit()`);
    assert.equal(await settlePending(tx), 1);
    await tx.execute(sql`drop trigger fail_credit on point_ledger`);
  });
  assert.deepEqual(await state(owner, raceId), before);
  assert.equal((await state(other, raceId)).points, 15);

  const second = createDatabaseConnection(url!.href);
  try {
    assert.deepEqual(await Promise.all([settlePending(db), settlePending(second.db)]), [0, 0]);
  } finally {
    await second.close();
  }
  const { rows } = await oracle.query(`
    select b.status, b.payout, l.type, l.amount, l.balance_after,
      row_number() over (order by l.id)::int as sequence
    from bets b join races r on b.race_id=r.id
    left join point_ledger l on l.user_id=b.user_id and l.reference_id=b.id::text
    where b.user_id=$1 order by r.round_number
  `, [owner.user.id]);
  assert.deepEqual(rows, [
    { status: "WON", payout: 15, type: "PAYOUT", amount: 15, balance_after: 40, sequence: 1 },
    { status: "WON", payout: 7, type: "PAYOUT", amount: 7, balance_after: 47, sequence: 2 },
    { status: "DRAW", payout: 5, type: "PAYOUT", amount: 5, balance_after: 52, sequence: 3 },
    { status: "REFUNDED", payout: 5, type: "REFUND", amount: 5, balance_after: 57, sequence: 4 },
    { status: "LOST", payout: 0, type: null, amount: null, balance_after: null, sequence: 5 },
  ]);
  const settled = await state(owner, raceId);
  assert.equal(settled.points, 57);
  assert.equal(settled.reserved_payout, 0);
  assert.equal(settled.ledger.length, 9);
  assert.deepEqual([settled.bet_wins, settled.bet_losses, settled.current_streak, settled.max_win_streak], [2, 1, -1, 2]);
  const page = await personal(owner);
  assert.deepEqual(page.record, { betWins: 2, betLosses: 1, currentStreak: -1, maxWinStreak: 2, hitRate: 2 / 3 });
  assert.deepEqual(page.history.map((b: { net: number }) => b.net), [-5, 0, 0, 2, 10]);
  const restart = createDatabaseConnection(url!.href);
  try {
    assert.equal(await settlePending(restart.db), 0);
    assert.deepEqual(await state(owner, raceId), settled);
  } finally {
    await restart.close();
  }
});

const feed = createRaceFeed(() => readCurrentRace(oracle));

async function frame(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const chunk = await reader.read();
  assert.equal(chunk.done, false);
  const text = new TextDecoder().decode(chunk.value);
  assert.doesNotMatch(text, /hidden-result|preparedResult|prepared_result|userId|token|points|payout|scope|RELIEF/);
  return JSON.parse(text.split("data: ")[1].split("\n")[0]);
}

for (const size of [8, 10]) {
  test(`${size} entrants: private and public responses wait for confirmation, third pays 15P`, async t => {
    const owner = await account();
    const round = await race(t, size);
    await place(owner, round.request(10, 2));
    if (size === 10) await place(await account(), round.request(5, 9));
    const participants = size === 8 ? 1 : 2;
    const reader = (await feed.events(new Request(arenaOrigin + "/api/races/events"))).body!.getReader();
    t.after(() => reader.cancel());
    assert.equal((await frame(reader)).entries.length, size);
    for (const status of ["LOCKED", "RACING", "FINISHED"] as const) {
      await publish(round, status);
      const current = await (await feed.current()).json();
      const event = await frame(reader);
      const page = await personal(owner);
      assert.equal(page.participantCount, participants);
      for (const state of [current, event]) {
        assert.equal(state.status, status === "FINISHED" ? "RESULT" : status);
        if (status === "FINISHED") {
          assert.equal(state.winnerRacerId, round.racers[0]);
          assert.equal(state.rankings[2].racerId, round.racers[2]);
        }
      }
      if (status !== "FINISHED") {
        assert.doesNotMatch(JSON.stringify([current, event, page]),
          /hidden-result|preparedResult|prepared_result|winnerRacerId|winnerPropId|rankings|finalRank/);
        assert.equal(await settlePending(db), 0);
        const row = await state(owner, round.raceId);
        assert.equal(row.bets[0].status, "PENDING");
        assert.equal(row.points, 0);
      }
    }
    assert.equal(await settlePending(db), 0);
    const row = await state(owner, round.raceId);
    assert.equal(row.points, 15);
    assert.equal(row.bets[0].payout, 15);
    assert.equal(row.ledger[1].amount, 15);
    assert.equal(row.participants, participants);
    assert.equal((await personal(owner)).currentBet.finalRank, 3);
  });
}

async function viewer(t: TestContext, points = 0) {
  const previous = process.env.BETTER_AUTH_URL;
  process.env.BETTER_AUTH_URL = arenaOrigin;
  t.after(() => {
    if (previous === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previous;
  });
  const owner = await account(points);
  const token = randomUUID();
  await oracle.query(`
    insert into session(id, user_id, token, expires_at, updated_at)
    values ($1, $2, $3, (now() at time zone 'UTC') + interval '1 hour', now())
  `, [randomUUID(), owner.user.id, token]);
  const api = {
    session: async () => ({ ...owner, session: { token, expiresAt: new Date(Date.now() + 3600000) } }),
    database: () => db,
  };
  const headers = {
    cookie: "test-session", referer: arenaOrigin + "/arena", accept: "text/event-stream",
    "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
  };
  function request(overrides = {}, method = "GET", signal?: AbortSignal) {
    return new Request(arenaOrigin + "/api/races/events", { method, headers: { ...headers, ...overrides }, signal });
  }
  async function watch() {
    const controller = new AbortController();
    const req = request({}, "GET", controller.signal);
    const observe = arenaObserver(req, api);
    assert.ok(observe);
    const events: { raceId: string; reason: string; pending: Promise<void> }[] = [];
    const response = await feed.events(req, (event, active) => {
      const pending = observe(event, active);
      events.push({ ...event, pending });
      return pending;
    });
    const reader = response.body!.getReader();
    t.after(() => reader.cancel());
    async function betting(raceId: string) {
      const message = await frame(reader);
      assert.equal(message.status, "BETTING");
      assert.equal(message.raceId, raceId);
      assert.ok(!JSON.stringify(message).includes(owner.user.id));
      assert.ok(!JSON.stringify(message).includes(token));
      const observed = events.at(-1)!;
      assert.equal(observed.raceId, raceId);
      assert.equal(observed.reason, events.length === 1 ? "ENTER" : "NEW_ROUND");
      await observed.pending;
    }
    return { reader, events, betting, abort: () => controller.abort() };
  }
  return { owner, api, token, request, watch };
}

// Run the real queries on one connection and observe committed effects from another.
async function cheerClient(t: TestContext, afterQuery: (command: string) => Promise<void>) {
  const client = new Client({ connectionString: url!.href });
  await client.connect();
  t.after(() => client.end());
  const query = client.query.bind(client);
  client.query = (async (statement: string, values: unknown[]) => {
    const result = await query(statement, values);
    await afterQuery(result.command);
    return result;
  }) as typeof client.query;
  return client;
}

async function profileNames(owner: Owner) {
  const { rows } = await oracle.query<{ nickname: string }>(
    "select nickname from player_profile where user_id=$1", [owner.user.id],
  );
  return rows.map(row => row.nickname);
}

test("첫 별칭 저장 직후 세션 만료와 경기 종료는 각각 거절하고 같은 별칭으로 즉시 재시도한다", async t => {
  const a = await viewer(t, 10);
  const b = await viewer(t, 10);
  const first = await race(t);
  await publish(first, "RACING");
  const sent: CheerEvent[] = [];
  let interrupt: (() => Promise<unknown>) | undefined;
  const client = await cheerClient(t, async command => {
    if (command === "INSERT" && interrupt) {
      const action = interrupt;
      interrupt = undefined;
      await action();
    }
  });
  const receive = createCheerReceiver((login, id) => readCheerState(client, login, id),
    (_, proof) => proof === "valid" ? "current-seat" : undefined, event => sent.push(event));
  const send = (viewer: typeof a, round: Round, token = viewer.token) =>
    receive({ userId: viewer.owner.user.id, token }, {
      raceId: round.raceId, racerId: round.racers[0], phrase: "BOO", proof: "valid",
    });
  const balances = async () => [await state(a.owner, first.raceId), await state(b.owner, first.raceId)];
  const before = await balances();
  interrupt = () => oracle.query("update session set expires_at='2001-01-01' where token=$1", [a.token]);
  assert.equal((await send(a, first)).status, 401);
  assert.equal(interrupt, undefined);
  assert.equal(sent.length, 0);
  assert.deepEqual(await balances(), before);
  interrupt = () => publish(first, "FINISHED");
  assert.equal((await send(b, first)).status, 409);
  assert.equal(interrupt, undefined);
  assert.equal(sent.length, 0);
  assert.deepEqual(await balances(), before);

  const [nameA, nameB] = await Promise.all([profileNames(a.owner), profileNames(b.owner)]);
  for (const names of [nameA, nameB]) {
    assert.equal(names.length, 1);
    assert.match(names[0], /^[가-힣]{4,6}#[0-9]{3}$/);
  }
  assert.notEqual(nameA[0], nameB[0]);
  assert.equal(await readAudienceName(oracle, { userId: a.owner.user.id, token: a.token }), null);
  assert.equal(await readAudienceName(oracle, { userId: b.owner.user.id, token: b.token }), nameB[0]);
  const fresh = randomUUID();
  await oracle.query(`insert into session(id, user_id, token, expires_at, updated_at)
    values ($1, $2, $3, (now() at time zone 'UTC') + interval '1 hour', now())`, [randomUUID(), a.owner.user.id, fresh]);
  const next = await race(t);
  await publish(next, "RACING");
  assert.equal((await send(a, next, fresh)).status, 200);
  assert.equal((await send(b, next)).status, 200);
  assert.deepEqual(sent.map(e => [e.sequence, e.nickname]), [[1, nameA[0]], [2, nameB[0]]]);
  assert.deepEqual(await profileNames(a.owner), nameA);
  assert.deepEqual(await profileNames(b.owner), nameB);
  assert.deepEqual(await balances(), before);
  await publish(next, "FINISHED");
});

test("두 계정의 창별 응원 권한을 조회 중에도 검증하고 베팅과 원장을 보존한다", async t => {
  const a = await viewer(t, 10);
  const b = await viewer(t, 10);
  const round = await race(t);
  await place(a.owner, round.request());
  await oracle.query("insert into player_profile(user_id, nickname) values ($1, '코드오랑우탄')", [a.owner.user.id]);
  const sent: CheerEvent[] = [];
  const channel = createRaceFeed(() => readCurrentRace(oracle), undefined, async tokens => {
    const { rows } = await oracle.query(`
      select token, user_id as "userId", 'default' as avatar, null as title, 60000 as "remainingMs"
      from session where token=any($1::text[]) and expires_at > now() at time zone 'UTC'
    `, [tokens]);
    return rows;
  }, login => readAudienceName(oracle, login));

  async function enter(viewer: typeof a, token = viewer.token) {
    const session = async () => ({ ...viewer.owner, session: { token, expiresAt: new Date(Date.now() + 60000) } });
    const { scope } = await (await betsRequest(new Request(arenaOrigin + "/api/bets"), { ...viewer.api, session })).json();
    const req = viewer.request();
    const observer = arenaObserver(req, { ...viewer.api, session });
    assert.ok(observer);
    const stream = await channel.events(req, observer, audienceLogin(req, session));
    const reader = stream.body!.getReader();
    t.after(() => reader.cancel());
    let initial = "";
    const timeout = delay(3000, null, { ref: false });
    do {
      const chunk = await Promise.race([reader.read(), timeout]);
      assert.ok(chunk && !chunk.done, "missing audience confirmation");
      initial += new TextDecoder().decode(chunk.value);
    } while (!initial.includes("event: audience-self"));
    assert.doesNotMatch(initial, /nickname|관객#|코드오랑우탄|빨간사과|event: cheer/);
    const { key, proof } = JSON.parse(initial.split("event: audience-self\ndata: ")[1].split("\n")[0]);
    const events: CheerEvent[] = [];
    const racing = Promise.withResolvers<void>();
    async function listen() {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) return;
        const text = new TextDecoder().decode(chunk.value);
        if (text.includes('"status":"RACING"')) racing.resolve();
        for (const data of text.split("event: cheer\ndata: ").slice(1)) {
          events.push(JSON.parse(data.split("\n")[0]));
        }
      }
    }
    const done = listen();
    t.after(() => done);
    return { key, proof, scope, session, events, racing: racing.promise, close: () => reader.cancel(),
      ready: () => channel.audienceKey({ userId: viewer.owner.user.id, token }, proof) === key };
  }

  const token = randomUUID();
  await oracle.query(`insert into session(id, user_id, token, expires_at, updated_at)
    values ($1, $2, $3, (now() at time zone 'UTC') + interval '1 hour', now())`, [randomUUID(), b.owner.user.id, token]);
  const first = await enter(a);
  const second = await enter(a);
  const third = await enter(a);
  const revoked = await enter(b);
  const valid = await enter(b, token);
  const tabs = [first, second, third, revoked, valid];
  for (let i = 0; i < 100 && !tabs.every(tab => tab.ready()); i++) await delay(20);
  assert.ok(tabs.every(tab => tab.ready()));
  assert.equal(new Set(tabs.map(tab => tab.proof)).size, 5);
  assert.ok(first.key === second.key && second.key === third.key);
  assert.ok(revoked.key === valid.key && valid.key !== first.key);

  // Pause after PostgreSQL returned the first snapshot, before the final session check.
  let barrier: (() => Promise<void>) | undefined;
  const client = await cheerClient(t, async () => {
    const wait = barrier;
    barrier = undefined;
    await wait?.();
  });
  let offset = 0;
  const cheer = createCheerReceiver(async (login, racerId) => {
    const state = await readCheerState(client, login, racerId);
    return { ...state, serverTime: new Date(state.serverTime.getTime() + offset), sampledAt: state.sampledAt + offset };
  }, channel.audienceKey, event => {
    sent.push(event);
    channel.broadcastCheer(event);
  }, () => performance.now() + offset);
  const input = { raceId: round.raceId, racerId: round.racers[1], phrase: "WIN" };
  async function send(tab: typeof first, changes = {}, headers = {}, anonymous = false) {
    const response = await cheersRequest(new Request(arenaOrigin + "/api/races/cheers", {
      method: "POST", body: JSON.stringify({ ...input, proof: tab.proof, ...changes }),
      headers: { origin: arenaOrigin, "content-type": "application/json", "x-wallet-scope": tab.scope, ...headers },
    }), { session: anonymous ? async () => null : tab.session, cheer });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const data = await response.json();
    if (response.status === 200) {
      assert.deepEqual(data, { accepted: true, retryAtMs: Date.parse(sent.at(-1)!.serverTime) + 3000 });
    }
    assert.doesNotMatch(JSON.stringify(data), /userId|token|scope|points|ledger|proof|nickname/);
    return response.status;
  }
  const balances = async () => [await state(a.owner, round.raceId), await state(b.owner, round.raceId)];
  const before = await balances();
  assert.equal(await send(first), 409);
  await publish(round, "LOCKED");
  assert.equal(await send(first), 409);
  await publish(round, "RACING");
  await Promise.race([
    Promise.all(tabs.map(tab => tab.racing)),
    delay(2000, null, { ref: false }).then(() => assert.fail("missing racing frame")),
  ]);
  assert.equal(await send(first, {}, {}, true), 401);
  assert.equal(await send(first, {}, { origin: "https://other.invalid" }), 403);
  assert.equal(await send(first, {}, { "x-wallet-scope": "wrong" }), 403);
  assert.equal(await send(first, { phrase: "hello" }), 400);
  assert.equal(await send(first, { racerId: "unknown" }), 409);
  assert.equal(await send(first, { proof: undefined }), 400);
  assert.equal(await send(first, { senderKey: second.key }), 400);
  assert.equal(await send(first, { nickname: "위조닉네임" }), 400);
  assert.equal(await send(first, { proof: second.key }), 403);
  assert.equal(await send(first, { proof: revoked.proof }), 403);
  assert.equal(await send(valid, { proof: revoked.proof }), 403);
  assert.equal(sent.length, 0);
  assert.deepEqual(await balances(), before);

  async function interrupt(tab: typeof first, action: () => Promise<unknown>, status: number) {
    const paused = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    barrier = () => { paused.resolve(); return resume.promise; };
    const pending = send(tab);
    await Promise.race([paused.promise, pending.then(() => assert.fail("missing authority read"))]);
    await action();
    resume.resolve();
    assert.equal(await pending, status);
    assert.deepEqual(valid.events, sent);
    assert.deepEqual(await balances(), before);
  }
  await interrupt(first, first.close, 403);
  assert.equal(sent.length, 0);
  assert.equal(await send(first), 403);
  const results = await Promise.all([send(second), send(third)]);
  assert.deepEqual([...results].sort(), [200, 429]);
  assert.deepEqual(sent.map(e => e.senderKey), [results[0] === 200 ? second.key : third.key]);
  await interrupt(revoked, () => oracle.query("delete from session where token=$1", [b.token]), 401);
  assert.equal(sent.length, 1);
  assert.equal(await send(valid), 200);
  assert.equal(sent.at(-1)?.senderKey, valid.key);
  assert.equal(await send(valid), 429);
  assert.deepEqual(valid.events, sent);
  assert.deepEqual(second.events, sent);
  const [alias] = await profileNames(b.owner);
  assert.match(alias, /^[가-힣]{4,6}#[0-9]{3}$/);
  assert.deepEqual(second.events.map(e => e.nickname), ["코드오랑우탄", alias]);
  const hover = (key: string) => channel.audienceName(new Request(arenaOrigin + "/api/races/audience?key=" + key));
  assert.deepEqual(await (await hover(second.key)).json(), { nickname: "코드오랑우탄" });
  assert.deepEqual(await (await hover(valid.key)).json(), { nickname: alias });
  assert.deepEqual(await (await hover(revoked.key)).json(), { nickname: alias });
  for (let i = 0; i < 250 && revoked.ready(); i++) await delay(20);
  assert.ok(!revoked.ready() && valid.ready());
  await oracle.query("update player_profile set nickname='빨간사과', changed_at=now() where user_id=$1", [a.owner.user.id]);
  await valid.close();
  const reconnected = await enter(b, token);
  for (let i = 0; i < 100 && !reconnected.ready(); i++) await delay(20);
  assert.ok(reconnected.ready());
  assert.notEqual(reconnected.key, valid.key);
  assert.equal((await hover(valid.key)).status, 204);
  assert.deepEqual(await (await hover(second.key)).json(), { nickname: "빨간사과" });
  assert.deepEqual(await (await hover(reconnected.key)).json(), { nickname: alias });
  offset = 3000;
  assert.equal(await send(second, { phrase: "BOO" }), 200);
  assert.equal(await send(reconnected), 200);
  assert.deepEqual(second.events.map(e => [e.sequence, e.senderKey, e.nickname]), [
    [1, results[0] === 200 ? second.key : third.key, "코드오랑우탄"], [2, valid.key, alias],
    [3, second.key, "빨간사과"], [4, reconnected.key, alias],
  ]);
  assert.deepEqual(reconnected.events, second.events.slice(2));
  for (const event of second.events) {
    assert.deepEqual(Object.keys(event).sort(), ["nickname", "phrase", "raceId", "racerId", "senderKey", "sequence", "serverTime"]);
    const raw = JSON.stringify(event);
    assert.doesNotMatch(raw, /Bet test|@example.invalid|points|ledger/);
    for (const secret of [a.owner.user.id, b.owner.user.id, a.token, b.token, token, second.proof, reconnected.proof]) {
      assert.ok(!raw.includes(secret));
    }
  }
  await publish(round, "FINISHED");
  assert.equal(await send(second), 409);
  assert.equal(sent.length, 4);
  assert.deepEqual(await balances(), before);
});

test("arena EventSource without Origin grants once on entry and once for a new round after a loss", async t => {
  const { owner, watch } = await viewer(t);
  const first = await race(t, 8);
  const live = await watch();
  await live.betting(first.raceId);
  const retry = await watch();
  await retry.betting(first.raceId);
  await retry.reader.cancel();
  assert.equal((await state(owner, first.raceId)).points, 1);
  await place(owner, first.request(1, 4));
  await publish(first, "FINISHED");
  assert.equal(await settlePending(db), 0);
  assert.equal((await state(owner, first.raceId)).points, 0);
  assert.equal((await frame(live.reader)).status, "RESULT");
  const next = await race(t);
  await live.betting(next.raceId);
  assert.equal(live.events.length, 2);
  const row = await state(owner, next.raceId);
  assert.equal(row.points, 1);
  assert.deepEqual(row.ledger.map((e: { type: string; amount: number; reference_id: string }) =>
    [e.type, e.amount, e.reference_id]), [
    ["RELIEF", 1, first.raceId], ["BET", -1, row.receipts[0].request_id], ["RELIEF", 1, next.raceId],
  ]);
});

test("zero balance with an unsettled bet remains ineligible across rounds", async t => {
  const { owner, watch } = await viewer(t, 1);
  const round = await race(t);
  await place(owner, round.request(1));
  const live = await watch();
  await live.betting(round.raceId);
  await round.close();
  assert.equal((await frame(live.reader)).status, "CANCELLED");
  const next = await race(t);
  await live.betting(next.raceId);
  const row = await state(owner, next.raceId);
  assert.equal(row.points, 0);
  assert.equal(row.ledger.length, 1);
  assert.equal(row.bets[0].status, "PENDING");
});

test("HEAD, current, anonymous and home cannot grant relief, only arena credits the same viewer once", async t => {
  const { owner, request, api, watch } = await viewer(t);
  const round = await race(t);
  const head = request({}, "HEAD");
  const get = request();
  assert.equal(arenaObserver(head, api), undefined);
  const observe = arenaObserver(get, api);
  assert.ok(observe);
  assert.equal((await feed.events(head, observe)).body, null);
  assert.equal((await feed.current(get)).status, 200);
  for (const invalid of [
    { "sec-fetch-site": "cross-site" },
    { referer: "https://other.invalid/arena" }, { origin: "https://other.invalid" }, { accept: "*/*" },
  ]) assert.equal(arenaObserver(request(invalid), api), undefined);
  const anonymous = arenaObserver(get, { ...api, session: async () => null });
  assert.ok(anonymous);
  await anonymous({ raceId: round.raceId, reason: "ENTER" }, () => true);
  get.headers.delete("cookie");
  assert.equal(arenaObserver(get, api), undefined);
  assert.equal((await state(owner, round.raceId)).ledger, null);

  const home = request({ referer: arenaOrigin + "/" });
  const homeObserver = arenaObserver(home, api);
  assert.equal(homeObserver, undefined);
  const reader = (await feed.events(home, homeObserver)).body!.getReader();
  t.after(() => reader.cancel());
  const entry = await frame(reader);
  assert.equal(entry.status, "BETTING");
  assert.equal(entry.raceId, round.raceId);
  await round.close();
  assert.equal((await frame(reader)).status, "CANCELLED");
  const next = await race(t);
  const opened = await frame(reader);
  assert.equal(opened.status, "BETTING");
  assert.equal(opened.raceId, next.raceId);
  const before = await state(owner, next.raceId);
  assert.equal(before.points, 0);
  assert.equal(before.bets, null);
  assert.equal(before.ledger, null);
  await reader.cancel();

  await (await watch()).betting(next.raceId);
  await (await watch()).betting(next.raceId);
  const after = await state(owner, next.raceId);
  assert.equal(after.points, 1);
  assert.equal(after.ledger.length, 1);
  assert.equal(after.ledger[0].type, "RELIEF");
  assert.equal(after.ledger[0].amount, 1);
  assert.equal(after.ledger[0].reference_id, next.raceId);
});

for (const action of ["abort", "cancel", "expire", "revoke", "close"]) {
  test(`eligibility is checked after lock waits: ${action}`, async t => {
    const { owner, watch, token } = await viewer(t);
    const round = await race(t);
    await oracle.query("begin");
    try {
      await oracle.query("select id from races where id=$1 for update", [round.raceId]);
      const live = await watch();
      const deadline = Date.now() + 3000;
      while (true) {
        const { rows } = await oracle.query(`
          select pid from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))
        `);
        if (rows.length) break;
        assert.ok(Date.now() < deadline, "observer must wait for the race lock");
        await delay(10);
      }
      if (action === "abort") live.abort();
      if (action === "cancel") await live.reader.cancel();
      if (action === "expire") await oracle.query("update session set expires_at='2001-01-01' where token=$1", [token]);
      if (action === "revoke") await oracle.query("delete from session where token=$1", [token]);
      if (action === "close") await round.close();
      await oracle.query("commit");
      await live.events[0].pending;
      assert.equal((await state(owner, round.raceId)).ledger, null);
    } catch (error) {
      await oracle.query("rollback");
      throw error;
    }
  });
}

test("attendance and arena entry serialize credits under the account lock", async t => {
  const { owner, request, api } = await viewer(t);
  const round = await race(t);
  const observe = arenaObserver(request(), api);
  assert.ok(observe);
  await Promise.all([
    observe({ raceId: round.raceId, reason: "ENTER" }, () => true),
    db.transaction(tx => claimDaily(tx, owner, "2026-12-12", async () => new Date("2026-12-12T00:00Z"))),
  ]);
  const row = await state(owner, round.raceId);
  assert.ok(row.points === 10 || row.points === 11);
  assert.deepEqual(row.ledger.map((e: { amount: number }) => e.amount), row.points === 10 ? [10] : [1, 10]);
});

test("two opening days across the cursor retain their own #1 and a post-midnight win pays once", async t => {
  const owner = await account(80), peer = await account(89);
  const expected = [];
  for (let i = 0; i < 11; i++) {
    const openedAt = i === 0 ? "2024-12-31T14:59:30Z" : "2024-12-31T15:" + String(i * 2).padStart(2, "0") + ":00Z";
    const round = await race(t, 2, false, openedAt);
    const amount = i === 0 ? 10 : 1;
    expected.unshift([round.raceId, i === 0 ? "2024-12-31" : "2025-01-01", i || 1, amount]);
    // Historical pending bets already debited before the settlement worker starts.
    for (const [userId, lane, stake] of [[owner.user.id, 0, amount], [peer.user.id, 1, 1]] as const) {
      await oracle.query(`with stake as (
        insert into bets(user_id,race_id,entry_id,amount)
        select $1,race_id,id,$3 from race_entries where race_id=$2 and lane_index=$4 returning race_id
      ) insert into bet_receipts(user_id,request_id,race_id,racer_id,amount,all_in,accepted_at)
        select $1,gen_random_uuid(),race_id,$5,$3,false,$6 from stake`,
      [userId, round.raceId, stake, lane, round.racers[lane], openedAt]);
      await oracle.query(`insert into point_ledger(user_id,type,amount,balance_after,reference_id,description,created_at)
        select user_id,'BET',-amount,$3,request_id::text,'경기 베팅',accepted_at from bet_receipts
        where user_id=$1 and race_id=$2`, [userId, round.raceId, lane ? 99 - i : 90 - i]);
    }
    if (i === 0) await publish(round, "FINISHED", "2024-12-31T15:00:30Z");
    else await round.close();
  }
  await oracle.query('update "user" set reserved_payout=case when id=$1 then 60 else 33 end where id in ($1,$2)',
    [owner.user.id, peer.user.id]);
  assert.equal(await settlePending(db), 0);
  assert.equal(await settlePending(db), 0);
  for (const player of [owner, peer]) {
    const first = await readBets(db, player);
    assert.ok(first.nextCursor);
    const second = await readBets(db, player, first.nextCursor);
    assert.deepEqual([first.history.length, second.history.length, second.nextCursor], [10, 1, null]);
    const rows = [...first.history, ...second.history];
    assert.deepEqual(rows.map(b => [b.raceId, b.roundDate, b.dailyRoundNumber, b.amount]),
      player === owner ? expected : expected.map(([id, date, n]) => [id, date, n, 1]));
    assert.ok(rows.every((b, i) => i === 0 || b.roundNumber < rows[i - 1].roundNumber));
    if (player === owner) {
      const [win] = second.history;
      assert.deepEqual([win.finalRank, win.status, win.payout, win.net, first.points, first.record.betWins],
        [1, "WON", 30, 20, 120, 1]);
      assert.ok(win.settledAt && win.settledAt >= new Date("2024-12-31T15:00:00Z"));
    }
  }
  const { rows } = await oracle.query(`select amount,description from point_ledger
    where user_id=$1 and type='PAYOUT'`, [owner.user.id]);
  assert.deepEqual(rows, [{ amount: 30, description: "경기 베팅 지급" }]);
});
