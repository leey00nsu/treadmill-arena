import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";

const url = URL.parse(process.env.DAILY_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/daily_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback daily_test_<hex> database.");
}

async function connect() {
  const client = new Client({ connectionString: url!.href, statement_timeout: 10000 });
  await client.connect();
  await client.query("set time zone 'America/Los_Angeles'");
  return client;
}

// Terminal rows let separate writers exercise the allocator independently of
// the single active race constraint. Omit both columns as a legacy runner does.
async function schedule(client: Client, at: string, id = randomUUID()) {
  const { rows: [row] } = await client.query(`
    insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
    values ($1,'CANCELLED','STANDARD','{}',1,$2::timestamptz,$2::timestamptz + interval '60 seconds',
      $2::timestamptz + interval '62 seconds','PREPARATION_TIMEOUT')
    returning round_date::text as date, daily_round_number as n`, [id, at]);
  return row;
}

test("KST midnight, cancelled rounds, duplicate IDs, rollback, overlapping inserts and reconnect", async t => {
  const a = await connect();
  t.after(() => a.end());
  const { rows: [target] } = await a.query(`select current_database() as name,
    current_setting('server_version_num')::int as version, (select count(*)::int from races) as n`);
  assert.equal(target.name, url!.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000);
  assert.equal(target.n, 0);

  const id = randomUUID();
  const midnight = "2026-12-20T15:00:00Z", date = "2026-12-21";
  assert.deepEqual(await schedule(a, "2026-12-20T14:59:59.999Z", id), { date: "2026-12-20", n: 1 });
  assert.deepEqual(await schedule(a, midnight), { date, n: 1 });
  await assert.rejects(schedule(a, midnight, id), { code: "23505" });
  assert.deepEqual((await a.query("select round_date::text, daily_round_number from races where id=$1", [id])).rows,
    [{ round_date: "2026-12-20", daily_round_number: 1 }]);
  assert.deepEqual(await schedule(a, midnight), { date, n: 2 });
  await a.query("begin");
  assert.deepEqual(await schedule(a, midnight), { date, n: 3 });
  await a.query("rollback");

  const b = await connect();
  t.after(() => b.end());
  const { rows: [{ pid }] } = await b.query("select pg_backend_pid() as pid");
  await a.query("begin");
  assert.deepEqual(await schedule(a, midnight), { date, n: 3 });
  const pending = schedule(b, midnight);
  try {
    const deadline = Date.now() + 5000;
    while (!(await a.query("select pg_backend_pid() = any(pg_blocking_pids($1)) as blocked", [pid])).rows[0].blocked) {
      assert.ok(Date.now() < deadline, "second connection must wait for the first writer");
      await delay(10);
    }
  } finally {
    await a.query("commit");
    assert.deepEqual(await pending, { date, n: 4 });
  }
  const fresh = await connect();
  t.after(() => fresh.end());
  assert.deepEqual(await schedule(fresh, "2026-12-21T03:00:00Z"), { date, n: 5 });
  assert.deepEqual(await schedule(fresh, "2026-12-24T06:00:00Z"), { date: "2026-12-24", n: 1 });
});
