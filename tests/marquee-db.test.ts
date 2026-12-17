import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { processPendingAchievements, recordAchievementActivity } from "../src/entities/achievements/store.server";
import { createMarqueeStore, readPublicMarquee } from "../src/entities/marquee/store.server";
import { tickMarquee } from "../src/entities/marquee/timeline";
import { createDatabaseConnection } from "../src/shared/db/connection";

const url = URL.parse(process.env.ACHIEVEMENTS_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/achievements_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback achievements_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const first = createDatabaseConnection(url.href);
const second = createDatabaseConnection(url.href);
const epoch = Date.UTC(2030, 0, 1);
let ms = 0;
const clock = () => new Date(epoch + ms);
const a = createMarqueeStore(first.db, clock);
const b = createMarqueeStore(second.db, clock);
const read = () => readPublicMarquee(second.db, clock);
const tick = (other = false, stopping = false) =>
  tickMarquee((other ? second : first).db, { workerId: other ? "b" : "a", stopping }, clock);
async function runTo(target: number) {
  while (ms < target) {
    ms = Math.min(target, ms + 3000);
    await tick();
  }
}

before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000);
  assert.equal((await oracle.query("select id from marquee_state")).rowCount, 1);
  assert.equal((await oracle.query("select 1 from marquee_order limit 1")).rowCount, 0);
});
beforeEach(async () => {
  await oracle.query(`truncate marquee_order;
    update marquee_state set workers='{}', observed_at=null, checkpoint_at=null, remaining_ms=null, revision=0`);
  ms = 0;
  await tick();
});
after(async () => {
  await Promise.all([first.close(), second.close(), oracle.end()]);
});

const message = "달려라 수박";
const request = () => ({ requestId: randomUUID(), expectedPrice: 30, message });
async function account(points: number) {
  const id = randomUUID();
  const session = { token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) };
  const approval = { model: "fixture", policy: "test", callId: randomUUID() };
  const fingerprint = createHash("sha256").update(message).digest("hex");
  await oracle.query('insert into "user"(id,name,email,points) values($1,$1,$2,$3)', [id, id + "@example.invalid", points]);
  await oracle.query("insert into session(id,user_id,token,expires_at,updated_at) values($1,$1,$2,$3,now())",
    [id, session.token, session.expiresAt]);
  await oracle.query(`insert into marquee_review_call (id,user_id,request_id,fingerprint,model,policy,called_at)
    values ($1,$2,$3,$4,'fixture','test',$5)`, [approval.callId, id, randomUUID(), fingerprint, clock()]);
  await oracle.query(`insert into marquee_review (call_id,user_id,fingerprint,model,policy,approved_until)
    values ($1,$2,$3,'fixture','test',$4)`, [approval.callId, id, fingerprint, new Date(epoch + 86_400_000)]);
  return { user: { id }, session, approval };
}
type Owner = Awaited<ReturnType<typeof account>>;
const buy = (owner: Owner, store = a) => store.purchase(owner, request(), owner.approval);

async function facts(owner: Owner) {
  const { rows: [row] } = await oracle.query(`
    select points, array(select status from marquee_order where user_id=$1 order by sequence) as orders,
      array(select amount from point_ledger where user_id=$1 order by id) as amounts,
      array(select source_id from achievement_activity where user_id=$1 and kind='marquee' order by id) as completed
    from "user" where id=$1`, [owner.user.id]);
  return row;
}

test("29/30/90P, approval, replay conflict and simultaneous orders match the ledger", async () => {
  const poor = await account(29);
  await assert.rejects(buy(poor), { code: "INSUFFICIENT_POINTS" });
  assert.deepEqual(await facts(poor), { points: 29, orders: [], amounts: [], completed: [] });
  const exact = await account(30);
  await assert.rejects(a.purchase(exact, { ...request(), message: "변경" }, exact.approval), { code: "APPROVAL_REQUIRED" });
  await assert.rejects(a.purchase(exact, request(), poor.approval), { code: "APPROVAL_REQUIRED" });
  await assert.rejects(a.purchase(exact, { ...request(), expectedPrice: 29 }, exact.approval), { code: "PRICE_CHANGED" });
  const key = request();
  const results = await Promise.all([a.purchase(exact, key, exact.approval), b.purchase(exact, key, exact.approval)]);
  assert.equal(results[0].order.id, results[1].order.id);
  assert.equal((await b.lookup(exact, key.requestId)).order?.id, results[0].order.id);
  assert.deepEqual(results.map(r => r.replay).sort(), [false, true]);
  await assert.rejects(a.lookup(exact, { ...key, message: "다른 문구" }), { code: "KEY_CONFLICT" });
  assert.equal((await b.lookup(poor, key)).order, null);
  assert.deepEqual(await facts(exact), { points: 0, orders: ["ACTIVE"], amounts: [-30], completed: [] });
  const rich = await account(90);
  const orders = await Promise.all([buy(rich), buy(rich, b), buy(rich)]);
  assert.deepEqual(orders.map(r => r.order.queue?.position).sort(), [1, 2, 3]);
  assert.equal(new Set(orders.map(r => r.order.id)).size, 3);
  await assert.rejects(buy(rich), { code: "INSUFFICIENT_POINTS" });
  assert.deepEqual(await facts(rich), {
    points: 0, orders: ["WAITING", "WAITING", "WAITING"], amounts: [-30, -30, -30], completed: [],
  });
  const ledger = await oracle.query(`select o.id from marquee_order o join point_ledger l
    on l.user_id=o.user_id and l.reference_id=o.id::text where l.type='MARQUEE_PURCHASE' and l.amount=-30`);
  assert.equal(ledger.rowCount, 4);
  const snapshot = await read();
  assert.deepEqual(Object.keys(snapshot.active!).sort(), ["endsAtMs", "message", "nickname", "remainingMs", "title"]);
  assert.equal(snapshot.active?.title, null);
  assert.equal(snapshot.waiting, 3);
});

test("a cancelled slot moves fourth to third, 40s to 30s, across accounts and simultaneous tabs", async () => {
  const owner = await account(90);
  const other = await account(60);
  const active = await buy(owner);
  const removed = await buy(other);
  const next = await buy(owner);
  await buy(other);
  const last = await buy(owner);
  assert.deepEqual(last.order.queue, { position: 4, waitMs: 40_000, startsAtMs: epoch + 40_000 });
  await assert.rejects(a.cancel(owner, active.order.id), { code: "NOT_WAITING" });
  await assert.rejects(a.cancel(owner, removed.order.id), { code: "NOT_FOUND" });
  const cancelled = await Promise.all([a.cancel(other, removed.order.id), b.cancel(other, removed.order.id)]);
  assert.deepEqual(cancelled.map(c => c.replay).sort(), [false, true]);
  assert.deepEqual(await facts(other), { points: 30, orders: ["CANCELLED", "WAITING"], amounts: [-30, -30, 30], completed: [] });
  const page = await b.list(owner);
  assert.deepEqual(page.items[0].queue, { position: 3, waitMs: 30_000, startsAtMs: epoch + 30_000 });
  await runTo(9999);
  assert.equal((await read()).active?.remainingMs, 1);
  ms++;
  await Promise.all([
    assert.rejects(a.cancel(owner, next.order.id), { code: "NOT_WAITING" }), tick(true), tick(),
  ]);
  await assert.rejects(a.cancel(owner, active.order.id), { code: "NOT_WAITING" });
  assert.deepEqual(await facts(owner), {
    points: 0, orders: ["COMPLETED", "ACTIVE", "WAITING"], amounts: [-30, -30, -30], completed: [active.order.id],
  });
  await runTo(19_000);
  ms = 21_300;
  await Promise.all([tick(), tick(true)]);
  assert.equal((await read()).active?.remainingMs, 8700);
  const { rows } = await oracle.query("select started_at, completed_at from marquee_order order by sequence");
  assert.equal(+rows[2].started_at, epoch + 10_000);
  assert.equal(+rows[2].completed_at, epoch + 20_000);
  assert.equal(+rows[3].started_at, epoch + 20_000);
});

test("failed purchase and refund roll back both tables, including a reserved balance overflow", async () => {
  const owner = await account(90);
  await buy(owner);
  async function rejectLedger(action: () => Promise<unknown>) {
    const original = await facts(owner);
    const before = await read();
    await oracle.query("alter table point_ledger add constraint fail_marquee check (type not like 'MARQUEE_%') not valid");
    try {
      await assert.rejects(action(), (error: Error) => (error.cause as { constraint?: string })?.constraint === "fail_marquee");
    } finally {
      await oracle.query("alter table point_ledger drop constraint fail_marquee");
    }
    assert.deepEqual(await facts(owner), original);
    assert.deepEqual(await read(), before);
  }
  await rejectLedger(() => buy(owner));
  const { order } = await buy(owner);
  await rejectLedger(() => b.cancel(owner, order.id));
  await oracle.query('update "user" set points=2147483617, reserved_payout=1 where id=$1', [owner.user.id]);
  const original = await facts(owner);
  await assert.rejects(a.cancel(owner, order.id), { code: "BALANCE_LIMIT" });
  assert.deepEqual(await facts(owner), original);
  await oracle.query('update "user" set reserved_payout=0 where id=$1', [owner.user.id]);
  assert.equal((await a.cancel(owner, order.id)).points, 2147483647);
  assert.equal((await b.cancel(owner, order.id)).replay, true);
});

for (const delay of [2999, 3000, 3001]) {
  test(`after 4s the worker gap of ${delay}ms preserves the correct checkpoint`, async () => {
    const owner = await account(90);
    const current = await buy(owner);
    const removed = await buy(owner);
    const next = await buy(owner);
    await runTo(4000);
    // Polling during the grace period may project a live interval but must not
    // change the latest worker save used to recover after a genuine outage.
    ms += 1000;
    assert.equal((await read()).active?.remainingMs, 5000);
    ms = 4000 + delay;
    if (delay <= 3000) {
      await tick(true);
      assert.equal((await read()).active?.remainingMs, 6000 - delay);
      return;
    }
    for (const at of [7001, 8000, 20_000, 80_000]) {
      ms = at;
      const state = await read();
      assert.equal(state.paused, true);
      assert.equal(state.active?.remainingMs, 6000);
      assert.equal(state.active?.endsAtMs, null);
      assert.equal((await b.list(owner)).items[0].queue?.startsAtMs, null);
    }
    await assert.rejects(a.cancel(owner, current.order.id), { code: "NOT_WAITING" });
    await Promise.all([a.cancel(owner, removed.order.id), b.cancel(owner, removed.order.id)]);
    assert.deepEqual(await facts(owner), {
      points: 30, orders: ["ACTIVE", "CANCELLED", "WAITING"], amounts: [-30, -30, -30, 30], completed: [],
    });
    const refund = await oracle.query("select reference_id from point_ledger where user_id=$1 and type='MARQUEE_REFUND'",
      [owner.user.id]);
    assert.deepEqual(refund.rows, [{ reference_id: removed.order.id }]);
    ms = 100_000;
    await Promise.all([tick(true), tick()]);
    const resumed = await read();
    assert.equal(resumed.paused, false);
    assert.equal(resumed.active?.remainingMs, 6000);
    assert.deepEqual((await a.list(owner)).items[0].queue, { position: 1, waitMs: 6000, startsAtMs: epoch + 106_000 });
    await runTo(106_000);
    assert.equal((await b.list(owner)).items[0].id, next.order.id);
    assert.deepEqual((await facts(owner)).orders, ["COMPLETED", "CANCELLED", "ACTIVE"]);
    assert.deepEqual((await facts(owner)).completed, [current.order.id]);
  });
}

test("9회 완료 뒤 기본 전광판 조회와 추가 송출 시계는 잔액·진행도·칭호를 바꾸지 않는다", async () => {
  const owner = await account(300);
  const ids: string[] = [];
  for (let i = 0; i < 9; i++) ids.push((await buy(owner)).order.id);
  await runTo(90_000);
  async function checkIdle() {
    const board = await read();
    assert.equal(board.paused, false);
    assert.equal(board.active, null);
    assert.equal(board.waiting, 0);
    for (let pass = 0; pass < 3; pass++) {
      assert.equal((await processPendingAchievements(first.db)).failed, 0);
    }
    assert.deepEqual(await facts(owner), {
      points: 30, orders: Array(9).fill("COMPLETED"), amounts: Array(9).fill(-30), completed: ids,
    });
    const { rows } = await oracle.query(`
      select (state->'values'->>'broadcaster')::int as progress,
        (select count(*)::int from marquee_review_call where user_id=$1) as reviews,
        exists(select 1 from achievement_completion where user_id=$1 and achievement_id='broadcaster') as awarded,
        exists(select 1 from collection_ownership where user_id=$1 and item_id='title-broadcaster') as owned
      from achievement_progress where user_id=$1`, [owner.user.id]);
    // The only review is the account fixture's approval for the nine purchases.
    assert.deepEqual(rows, [{ progress: 9, reviews: 1, awarded: false, owned: false }]);
  }
  await checkIdle();
  for (const at of [95_000, 100_000, 110_000]) {
    await runTo(at);
    assert.equal((await read()).active, null);
    assert.equal((await b.list(owner)).marquee.active, null);
  }
  await checkIdle();
});

test("two workers, paged history and a restart preserve existing gear and grant once at 9/10/11", async () => {
  const owner = await account(330);
  const id = owner.user.id;
  await oracle.query("insert into collection_ownership(user_id,item_id) values ($1,'title-beast')", [id]);
  await oracle.query("insert into collection_equipment(user_id,avatar,title) values ($1,'avatar-cap','title-beast')", [id]);
  await oracle.query("insert into player_profile(user_id,nickname) values ($1,'달리는수박')", [id]);
  await first.db.transaction(tx => recordAchievementActivity(tx, id, "legacy-cheer",
    { type: "reaction", raceId: randomUUID(), kind: "cheer" }));
  await processPendingAchievements(first.db);
  await first.db.transaction(tx => recordAchievementActivity(tx, id, "legacy-view", { type: "view" }));
  await oracle.query("update achievement_progress set version=3 where user_id=$1", [id]);
  await oracle.query("update achievement_activity set version=3 where user_id=$1", [id]);
  await oracle.query("update achievement_completion set version=3 where user_id=$1", [id]);
  const prior = async () => (await oracle.query(`
    select c.version,c.completed_at,o.acquired_at from achievement_completion c
    join collection_ownership o on o.user_id=c.user_id and o.item_id='title-first-cheer'
    where c.user_id=$1 and c.achievement_id='first-cheer'`, [id])).rows;
  const oldGrant = await prior();
  assert.equal(oldGrant.length, 1);
  const ids = [];
  for (let i = 0; i < 11; i++) ids.push((await buy(owner)).order.id);
  await oracle.query("update player_profile set nickname='새수박' where user_id=$1", [id]);
  const page = await b.list(owner);
  assert.equal(page.display.nickname, "새수박");
  assert.equal(page.marquee.active?.nickname, "달리는수박");
  assert.equal(page.marquee.active?.title, "야수의 심장");
  assert.equal(page.items.length, 10);
  assert.ok(page.nextCursor);
  const last = await a.list(owner, page.nextCursor);
  assert.equal(last.nextCursor, null);
  assert.deepEqual([...page.items, ...last.items].map(row => row.id), [...ids].reverse());
  const ledger = () => oracle.query("select * from point_ledger where user_id=$1 order by id", [id]);
  const original = (await ledger()).rows;
  assert.equal(original.length, 11);
  for (let n = 1; n <= 11; n++) {
    await runTo(n * 10_000 - 1000);
    ms += 1000;
    await Promise.all([tick(), tick(true)]);
    if (n < 9) continue;
    const restarted = createDatabaseConnection(url!.href);
    try {
      for (let pass = 0; pass < 3; pass++) {
        const { failed } = await processPendingAchievements(restarted.db);
        assert.equal(failed, 0);
      }
    } finally {
      await restarted.close();
    }
    const { rows: [row] } = await oracle.query(`
      select (select state->'values'->>'witness' from achievement_progress where user_id=$1)::int as views,
        (select state->'values'->>'broadcaster' from achievement_progress where user_id=$1)::int as progress,
        (select count(*) from achievement_completion where user_id=$1 and achievement_id='broadcaster')::int as awards,
        (select count(*) from achievement_notification where user_id=$1 and achievement_id='broadcaster')::int as alerts,
        array(select item_id from collection_ownership where user_id=$1 order by 1) as owned, avatar, title
      from collection_equipment where user_id=$1`, [id]);
    assert.deepEqual(row, {
      views: 1, progress: Math.min(n, 10), awards: n >= 10 ? 1 : 0, alerts: n >= 10 ? 1 : 0,
      owned: n >= 10 ? ["title-beast", "title-broadcaster", "title-first-cheer"] : ["title-beast", "title-first-cheer"],
      avatar: "avatar-cap", title: "title-beast",
    });
    assert.deepEqual((await facts(owner)).completed, ids.slice(0, n));
    assert.deepEqual((await ledger()).rows, original);
    assert.deepEqual(await prior(), oldGrant);
  }
  assert.equal((await read()).active, null);
});

test("a single refund reaching 1000P earns the balance achievement even after a duplicate cancellation", async () => {
  await buy(await account(30));
  const owner = await account(990);
  const { order } = await buy(owner);
  await oracle.query('update "user" set points=points+10 where id=$1', [owner.user.id]);
  assert.equal((await a.cancel(owner, order.id)).points, 1000);
  assert.equal((await b.cancel(owner, order.id)).replay, true);
  await processPendingAchievements(first.db);
  const rows = await oracle.query(`select
    (select count(*)::int from achievement_activity where user_id=$1 and kind='refund') as activities,
    (select count(*)::int from achievement_completion where user_id=$1 and achievement_id='bank') as awards`,
  [owner.user.id]);
  assert.deepEqual(rows.rows[0], { activities: 1, awards: 1 });
});

async function legacyState(remaining: number, paused = false) {
  await oracle.query(`update marquee_state set duration_ms=30000, remaining_ms=$1,
    workers=case when $2 then '{}'::jsonb else workers end`, [remaining, paused]);
}

async function checkpoint() {
  const { rows: [row] } = await oracle.query(`select duration_ms, remaining_ms, revision, checkpoint_at,
    array(select sequence from marquee_order order by sequence) as queue from marquee_state`);
  return row;
}

for (const remaining of [26_000, 20_000, 6000]) {
  test(`legacy ${remaining}ms converts once across web reads, racing ticks and restart`, async () => {
    const owner = await account(60);
    const firstOrder = await buy(owner);
    const next = await buy(owner);
    await legacyState(remaining);
    const prior = await checkpoint();
    const partial = remaining === 26_000;
    if (partial) assert.equal((await read()).active?.remainingMs, 6000);
    await Promise.all([read(), tick(), tick(true), a.list(owner)]);
    const saved = await checkpoint();
    assert.equal(saved.duration_ms, 10_000);
    assert.equal(saved.remaining_ms, partial ? 6000 : 10_000);
    assert.ok(BigInt(saved.revision) > BigInt(prior.revision));
    assert.deepEqual(saved.queue, prior.queue);
    const restarted = createDatabaseConnection(url!.href);
    try {
      assert.equal((await readPublicMarquee(restarted.db, clock)).active?.remainingMs, saved.remaining_ms);
      assert.deepEqual(await checkpoint(), saved);
    } finally {
      await restarted.close();
    }
    if (partial) await runTo(6000);
    const page = await b.list(owner);
    assert.equal(page.items[0].id, next.order.id);
    assert.equal(page.items[0].remainingMs, 10_000);
    assert.equal(page.items[0].startedAtMs, +clock());
    assert.equal(page.items[1].completedAtMs, +clock());
    assert.deepEqual(await facts(owner), {
      points: 0, orders: ["COMPLETED", "ACTIVE"], amounts: [-30, -30], completed: [firstOrder.order.id],
    });
  });
}

test("the first web read commits the live delta and cutover even when the order stays active", async () => {
  await buy(await account(30));
  await legacyState(26_000);
  const prior = await checkpoint();
  ms = 1500;
  const board = await read();
  assert.equal(board.active?.remainingMs, 4500);
  const saved = await checkpoint();
  assert.equal(saved.remaining_ms, 4500);
  assert.equal(+saved.checkpoint_at, +clock());
  assert.equal(board.revision, Number(prior.revision) + 1);
  ms = 2000;
  await tick();
  assert.equal((await checkpoint()).remaining_ms, 4000);
});

for (const remaining of [26_000, 6000]) {
  test(`paused legacy ${remaining}ms spends no downtime and starts no waiting order`, async () => {
    const owner = await account(60);
    const current = await buy(owner);
    await buy(owner);
    await legacyState(remaining, true);
    ms = 60_000;
    const paused = await read();
    assert.equal(paused.paused, true);
    assert.equal(paused.next.startsAtMs, null);
    assert.equal(paused.waiting, 1);
    assert.equal(paused.active?.remainingMs ?? null, remaining === 6000 ? null : 6000);
    await assert.rejects(b.cancel(owner, current.order.id), { code: "NOT_WAITING" });
    ms += 60_000;
    await tick();
    if (remaining === 26_000) await runTo(ms + 6000);
    const page = await b.list(owner);
    assert.equal(page.items[0].startedAtMs, +clock());
    assert.equal(page.items[0].remainingMs, 10_000);
    assert.deepEqual((await facts(owner)).completed, [current.order.id]);
  });
}

test("a live game jump of 25s spends two full slots and half of the third", async () => {
  const owner = await account(90);
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await buy(owner)).order.id);
  ms = 25_000;
  // Keep the lease current in real time while jumping only the game checkpoint.
  await oracle.query("update marquee_state set workers=jsonb_build_object('a', $1::bigint)", [+clock()]);
  await Promise.all([tick(), read()]);
  const { rows } = await oracle.query("select started_at, completed_at from marquee_order order by sequence");
  assert.deepEqual(rows.map(row => +row.started_at - epoch), [0, 10_000, 20_000]);
  assert.deepEqual(rows.map(row => row.completed_at && +row.completed_at - epoch), [10_000, 20_000, null]);
  assert.equal((await checkpoint()).remaining_ms, 5000);
  assert.deepEqual(await facts(owner), {
    points: 0, orders: ["COMPLETED", "COMPLETED", "ACTIVE"], amounts: [-30, -30, -30], completed: ids.slice(0, 2),
  });
});

test("a failed checkpoint rolls back the tenth completion and retries award exactly once", async () => {
  const owner = await account(360);
  const ids = [];
  for (let i = 0; i < 12; i++) ids.push((await buy(owner)).order.id);
  await a.cancel(owner, ids[11]);
  await runTo(90_000);
  await processPendingAchievements(first.db);
  await legacyState(6000);
  const history = async () => (await oracle.query(`select
    (select to_jsonb(s) from marquee_state s) as state,
    (select jsonb_agg(o order by sequence) from marquee_order o) as orders,
    (select jsonb_agg(l order by id) from point_ledger l where user_id=$1) as ledger,
    (select jsonb_agg(a order by id) from achievement_activity a where user_id=$1) as activities,
    (select points from "user" where id=$1) as points,
    (select count(*)::int from achievement_completion where user_id=$1 and achievement_id='broadcaster') as awards,
    (select count(*)::int from collection_ownership where user_id=$1 and item_id='title-broadcaster') as titles`,
  [owner.user.id])).rows[0];
  const before = await history();
  assert.deepEqual([before.awards, before.titles], [0, 0]);
  await oracle.query(`create function fail_marquee_save() returns trigger language plpgsql as $$
    begin
      if exists(select from achievement_activity a join marquee_order o on o.id::text=a.source_id
          where a.kind='marquee' and o.status='COMPLETED' offset 9)
      then raise exception 'failed after completion'; end if;
      return new;
    end $$;
    create trigger fail_save before update on marquee_state for each row execute function fail_marquee_save()`);
  try {
    await assert.rejects(read(), (error: Error) => (error.cause as Error)?.message === "failed after completion");
    assert.deepEqual(await history(), before);
  } finally {
    await oracle.query("drop trigger fail_save on marquee_state; drop function fail_marquee_save()");
  }
  for (let pass = 0; pass < 2; pass++) {
    await Promise.all([read(), tick()]);
    assert.equal((await processPendingAchievements(first.db)).failed, 0);
    const after = await history();
    assert.deepEqual([after.awards, after.titles, after.points], [1, 1, 30]);
    assert.deepEqual(after.ledger, before.ledger);
    assert.deepEqual(after.orders.slice(0, 9), before.orders.slice(0, 9));
    assert.deepEqual(after.orders[11], before.orders[11]);
    assert.deepEqual((await facts(owner)).completed, ids.slice(0, 10));
    assert.equal(after.state.duration_ms, 10_000);
    assert.equal(after.state.remaining_ms, 10_000);
  }
});
