import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { Client } from "pg";
import { claimDaily, grantRelief, type ReliefEligibility } from "../src/entities/wallet/rewards";
import { changePoints, lockWallet, readWallet, type PointChange, type WalletTransaction } from "../src/entities/wallet/store";
import { createDatabaseConnection } from "../src/shared/db/connection";

function isolatedDatabase() {
  const url = URL.parse(process.env.WALLET_TEST_DATABASE_URL ?? "");
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
      url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
      !/^\/wallet_test_[a-f0-9]+$/.test(url.pathname)) {
    throw new Error("WALLET_TEST_DATABASE_URL must target an isolated loopback wallet_test_<hex> database.");
  }
  return url;
}

const url = isolatedDatabase();
const oracle = new Client({ connectionString: url.href });
const first = createDatabaseConnection(url.href);
const second = createDatabaseConnection(url.href);

before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000, "PostgreSQL 17 required");
});

after(async () => {
  await Promise.all([first.close(), second.close(), oracle.end()]);
});

async function account() {
  const id = randomUUID();
  await oracle.query('insert into "user" (id, name, email) values ($1, $2, $3)',
    [id, "Wallet test", id + "@example.invalid"]);
  return id;
}

function credit(userId: string): PointChange {
  return { userId, type: "TEST", referenceId: "initial", description: "Initial", direction: "credit", amount: 10 };
}

function apply(change: PointChange) {
  return first.db.transaction((tx) => changePoints(tx, change));
}

async function assertLedger(userId: string, amounts: number[]) {
  const { rows } = await oracle.query(`
    select amount, balance_after, sum(amount) over (order by id)::int as running
    from point_ledger where user_id = $1 order by id
  `, [userId]);
  assert.deepEqual(rows.map((row) => row.amount), amounts);
  for (const row of rows) assert.equal(row.balance_after, row.running);
  const { rows: [user] } = await oracle.query('select points from "user" where id = $1', [userId]);
  assert.equal(user.points, amounts.reduce((sum, amount) => sum + amount, 0));
}

async function waitForLocks(pids: number[], count: number) {
  const deadline = Date.now() + 5000;
  while (true) {
    const { rows } = await oracle.query(`
      select distinct pid from unnest($1::int[]) as t(pid)
      where cardinality(pg_blocking_pids(pid)) > 0
    `, [pids]);
    if (rows.length === count) break;
    assert.ok(Date.now() < deadline, `expected ${count} distinct backends waiting for the lock`);
    await delay(10);
  }
}

test("two independent 7P debits against 10P commit once; retries return historical and current balances", async () => {
  const id = await account();
  const initial = credit(id);
  const result = await apply(initial);
  const debit = { ...initial, direction: "debit" as const, amount: 7, description: "Debit" };
  // Hold the row until both other backends are blocked, even with a cold connection pool.
  const pids: number[] = [];
  await oracle.query("begin");
  await oracle.query('select id from "user" where id = $1 for update', [id]);
  const pending = Promise.allSettled([first, second].map(({ db }, index) =>
    db.transaction(async (tx) => {
      const { rows } = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      pids.push(rows[0].pid);
      return changePoints(tx, { ...debit, referenceId: String(index) });
    }),
  ));
  try {
    await waitForLocks(pids, 2);
  } finally {
    await oracle.query("rollback");
  }
  const attempts = await pending;
  assert.equal(attempts.filter((a) => a.status === "fulfilled" && a.value.points === 3).length, 1);
  assert.equal(attempts.filter((a) => a.status === "rejected" && a.reason.code === "INSUFFICIENT_POINTS").length, 1);
  assert.deepEqual(await apply(initial), { applied: false, points: 3, entry: result.entry });
  assert.equal(result.entry.balanceAfter, 10);
  for (const conflict of [{ amount: 11 }, { direction: "debit" as const }, { description: "Changed" }]) {
    await assert.rejects(apply({ ...initial, ...conflict }), { code: "KEY_CONFLICT" });
  }
  await assertLedger(id, [10, -7]);
});

test("int4 limits and invalid amounts leave no partial transactions", async () => {
  const id = await account();
  const initial = credit(id);
  for (const amount of [0, -1, 1.5, 2_147_483_648]) {
    await assert.rejects(apply({ ...initial, amount }), { code: "INVALID_CHANGE" });
  }
  await assertLedger(id, []);
  await apply({ ...initial, amount: 2_147_483_647 });
  await assert.rejects(apply({ ...initial, referenceId: "overflow", amount: 1 }), { code: "BALANCE_LIMIT" });
  await assertLedger(id, [2_147_483_647]);
});

test("an insert failure after the balance update rolls back both writes", async () => {
  const id = await account();
  await assert.rejects(first.db.transaction(async (tx) => {
    // The test trigger and function also disappear on rollback.
    await tx.execute(sql`select set_config('wallet.test_user', ${id}, true)`);
    await tx.execute(sql`
      create function pg_temp.fail_wallet_insert() returns trigger language plpgsql as $$
      begin
        if new.user_id = current_setting('wallet.test_user')
          and (select points from "user" where id = new.user_id) = 10 then
          raise exception 'forced insert failure';
        end if;
        return new;
      end;
      $$
    `);
    await tx.execute(sql`
      create trigger wallet_insert_failure before insert on point_ledger
      for each row execute function pg_temp.fail_wallet_insert()
    `);
    await changePoints(tx, credit(id));
    assert.fail("expected insert failure");
  }), (error: unknown) => error instanceof Error && error.cause instanceof Error &&
    error.cause.message === "forced insert failure");
  await assertLedger(id, []);
  await apply(credit(id));
  await assertLedger(id, [10]);
});

test("database rejects ledger mutations, account deletion and invalid balances", async () => {
  const id = await account();
  await apply(credit(id));
  async function rejected(statement: string, code: string, params: string[] = [id]) {
    // Always roll back, including if a missing safeguard lets TRUNCATE succeed.
    await oracle.query("begin");
    try {
      await assert.rejects(oracle.query(statement, params), { code });
    } finally {
      await oracle.query("rollback");
    }
  }
  await rejected("update point_ledger set amount = 1 where user_id = $1", "55000");
  await rejected("delete from point_ledger where user_id = $1", "55000");
  // PostgreSQL checks foreign keys before firing the ledger's BEFORE TRUNCATE trigger.
  await rejected("truncate point_ledger", "0A000", []);
  await rejected("truncate point_ledger, admin_action, achievement_transition", "55000", []);
  await rejected('delete from "user" where id = $1', "23503");
  await rejected('update "user" set points = -1 where id = $1', "23514");
  const insert = "insert into point_ledger (user_id, type, reference_id, description, amount, balance_after)";
  await rejected(insert + " values ($1, 'TEST', 'initial', 'Duplicate', 1, 11)", "23505");
  await rejected(insert + " values ($1, 'TEST', 'zero', 'Zero', 0, 10)", "23514");
  await rejected(insert + " values ($1, 'TEST', 'negative', 'Negative', -11, -1)", "23514");
  await assertLedger(id, [10]);
});

test("a session reads only its own newest entries, including empty and exclusive cursor pages", async () => {
  const id = await account();
  const session = { user: { id } };
  function assertEmptyPage(page: Awaited<ReturnType<typeof readWallet>>, points: number) {
    assert.equal(page.points, points);
    assert.equal(page.lastDailyClaimAt, null);
    assert.equal(page.claimedToday, false);
    assert.deepEqual(page.entries, []);
    assert.equal(page.nextCursor, null);
  }
  assertEmptyPage(await readWallet(first.db, session), 0);
  for (let count = 1; count <= 21; count++) {
    await apply({ ...credit(id), referenceId: String(count) });
    if (![10, 11, 21].includes(count)) continue;
    await apply({ ...credit(await account()), referenceId: "0" });
    const { rows } = await oracle.query(
      "select id, balance_after from point_ledger where user_id = $1 order by id desc", [id],
    );
    assert.equal(rows.length, count);
    const ids = rows.map(row => row.id);
    const cursors = new Map<number, string>();
    for (const offset of count === 21 ? [0, 10, 20, 10, 0] : count === 11 ? [0, 10, 0] : [0]) {
      const page = await readWallet(first.db, session, cursors.get(offset));
      assert.equal(page.points, rows[0].balance_after);
      assert.deepEqual(page.entries.map(entry => entry.id), ids.slice(offset, offset + 10));
      assert.ok(page.entries.every(entry => !("userId" in entry)));
      assert.equal(page.nextCursor, count > offset + 10 ? ids[offset + 9] : null);
      if (page.nextCursor) cursors.set(offset + 10, page.nextCursor);
    }
    assertEmptyPage(await readWallet(first.db, session, ids.at(-1)), count * 10);
  }
  await assertLedger(id, Array(21).fill(10));
});

// Keep a real row lock until every contender has reached PostgreSQL, then
// run the leading operation (or change external conditions) before commit.
async function queued<T>(
  userId: string,
  count: number,
  contender: (tx: WalletTransaction) => Promise<T>,
  whileBlocked?: (tx: WalletTransaction) => Promise<void>,
) {
  const pids: number[] = [];
  let pending: Promise<PromiseSettledResult<T>[]> = Promise.resolve([]);
  try {
    await first.db.transaction(async (tx) => {
      await lockWallet(tx, userId);
      pending = Promise.allSettled(Array.from({ length: count }, () =>
        second.db.transaction(async (other) => {
          const { rows } = await other.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
          pids.push(rows[0].pid);
          return contender(other);
        }),
      ));
      await waitForLocks(pids, count);
      await whileBlocked?.(tx);
    });
  } finally {
    await pending;
  }
  return (await pending).map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
}

const beforeMidnight = new Date("2026-12-12T14:59:59Z");
const midnight = new Date("2026-12-12T15:00:00Z");

function rewards(id: string) {
  const session = { user: { id } };
  const raceId = randomUUID();
  const eligibility: ReliefEligibility = {
    race: { id: raceId, status: "BETTING", bettingEndsAt: midnight },
    observer: { userId: id, raceId, active: true, authenticated: true },
    hasUnsettledBet: false,
  };
  const state: { now: Date; eligibility: ReliefEligibility | null } = { now: beforeMidnight, eligibility };
  const clock = async () => state.now;
  const daily = (tx: WalletTransaction, date = "2026-12-12") => claimDaily(tx, session, date, clock);
  const relief = (tx: WalletTransaction, reason: "ENTER" | "NEW_ROUND" = "ENTER") =>
    grantRelief(tx, session, { raceId, reason }, async (connection, target) => {
      assert.equal(connection, tx);
      assert.deepEqual(target, { userId: id, raceId });
      return state.eligibility;
    }, clock);
  return { session, raceId, state, eligibility, daily, relief };
}

async function assertLastClaim(id: string, expected: Date | null) {
  const { rows } = await oracle.query('select last_daily_claim_at from "user" where id = $1', [id]);
  assert.deepEqual(rows[0].last_daily_claim_at, expected);
}

test("wallet and daily claim use the live DB clock and agree with PostgreSQL's Seoul calendar", async () => {
  const id = await account();
  const session = { user: { id } };
  const { rows: [start] } = await oracle.query("select clock_timestamp() as time");
  const page = await readWallet(first.db, session);
  const claim = await first.db.transaction((tx) => claimDaily(tx, session, page.date));
  const updated = await readWallet(first.db, session);
  const { rows: [end] } = await oracle.query("select clock_timestamp() as time");
  for (const item of [page, claim, updated]) {
    const time = new Date(item.serverNow);
    assert.ok(start.time <= time && time <= end.time);
    const { rows: [day] } = await oracle.query(`
      select to_char(local_time, 'YYYY-MM-DD') as date,
        (date_trunc('day', local_time) + interval '1 day') at time zone 'Asia/Seoul' as midnight
      from (select $1::timestamptz at time zone 'Asia/Seoul' as local_time) t
    `, [item.serverNow]);
    assert.equal(item.date, day.date);
    assert.equal(item.nextMidnight, day.midnight.toISOString());
  }
  if (claim.date !== page.date) {
    assert.equal(claim.status, "expired");
    await assertLedger(id, []);
    return;
  }
  assert.equal(claim.status, "claimed");
  assert.equal(updated.claimedToday, updated.date === claim.date);
  assert.equal(updated.entries[0].createdAt, claim.serverNow);
  await assertLastClaim(id, new Date(claim.serverNow));
  await assertLedger(id, [10]);
});

test("ten concurrent claims pay once, a stale page cannot consume tomorrow, and midnight permits another 10P", async () => {
  const id = await account();
  const { daily, state } = rewards(id);
  const results = await queued(id, 10, daily);
  assert.equal(results.filter((result) => result.status === "claimed").length, 1);
  assert.equal(results.filter((result) => result.status === "already_claimed").length, 9);
  assert.ok(results.every((result) => result.points === 10 && result.claimedToday));
  await assertLedger(id, [10]);
  await assertLastClaim(id, beforeMidnight);

  const [stale] = await queued(id, 1, daily, async () => { state.now = midnight; });
  assert.equal(stale.status, "expired");
  assert.equal(stale.claimedToday, false);
  assert.equal(stale.date, "2026-12-13");
  await assertLedger(id, [10]);
  await assertLastClaim(id, beforeMidnight);
  const next = await first.db.transaction((tx) => daily(tx, "2026-12-13"));
  assert.equal(next.status, "claimed");
  assert.equal(next.points, 20);
  assert.equal((await first.db.transaction(daily)).status, "expired");
  await assertLedger(id, [10, 10]);
  await assertLastClaim(id, midnight);
  const { rows } = await oracle.query(
    "select type, reference_id, created_at from point_ledger where user_id = $1 order by id", [id],
  );
  assert.deepEqual(rows, [
    { type: "DAILY", reference_id: "2026-12-12", created_at: beforeMidnight },
    { type: "DAILY", reference_id: "2026-12-13", created_at: midnight },
  ]);
});

test("a failure recording the attendance timestamp rolls back the credit and ledger", async () => {
  const id = await account();
  const { daily } = rewards(id);
  await assert.rejects(first.db.transaction(async (tx) => {
    await tx.execute(sql`
      create function pg_temp.fail_attendance() returns trigger language plpgsql as $$
      begin
        raise exception 'forced attendance failure';
      end;
      $$
    `);
    await tx.execute(sql`
      create trigger attendance_failure before update of last_daily_claim_at on "user"
      for each row execute function pg_temp.fail_attendance()
    `);
    await daily(tx);
  }), (error: unknown) => error instanceof Error && error.cause instanceof Error &&
    error.cause.message === "forced attendance failure");
  await assertLastClaim(id, null);
  await assertLedger(id, []);
  assert.equal((await first.db.transaction(daily)).status, "claimed");
  await assertLedger(id, [10]);
});

test("ten entries to a race pay 1P once, even after spending it and retrying through another event", async () => {
  const id = await account();
  const { relief, raceId } = rewards(id);
  const results = await queued(id, 10, relief);
  assert.equal(results.filter(Boolean).length, 1);
  await assertLedger(id, [1]);
  await apply({ ...credit(id), amount: 1, direction: "debit" });
  assert.equal(await first.db.transaction((tx) => relief(tx, "NEW_ROUND")), false);
  await assertLedger(id, [1, -1]);

  const next = rewards(id);
  assert.equal(await first.db.transaction((tx) => next.relief(tx, "NEW_ROUND")), true);
  await assertLedger(id, [1, -1, 1]);
  const { rows } = await oracle.query(
    "select reference_id from point_ledger where user_id = $1 and type = 'RELIEF' order by id", [id],
  );
  assert.deepEqual(rows.map((row) => row.reference_id), [raceId, next.raceId]);
  await assertLastClaim(id, null);
});

test("relief requires an active authenticated observer of this race, open betting and confirmed zero unsettled bets", async () => {
  const id = await account();
  const { session, raceId, state, eligibility, relief } = rewards(id);
  const { race, observer } = eligibility;
  assert.ok(race && observer);
  const rejected: (Partial<ReliefEligibility> | null)[] = [
    null, { hasUnsettledBet: true }, { hasUnsettledBet: null }, { race: null },
    { race: { ...race, id: randomUUID() } }, { race: { ...race, status: "LOCKED" } },
    { race: { ...race, bettingEndsAt: new Date(NaN) } },
    { observer: null }, { observer: { ...observer, active: false } },
    { observer: { ...observer, authenticated: false } },
    { observer: { ...observer, userId: randomUUID() } }, { observer: { ...observer, raceId: randomUUID() } },
  ];
  for (const invalid of rejected) {
    state.eligibility = invalid && { ...eligibility, ...invalid };
    assert.equal(await first.db.transaction(relief), false, JSON.stringify(invalid));
  }
  await assert.rejects(first.db.transaction((tx) =>
    grantRelief(tx, session, { raceId, reason: "ENTER" }, async () => {
      await changePoints(tx, credit(id));
      throw new Error("eligibility unavailable");
    })), /eligibility unavailable/);
  await assertLedger(id, []);
});

test("disconnect or expiry during wallet lock contention or eligibility lookup prevents relief", async () => {
  const id = await account();
  const { state, eligibility, session, raceId, relief } = rewards(id);
  assert.deepEqual(await queued(id, 1, relief, async () => {
    state.eligibility = { ...eligibility, observer: null };
  }), [false]);
  state.eligibility = eligibility;
  assert.deepEqual(await queued(id, 1, relief, async () => { state.now = midnight; }), [false]);
  state.now = beforeMidnight;
  assert.equal(await first.db.transaction((tx) =>
    grantRelief(tx, session, { raceId, reason: "NEW_ROUND" }, async () => {
      state.now = midnight;
      return eligibility;
    }, async () => state.now)), false);
  state.now = new Date(midnight.getTime() + 1);
  assert.equal(await first.db.transaction(relief), false);
  await assertLedger(id, []);
});

test("daily before relief leaves just 10P, relief before daily records 1P then 11P", async () => {
  const firstId = await account();
  const a = rewards(firstId);
  const [relief] = await queued(firstId, 1, a.relief, async (tx) => {
    assert.equal((await a.daily(tx)).status, "claimed");
  });
  assert.equal(relief, false);
  await assertLedger(firstId, [10]);

  const secondId = await account();
  const b = rewards(secondId);
  const [daily] = await queued(secondId, 1, b.daily, async (tx) => {
    assert.equal(await b.relief(tx, "NEW_ROUND"), true);
  });
  assert.equal(daily.status, "claimed");
  assert.equal(daily.points, 11);
  await assertLedger(secondId, [1, 10]);
});

test("ledger pages retain original rows and identify only the owner's receipts, payouts and refunds", async () => {
  const owner = await account(), peer = await account();
  const racer = randomUUID();
  await oracle.query("insert into racers(id,name,normalized_name,status) values ($1,$1,$1,'GENERATING')", [racer]);
  async function references(userId: string, at: string) {
    const race = randomUUID(), bet = randomUUID(), receipt = randomUUID();
    await oracle.query(`insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
      values ($1,'CANCELLED','STANDARD','{}',0,$2::timestamptz,$2::timestamptz+interval '60 seconds',
      $2::timestamptz+interval '62 seconds','PREPARATION_FAILED')`, [race, at]);
    await oracle.query(`with entry as (
      insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data)
      values ($1,$2,0,'{}','{}') returning id
    ) insert into bets(id,user_id,race_id,entry_id,amount) select $3,$4,$1,id,10 from entry`,
    [race, racer, bet, userId]);
    await oracle.query(`insert into bet_receipts(user_id,request_id,race_id,racer_id,amount,all_in,accepted_at)
      values ($1,$2,$3,$4,10,false,$5)`, [userId, receipt, race, racer, at]);
    return { bet, receipt };
  }
  const firstDay = await references(owner, "2024-12-31T14:59:30Z");
  const secondDay = await references(owner, "2025-01-01T14:59:30Z");
  const other = await references(peer, "2025-01-02T14:59:30Z");
  const expected: Awaited<ReturnType<typeof readWallet>>["entries"] = [];
  async function record(type: string, ref: string, amount: number, date?: string, at = "2025-01-02T15:01:00.000Z") {
    const description = "보존 " + expected.length;
    const { rows: [row] } = await oracle.query(`insert into point_ledger(user_id,type,amount,balance_after,reference_id,description,created_at)
      values ($1,$2,$3,100,$4,$5,$6) returning id`, [owner, type, amount, ref, description, at]);
    expected.unshift({ id: row.id, type, amount, balanceAfter: 100, referenceId: ref, description, createdAt: at,
      ...(date && { roundDate: date, dailyRoundNumber: 1 }) });
  }
  await record("BET", firstDay.receipt, -10, "2024-12-31", "2024-12-31T14:59:40.000Z");
  await record("PAYOUT", firstDay.bet, 30, "2024-12-31", "2024-12-31T15:01:00.000Z");
  await apply(credit(peer));
  await record("BET", secondDay.receipt, -10, "2025-01-01", "2025-01-01T14:59:40.000Z");
  await record("REFUND", secondDay.bet, 10, "2025-01-01", "2025-01-01T15:01:00.000Z");
  await record("BET", other.receipt, -10);
  await record("PAYOUT", other.bet, 10);
  await record("REFUND", other.bet, 10);
  await record("BET", firstDay.bet, -1);
  await record("PAYOUT", secondDay.receipt, 10);
  await record("REFUND", "unresolved", 1);
  await record("DAILY", firstDay.receipt, 10);
  await record("COLLECTION_PURCHASE", secondDay.bet, -5);
  const session = { user: { id: owner } };
  const head = await readWallet(first.db, session);
  assert.equal(head.nextCursor, expected[9].id);
  assert.deepEqual(head.entries, expected.slice(0, 10));
  const tail = await readWallet(second.db, session, head.nextCursor!);
  assert.deepEqual(tail.entries, expected.slice(10));
  assert.equal(tail.nextCursor, null);
});
