import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import { processPendingAchievements, recordAchievementActivity } from "../src/entities/achievements/store.server";
import { adminQuery } from "../src/entities/admin/query";
import { readAdminLogs } from "../src/entities/admin/store.server";
import { settlePending } from "../src/entities/betting/settlement";
import { readBets } from "../src/entities/betting/store";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { getRacerGallery } from "../src/entities/racer/gallery.server";
import { readRankings } from "../src/entities/rankings/store.server";
import type { WalletTransaction } from "../src/entities/wallet/ledger";
import { compactBatch, measureRaces, removeOwnedReplay, runRetentionCycle } from "../src/features/race-lifecycle/data-retention";
import { pruneReplayVolume, replayReferences } from "../src/features/race-lifecycle/replay-retention";
import { processSpectatorActivity } from "../src/features/race-lifecycle/spectator-activity";
import { createRaceStore, getRaceOutcome } from "../src/features/race-lifecycle/store";
import { planBetting } from "../src/shared/announcer/planner";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { raceEntries, racers, races, retentionStatus } from "../src/shared/db/schema";
import { rankingCategories } from "../src/shared/rankings";
import { raceTiming, viewingMsAtTick } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const url = URL.parse(process.env.RETENTION_TEST_DATABASE_URL ?? "");
if (!url || url.hostname !== "127.0.0.1" || !url.port || !/^postgres(ql)?:$/.test(url.protocol) ||
  url.search || url.hash || !/^\/retention_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback retention_test_<hex> database.");
}
const oracle = new Pool({ connectionString: url.href });
const app = createDatabaseConnection(url.href);
const { db } = app;
const signal = new AbortController().signal;
const team = getBaseRacerSeedRows().slice(0, 8);
const player = { user: { id: randomUUID() } };
const uid = player.user.id;
before(async () => {
  const { rows: [target] } = await oracle.query(`select current_database() as name,
    current_setting('server_version_num')::int as version, (select count(*)::int from races) as n`);
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000);
  assert.equal(target.n, 0);
  await db.insert(racers).values(getBaseRacerSeedRows());
  await oracle.query('insert into "user"(id,name,email) values ($1,\'fixture\',\'fixture@example.invalid\')', [uid]);
  await oracle.query("insert into player_profile(user_id,nickname) values ($1,'관중하나')", [uid]);
});
after(async () => { await Promise.all([oracle.end(), app.close()]); });

type Kind = "normal" | "legacy" | "overtime" | "cancel" | "allOut";
async function fixture(tx: WalletTransaction, kind: Kind, deltaMs = -86_400_000) {
  const id = randomUUID();
  const cancelled = kind === "cancel", allOut = kind === "allOut";
  const track = getTrackSettings("STANDARD", kind === "legacy" ? "legacy" : "current");
  const rate = kind === "legacy" ? 3 : 2;
  const endTick = kind === "overtime" ? 4800 : 600;
  const rankings = team.map(({ id: racerId }, i) => ({
    racerId, rank: i + 1, eliminatedAtTick: !allOut && !i ? null : endTick - Math.max(0, i - 1), progressMeters: 8 - i,
  }));
  const eliminations = rankings.flatMap(({ racerId, eliminatedAtTick: tick }) =>
    tick === null ? [] : [{ racerId, tick, lastValidProgressMeters: 1 }]).reverse();
  const result = { track, ...raceTiming(endTick, rate), racerIds: team.map(r => r.id), rankings, eliminations, falls: [] };
  const end = sql`date_trunc('milliseconds', now()) - interval '168 hours' + ${deltaMs} * interval '1 ms'`;
  const start = sql`${end} - ${viewingMsAtTick(endTick, rate)} * interval '1 ms'`;
  const close = sql`${start} - interval '3.5 seconds'`;
  const plan = planBetting({ raceId: id, opensAt: 0, bettingEndsAt: 60_000 });
  await tx.insert(races).values({
    id, status: cancelled ? "CANCELLED" : "FINISHED", trackCondition: "STANDARD", trackConfig: track,
    seed: 42, createdAt: sql`${close} - interval '60 seconds'`, bettingEndsAt: close, announcerPlan: plan,
    resultRule: kind === "legacy" ? "RANKED" : "VOID_ALL_OUT",
    ...(cancelled ? { cancelledAt: end, cancelReason: "PREPARATION_FAILED" as const } : {
      attempt: 1, attemptExpiresAt: sql`${close} + interval '4 seconds'`, publishedAt: close,
      raceStartsAt: start, raceEndsAt: end, finishedAt: end, winnerRacerId: allOut ? null : team[0].id,
      resultReason: allOut ? "ALL_OUT" as const : null, preparedResult: result, strongCollisions: { [team[0].id]: 12 },
      replayUrl: `/api/replays/${id}/replay.gz`, fallsUrl: `/api/replays/${id}/falls.json`,
    }),
  });
  await tx.insert(raceEntries).values(team.map(({ id: racerId, colliderData }, i) => {
    const tick = cancelled ? null : rankings[i].eliminatedAtTick;
    return {
      raceId: id, racerId, colliderData, laneIndex: i, snapshot: { name: "당시 이름 " + i, mass: 1 },
      finalRank: cancelled || allOut ? null : i + 1, eliminatedAtTick: tick,
      eliminatedAtMs: tick === null ? null : viewingMsAtTick(tick, rate),
    };
  }));
  return id;
}

// Use the same transaction timestamp for the fixture and the real eligibility query.
test("168h and 720h ±1ms, latest, retry and invalid records", async () => {
  const rollback = new Error("fixture rollback");
  await assert.rejects(db.transaction(async tx => {
    const expected = [];
    for (const kind of ["normal", "cancel"] as const) {
      for (const delta of [1, 0, -1]) {
        const id = await fixture(tx, kind, delta);
        if (delta <= 0) expected.push(id);
      }
    }
    const invalid = await fixture(tx, "legacy");
    await tx.execute(sql`update races set prepared_result='{}' where id=${invalid}`);
    const retry = await fixture(tx, "normal");
    await tx.execute(sql`insert into achievement_activity(user_id,kind,source_id,version,processed_at)
      select ${uid},'view',n::text,5,date_trunc('milliseconds', now()) - interval '720 hours' + n * interval '1 ms'
      from generate_series(-1,1) n`);
    await tx.execute(sql`insert into achievement_activity(user_id,kind,source_id,version,payload,attempts,retry_at)
      values (${uid},'view',${retry},5,'{}',2,now()+interval '1 hour')`);
    await fixture(tx, "normal");
    const metrics = await measureRaces(tx);
    assert.equal(metrics.achievementEvidence, 2);
    assert.equal(metrics.achievementRecent, 1);
    assert.equal(metrics.achievementPending, 1);
    assert.equal(metrics.achievementEligible, 0);
    assert.equal(metrics.eligible, 4);
    assert.deepEqual(metrics.protected, {
      latest: 1, active: 0, recent: 2, invalid: 1, unsettled: 0, activity: 1, reaction: 0, allOut: 0,
    });
    const digest = async () => (await tx.execute(sql`select md5(string_agg(a::text,',' order by id)) from achievement_activity a`)).rows;
    const before = await digest();
    assert.equal((await compactBatch(tx, "local", signal)).processed, 4);
    assert.equal((await compactBatch(tx, "local", signal)).processed, 0);
    const rows = await tx.select({ id: races.id }).from(races).where(eq(races.compacted, true));
    assert.deepEqual(rows.map(r => r.id).sort(), expected.sort());
    assert.deepEqual(await digest(), before);
    throw rollback;
  }), e => e === rollback);
});

async function audit(ids: string[], time: number) {
  const logs = adminQuery("logs", new URLSearchParams("period=all"), time);
  assert.ok(logs);
  return {
    gallery: await getRacerGallery(db), history: await readBets(db, player), logs: await readAdminLogs(db, logs),
    outcomes: await Promise.all(ids.map(id => getRaceOutcome(db, id))),
    rankings: await Promise.all(rankingCategories.map(category => readRankings(db, {
      category, period: "all", startsAt: null, asOf: new Date(time).toISOString(), page: 1,
    }, null))),
    evidence: (await oracle.query(`select
      (select md5(string_agg(l::text,',' order by id)) from point_ledger l) ledger,
      (select md5(string_agg(a::text,',' order by id)) from achievement_activity a) activities,
      (select md5(string_agg(g::text,',' order by request_id)) from achievement_reaction g) cheers,
      (select md5(string_agg(a::text,',' order by id)) from admin_action a) actions,
      (select md5(string_agg(a::text,',' order by achievement_id)) from achievement_first_completion a) firsts,
      (select md5(string_agg(a::text,',' order by id)) from achievement_transition a) transitions,
      (select md5(string_agg(a::text,',' order by item_id)) from collection_ownership a) ownership,
      (select md5(string_agg(a::text,',' order by request_id)) from bet_receipts a) receipts,
      (select count(*)::int from point_ledger where type='REFUND') refunds,
      (select count(*)::int from point_ledger where type='PAYOUT') payouts,
      (select count(*)::int from achievement_activity where kind like 'all-out-%') recovered`)).rows[0],
  };
}

test("real settlement, legacy ALL_OUT recovery, duplicate sources and historical reads survive compaction", async () => {
  const ids = await db.transaction(async tx => {
    const ids = [];
    for (const kind of ["legacy", "normal", "overtime", "cancel", "allOut"] as const) {
      const id = await fixture(tx, kind);
      ids.push(id);
      await tx.execute(sql`update races set total_bet_pool=10 where id=${id}`);
      await tx.execute(sql`update race_entries set user_bet_pool=10 where race_id=${id} and lane_index=0`);
      await tx.execute(sql`insert into bets(user_id,race_id,entry_id,amount)
        select ${uid}, race_id,id,10 from race_entries where race_id=${id} and lane_index=0`);
      await tx.execute(sql`insert into bet_receipts(user_id,request_id,race_id,racer_id,all_in,amount)
        values (${uid},gen_random_uuid(),${id},${team[0].id},true,10)`);
    }
    await tx.execute(sql`update "user" set reserved_payout=150 where id=${uid}`);
    await tx.execute(sql`update racers set total_races=3,total_wins=case when id=${team[0].id} then 3 else 0 end`);
    await tx.execute(sql`insert into admin_action(actor_id,request_id,target_id,kind,reason,achievement_id,before_enabled,after_enabled)
      values(${uid},gen_random_uuid(),${uid},'ACHIEVEMENT','검증','taste',true,false)`);
    await fixture(tx, "cancel");
    return ids;
  });
  const allOut = ids[4];
  const requestId = randomUUID();
  const reaction = { type: "reaction", raceId: allOut, kind: "cheer" } as const;
  assert.equal((await measureRaces(db)).protected.unsettled, 5);
  assert.equal((await compactBatch(db, "local", signal)).processed, 0);
  assert.equal(await settlePending(db), 0);
  await db.transaction(async tx => {
    await tx.execute(sql`update achievement_activity set version=5 where kind='refund'`);
    await recordAchievementActivity(tx, uid, allOut, { type: "view" });
  });
  assert.equal((await measureRaces(db)).protected.activity, 5);
  assert.equal((await processPendingAchievements(db)).failed, 0);
  assert.equal((await measureRaces(db)).protected.allOut, 1);
  await db.transaction(async tx => {
    await tx.execute(sql`insert into achievement_reaction(user_id,request_id,race_id,racer_id,kind,viewing_ms)
      values(${uid},${requestId},${allOut},${team[0].id},'cheer',1)`);
    await recordAchievementActivity(tx, uid, requestId, reaction);
  });
  assert.equal((await measureRaces(db)).protected.reaction, 1);
  assert.equal(await processSpectatorActivity(db), 0);
  assert.equal((await measureRaces(db)).protected.activity, 1);
  assert.equal((await processPendingAchievements(db)).remaining, 0);
  await oracle.query("update achievement_activity set processed_at=now()-interval '721 hours'");
  const time = Date.now() + 1000;
  await db.transaction(async tx => {
    await tx.execute(sql`update bets set status='LOST', payout=0 where race_id=${ids[1]}`);
    assert.equal((await measureRaces(tx)).protected.invalid, 1);
    await tx.execute(sql`update bets set status='WON', payout=30 where race_id=${ids[1]}`);
  });
  const rounds = async () => (await oracle.query(`select id,round_date::text,daily_round_number
    from races order by round_number`)).rows;
  const assigned = await rounds();
  const before = await audit(ids, time);
  assert.equal(before.evidence.refunds, 2);
  assert.equal(before.evidence.payouts, 3);
  assert.equal(before.evidence.recovered, 2);
  assert.ok(before.history.history.every(bet => bet.name === "당시 이름 0"));
  assert.equal((await compactBatch(db, "local", signal)).processed, 5);
  assert.equal(await settlePending(db), 0);
  assert.equal(await processSpectatorActivity(db), 0);
  await db.transaction(async tx => {
    assert.equal(await recordAchievementActivity(tx, uid, allOut, { type: "view" }), false);
    assert.equal(await recordAchievementActivity(tx, uid, requestId, reaction), false);
  });
  assert.equal((await processPendingAchievements(db)).remaining, 0);
  assert.deepEqual(await audit(ids, time), before);
  assert.deepEqual((await oracle.query(`select archived_end_tick from races where compacted order by round_number`))
    .rows.map(row => row.archived_end_tick), [600, 600, 4800, null, 600]);
  assert.equal((await replayReferences(oracle, ids)).references.length, 4);
  const { rows: [row] } = await oracle.query(`select count(*)::int n from races r join race_entries e on e.race_id=r.id
    where r.compacted and e.compacted and r.prepared_result is null and r.strong_collisions is null
      and r.announcer_plan is null and e.collider_data is null and e.snapshot - 'name' = '{}'`);
  assert.equal(row.n, 40);
  assert.deepEqual(await rounds(), assigned);
  // Probe the same opening day even if the test crosses midnight.
  const date = assigned[0].round_date;
  const expected = assigned.filter(row => row.round_date === date).length + 1;
  await oracle.query("begin");
  try {
    const { rows: [next] } = await oracle.query(`insert into races(status,track_condition,track_config,seed,
        created_at,betting_ends_at,cancelled_at,cancel_reason)
      select 'CANCELLED',track_condition,track_config,seed,created_at,betting_ends_at,betting_ends_at,'PREPARATION_FAILED'
      from races where id=$1 returning round_date::text,daily_round_number`, [ids[0]]);
    assert.deepEqual(next, { round_date: date, daily_round_number: expected });
  } finally {
    await oracle.query("rollback");
  }
});

test("a full blocked page cannot starve later work, locked rows are revisited and two workers compact once", async () => {
  const head = await db.transaction(async tx => {
    const ids = [];
    const { rows: [previous] } = await tx.execute<{ id: string }>(sql`select id from races order by round_number desc limit 1`);
    ids.push(previous?.id ?? await fixture(tx, "cancel"));
    for (let i = 1; i < 10; i++) ids.push(await fixture(tx, "normal"));
    for (const id of ids) await recordAchievementActivity(tx, uid, id, { type: "view" });
    await fixture(tx, "overtime");
    await fixture(tx, "cancel");
    return ids;
  });
  const first = await compactBatch(db, "local", signal);
  assert.equal(first.processed, 0);
  assert.ok(first.cursor > 0);
  assert.equal((await compactBatch(db, "local", signal, first.cursor)).processed, 1);
  assert.equal((await processPendingAchievements(db)).remaining, 2);
  assert.equal((await processPendingAchievements(db)).remaining, 0);
  await db.transaction(async tx => {
    await tx.execute(sql`select * from races where id=${head[0]} for update`);
    const results = await Promise.all([compactBatch(db, "local", signal), compactBatch(db, "local", signal)]);
    assert.equal(results[0].processed + results[1].processed, 9);
  });
  assert.equal((await compactBatch(db, "local", signal)).processed, 1);
  assert.equal((await compactBatch(db, "local", signal)).processed, 0);
});

test("late restart retains the same next announcement and a failed compaction cannot abort T+4s or settlement", async () => {
  Object.assign(process.env, { NODE_ENV: "test" });
  const previous = await db.transaction(async tx => {
    await fixture(tx, "normal");
    return fixture(tx, "cancel");
  });
  const [{ announcerPlan: plan }] = await db.select().from(races).where(eq(races.id, previous));
  const expected = plan?.rotation.bettingOpen?.remaining[0];
  assert.ok(expected);
  let now = Date.now() - 300_000;
  const clock = { now: () => now, draw: () => 0 };
  const rollback = new Error("control rollback");
  await assert.rejects(db.transaction(async tx => {
    await createRaceStore(tx, clock, "local").advance();
    const [control] = await tx.select().from(races).where(eq(races.status, "BETTING"));
    assert.equal(control.announcerPlan?.cues[0].parts[0].clipId, expected);
    throw rollback;
  }), e => e === rollback);
  await oracle.query(`create function fail_retention() returns trigger language plpgsql as $$
    begin raise exception 'injected failure'; end $$;
    create trigger fail_retention before update of compacted on races for each row execute function fail_retention()`);
  const store = createRaceStore(db, clock, "local");
  const [failure] = await Promise.all([runRetentionCycle(db, "local", signal, 0, true), store.advance()]);
  assert.ok(failure.failures >= 1);
  const [status] = await db.select().from(retentionStatus);
  assert.ok(status.failedAt && status.metrics && !status.succeededAt);
  const [current] = await db.select().from(races).where(eq(races.status, "BETTING"));
  assert.equal(current.announcerPlan?.cues[0].parts[0].clipId, expected);
  assert.equal((await oracle.query("select count(*) from race_entries where compacted and race_id=$1", [previous])).rows[0].count, "0");
  await assert.rejects(oracle.query("update race_entries set collider_data=null where race_id=$1", [current.id]), /detail_check/);
  await assert.rejects(oracle.query(`update race_entries set compacted=true,collider_data=null,snapshot='{"name":"X"}'
    where race_id=$1`, [current.id]), /detail_fk/);
  const job = await store.advance();
  assert.ok(job);
  const racerIds = job.input.entrants.map(e => e.id);
  const result = {
    ...raceTiming(60, 2), track: job.trackConfig, racerIds, falls: [], eliminations: [],
    rankings: racerIds.map((racerId, i) => ({ racerId, rank: i + 1, eliminatedAtTick: null, progressMeters: 8 - i })),
  };
  await oracle.query(`update "user" set reserved_payout=30 where id=$1`, [uid]);
  await oracle.query(`insert into bets(user_id,race_id,entry_id,amount)
    select $1,race_id,id,10 from race_entries where race_id=$2 and lane_index=0`, [uid, current.id]);
  assert.ok(await store.complete(job, { result, replay: Buffer.from("x"), falls: Buffer.from("{}") }));
  now += 60_000;
  const lease = await store.advance();
  assert.ok(lease?.verified);
  assert.ok(await store.publish(lease, { result, replayUrl: "/replay.gz", fallsUrl: "/falls.json" }));
  await assert.rejects(oracle.query("update races set prepared_result=null where id=$1", [current.id]), /publication_check/);
  now += 4000;
  await store.advance();
  now += 1000;
  await store.advance();
  assert.equal(await settlePending(db), 0);
  assert.equal(await settlePending(db), 0);
  const { rows: [facts] } = await oracle.query(`select started_at=betting_ends_at+interval '4 seconds' as ontime,
    (select count(*)::int from point_ledger l join bets b on b.id::text=l.reference_id
      where b.race_id=r.id and l.type='PAYOUT' and l.amount=30) credits from races r where id=$1`, [current.id]);
  assert.deepEqual(facts, { ontime: true, credits: 1 });
  await oracle.query("drop trigger fail_retention on races; drop function fail_retention()");
  const retry = await runRetentionCycle(db, "local", signal, 0, false);
  assert.equal(retry.failures, 0);
  assert.ok(retry.processed >= 2);
  const [recovered] = await db.select().from(retentionStatus);
  assert.ok(recovered.succeededAt && recovered.failedAt && recovered.metrics);
  assert.equal((await compactBatch(db, "local", signal)).processed, 0);
});

test("timeout and ownership transfer preserve both the race and its replay", async t => {
  const id = await db.transaction(tx => fixture(tx, "normal"));
  await db.transaction(tx => fixture(tx, "cancel"));
  const digest = async () => (await oracle.query(`select md5(r::text) race,
    (select md5(string_agg(e::text,',' order by lane_index)) from race_entries e where race_id=r.id) entries
    from races r where r.id=$1`, [id])).rows[0];
  const before = await digest();
  const root = await mkdtemp(join(tmpdir(), "retention-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, id));
  const file = join(root, id, "falls.json");
  await writeFile(file, "safe");
  const lock = await oracle.connect();
  try {
    await removeOwnedReplay(db, "local", signal, async () => {
      // A separate race transition must not wait on a slow storage operation.
      const probe = await lock.query("select pg_try_advisory_xact_lock(1734439525, 1) as acquired");
      assert.equal(probe.rows[0].acquired, true);
      return false;
    });
    await lock.query(`create function pause_retention() returns trigger language plpgsql as $$
      begin perform pg_advisory_xact_lock(4242,42); return new; end $$;
      create trigger pause_retention before update of compacted on races for each row execute function pause_retention();
      select pg_advisory_lock(4242,42)`);
    await db.transaction(async tx => {
      await tx.execute(sql`set local statement_timeout='100ms'`);
      assert.equal((await compactBatch(tx, "local", signal)).failures, 1);
    });
    assert.deepEqual(await digest(), before);
    const pending = compactBatch(db, "local", signal);
    for (let i = 0; i < 200; i++) {
      const waiters = await lock.query("select 1 from pg_locks where classid=4242 and objid=42 and not granted");
      if (waiters.rowCount) break;
      assert.ok(i < 199, "missing retention waiter");
      await delay(10);
    }
    await assert.rejects(pruneReplayVolume(root, ids => replayReferences(oracle, ids), signal, async remove => {
      await lock.query(`insert into runtime_deployment(request_id,generation,target_version,status,requested_at,switching_at)
        values ('handoff',1,'next','SWITCHING',now(),now());
        update runtime_state set request_id='handoff'; select pg_advisory_unlock(4242,42)`);
      await removeOwnedReplay(db, "local", signal, remove);
    }), /ownership changed/);
    assert.equal(await readFile(file, "utf8"), "safe");
    assert.equal((await pending).processed, 0);
    assert.equal((await compactBatch(db, "local", signal)).processed, 0);
    assert.deepEqual(await digest(), before);
  } finally {
    lock.release(true);
  }
});
