import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test, type TestContext } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { changeAdminAchievement } from "../src/entities/achievements/admin.server";
import { processPendingAchievements, recordAchievementActivity } from "../src/entities/achievements/store.server";
import { adjustAdminPoints } from "../src/entities/wallet/admin.server";
import { adminQuery } from "../src/entities/admin/query";
import { LedgerChanged, readAdminLogs, readAdminPoints, readAdminRetention } from "../src/entities/admin/store.server";
import type { AdminCategory, AdminLog, AdminPointRequest } from "../src/entities/admin/types";
import * as schema from "../src/shared/db/schema";
import { saveNickname } from "../src/entities/player-profile/store";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { measureRaces, recordRetention } from "../src/features/race-lifecycle/data-retention";
import { pruneReplayVolume, replayReferences } from "../src/features/race-lifecycle/replay-retention";
import { createRaceStore } from "../src/features/race-lifecycle/store";
import { configureAuth } from "../src/shared/auth/server";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { racers } from "../src/shared/db/schema";
import { openOperationLog, pruneOperationEvents } from "../src/shared/operation-events";
import { raceTiming } from "../src/shared/replay/timing";

const url = URL.parse(process.env.ADMIN_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/admin_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href ||
    process.env.ADMIN_TEST_DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback admin_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const app = createDatabaseConnection(url.href);

before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000, "PostgreSQL 17 required");
  await oracle.query("set lock_timeout = '5s'");
});
after(async () => { await Promise.all([app.close(), oracle.end()]); });

test("관리자 집계는 실행기 측정 시점의 DB·파일 크기와 건수를 쓰기 없이 반환한다", async t => {
  const root = await mkdtemp(join(tmpdir(), "admin-replays-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const old = join(root, randomUUID()), recent = join(root, randomUUID());
  await mkdir(old);
  await mkdir(recent);
  const replay = join(old, "replay.gz"), falls = join(recent, "falls.json");
  await writeFile(replay, Buffer.alloc(2345));
  await writeFile(falls, '{"falls":[]}');
  for (const path of [replay, old]) await utimes(path, 0, 0);
  const bytes = (await stat(replay)).size + (await stat(falls)).size;

  await fixture(async db => {
    await db.insert(racers).values(getBaseRacerSeedRows());
    await oracle.query(`with rounds as (
      insert into races(status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
      select 'CANCELLED','STANDARD','{"preset":"STANDARD"}',0,at-interval '60 seconds',at,at,'PREPARATION_FAILED'
      from (values (now()-interval '9 days'),(now()-interval '1 day'),(now())) as times(at)
      order by at returning id
    ) insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data)
      select rounds.id,team.id,team.lane,'{"name":"archived"}','{}' from rounds cross join
        (select id,row_number() over(order by id)-1 as lane from racers order by id limit 8) team`);
    const signal = new AbortController().signal;
    const races = await measureRaces(db);
    const { rows: [sizes] } = await oracle.query(`select pg_database_size(current_database())::float8 as "databaseBytes",
      (pg_total_relation_size('races') + pg_total_relation_size('race_entries'))::float8 as "raceBytes"`);
    const replays = await pruneReplayVolume(root, ids => replayReferences(oracle, ids), signal);
    await recordRetention(db, "local", signal, "races", 0, 0, races);
    await recordRetention(db, "local", signal, "replays", 1, 0, replays);
    const writes = async () => (await oracle.query(`
      select relid,n_tup_ins,n_tup_upd,n_tup_del from pg_stat_xact_user_tables order by relid`)).rows;
    const before = await writes();
    const result = await readAdminRetention(db);
    assert.deepEqual(result.races?.measurement?.metrics, {
      ...sizes, eligible: 1, achievementEligible: 0, achievementRecent: 0, achievementPending: 0, achievementEvidence: 0,
      protected: { latest: 1, recent: 1, active: 0, unsettled: 0, activity: 0, reaction: 0, allOut: 0, invalid: 0 },
    });
    assert.deepEqual(result.replays?.measurement?.metrics, {
      bytes, eligible: 1, protected: { reference: 0, recent: 1, unsafe: 0 },
    });
    assert.equal(result.replays?.processed, 1);
    assert.equal(result.replays?.measurement?.stale, false);
    assert.deepEqual(await writes(), before);
    assert.equal(await readFile(falls, "utf8"), '{"falls":[]}');
    t.diagnostic(JSON.stringify({ ...sizes, replayBytes: bytes }));
  });
});

test("세션 발급과 직접 닉네임 변경만 한 번 기록하고 갱신·방문·실패와 비공개 필드를 제외한다", async () => {
  const { internalAdapter: auth } = await configureAuth(app.db, {
    baseURL: "http://localhost:3000", secret: "local-admin-integration-session-signing-key",
    clientId: "fixture-client", clientSecret: "fixture-secret",
  }).$context;
  const email = randomUUID() + "@example.invalid";
  const { user } = await auth.createOAuthUser(
    { name: "private-name-marker", email, emailVerified: true },
    { providerId: "google", accountId: randomUUID() },
  );
  const events = async () => (await oracle.query(
    "select * from operation_event where user_id=$1 order by kind, occurred_at", [user.id],
  )).rows;
  assert.deepEqual(await events(), []);
  const login = await auth.createSession(user.id);
  await auth.findSession(login.token);
  await auth.updateSession(login.token, { expiresAt: new Date(Date.now() + 3600000) });
  await oracle.query("begin");
  await oracle.query(`insert into session(id,user_id,token,ip_address,user_agent,updated_at,expires_at)
    values('failed-id',$1,'failed-token','private-ip','private-agent',now(),now())`, [user.id]);
  await oracle.query("rollback");
  assert.equal((await saveNickname(app.db, { user }, "Failed", { ...login, token: "missing" })).status, "expired");
  const saved = await saveNickname(app.db, { user }, "Runner", login);
  assert.equal(saved.status, "saved");
  assert.equal((await saveNickname(app.db, { user }, "Runner", login)).status, "unchanged");
  await auth.deleteSession(login.token);
  const rows = await events();
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map(row => row.source_id)).size, 2);
  for (const [i, [kind, at]] of ([
    ["LOGIN", login.createdAt], ["NICKNAME_CHANGED", saved.profile.changedAt],
  ] as const).entries()) {
    assert.deepEqual(rows[i], {
      source_id: rows[i].source_id, kind, code: "SUCCESS", user_id: user.id, race_id: null, occurred_at: at, count: 1,
    });
  }
  for (const marker of [email, login.token, login.id, "private-", "failed-", "Runner"]) {
    assert.ok(!JSON.stringify(rows).includes(marker));
  }
  await auth.createSession(user.id);
  assert.equal((await events()).filter(e => e.kind === "LOGIN").length, 2);
});

test("경기 마감과 출발은 예약 시각과 분리하고 재시도 시 최초 마감 시각을 유지한다", async t => {
  const previous = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "test" });
  t.after(() => {
    if (previous === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: previous });
  });
  // This fixture starts after initial installation, with scheduling enabled.
  await oracle.query(`
    insert into runtime_deployment(request_id,generation,target_version,status,requested_at,switching_at,completed_at)
    values ('admin-fixture',1,'test','SUCCEEDED',now(),now(),now());
    update runtime_state set request_id='admin-fixture' where id=1`);
  await app.db.insert(racers).values(getBaseRacerSeedRows());
  const start = Date.parse("2025-01-10T00:00:00Z");
  let now = start;
  const store = createRaceStore(app.db, { now: () => now, draw: () => 0 });
  await store.advance();
  const privateJob = await store.advance();
  assert.ok(privateJob?.token);
  const racerIds = privateJob.input.entrants.map(r => r.id);
  const result = {
    ...raceTiming(600, 2), racerIds, track: privateJob.trackConfig, eliminations: [], falls: [],
    rankings: racerIds.map((racerId, i) => ({ racerId, rank: i + 1, progressMeters: 8 - i, eliminatedAtTick: null })),
  };
  assert.ok(await store.complete(privateJob, { result, replay: Buffer.from("verified"), falls: Buffer.from("{}") }));
  now += 60500;
  const first = await store.advance();
  assert.ok(first);
  now += 500;
  const retry = await store.fail(first);
  assert.ok(retry);
  assert.ok(await store.publish(retry, { replayUrl: "/replay", fallsUrl: "/falls", result }));
  const times = async () => (await oracle.query(`
    select betting_ends_at, betting_closed_at, race_starts_at, started_at from races where id=$1`, [first.raceId])).rows[0];
  const expected = {
    betting_ends_at: new Date(start + 60000), betting_closed_at: new Date(start + 60500),
    race_starts_at: new Date(start + 64000), started_at: null,
  };
  assert.deepEqual(await times(), expected);
  now = start + 65000;
  await store.advance();
  assert.deepEqual(await times(), { ...expected, started_at: new Date(now) });
  now += 10000;
  await store.advance();
  const log = openOperationLog(url!.href, "RUNNER");
  try {
    log.recorder.preparationFailed(first.raceId, 1, false);
    log.recorder.database("RACE", false);
    log.recorder.database("RACE", true);
    await log.recorder.flush();
    await log.recorder.flush();
    assert.equal(log.recorder.buffered, 0);
  } finally {
    await log.close();
  }
  const { rows } = await oracle.query("select kind,code,race_id from operation_event where user_id is null order by kind");
  assert.deepEqual(rows, [
    { kind: "DB_RECOVERED", code: "RACE", race_id: null }, { kind: "DB_RETRY", code: "RACE", race_id: null },
    { kind: "PREPARATION_FAILED", code: "ATTEMPT_1", race_id: first.raceId },
    { kind: "SERVER_STARTED", code: "RUNNER", race_id: null },
  ]);
  await assert.rejects(oracle.query("insert into operation_event(kind,code) values('DB_RETRY','private-error')"),
    { code: "23514" });
});

test("로그인·시스템만 720시간 경계에서 만료하고 닉네임·원장·조치·업적·경기를 보존한다", async t => {
  // Keep synthetic ledger rows out of subsequent full-period totals.
  await oracle.query("begin");
  t.after(async () => { await oracle.query("rollback"); });
  const db = drizzle(oracle);
  const now = new Date("2025-02-01T15:00:00Z");
  const cutoff = new Date("2025-01-02T15:00:00Z");
  const id = randomUUID();
  await oracle.query(`insert into "user"(id,name,email,points) values($1,'Fixture',$2,10)`, [id, id + "@example.invalid"]);
  await oracle.query(`insert into operation_event(kind,code,user_id,occurred_at)
    select kind,code,user_id,$2::timestamptz + n * interval '1 second'
    from (values ('LOGIN','SUCCESS',$1::text),('SERVER_STARTED','WEB',null),
    ('NICKNAME_CHANGED','SUCCESS',$1)) e(kind,code,user_id) cross join generate_series(-1,1) n`, [id, cutoff]);
  await oracle.query(`with ledger as (
    insert into point_ledger(user_id,type,amount,balance_after,reference_id,description,created_at)
    values($1,'ADMIN_CREDIT',10,10,'test','fixture',$2) returning id)
    insert into admin_action(actor_id,target_id,request_id,kind,reason,before_points,after_points,ledger_id,occurred_at)
    select $1,$1,gen_random_uuid(),'POINTS','fixture',0,10,id,$2 from ledger`, [id, cutoff]);
  await oracle.query(`with activity as (
    insert into achievement_activity(user_id,kind,source_id,version,occurred_at,processed_at)
    values($1,'reaction','fixture',1,$2,$2) returning id)
    insert into achievement_completion(user_id,achievement_id,activity_id,version,completed_at)
    select $1,'goal',id,1,$2 from activity`, [id, cutoff]);
  const { rows: [race] } = await oracle.query(`insert into races(
    status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
    values('CANCELLED','STANDARD','{}',0,$1::timestamptz - interval '60 seconds',$1,$1,'PREPARATION_TIMEOUT')
    returning id`, [cutoff]);
  const history = async () => (await oracle.query(`select
    (select count(*)::int from admin_action where target_id=$1) actions,
    (select count(*)::int from point_ledger where user_id=$1) ledger,
    (select count(*)::int from achievement_completion where user_id=$1) current,
    (select completed_at from achievement_first_completion where user_id=$1) first,
    (select occurred_at from achievement_transition where user_id=$1 and enabled) transition,
    (select count(*)::int from races where id=$2) races`, [id, race.id])).rows[0];
  const expected = { actions: 1, ledger: 1, current: 1, first: cutoff, transition: cutoff, races: 1 };
  assert.deepEqual(await history(), expected);
  assert.equal(await pruneOperationEvents(db, now), 4);
  assert.equal(await pruneOperationEvents(db, now), 0);
  const { rows } = await oracle.query(`select kind,occurred_at from operation_event
    where user_id=$1 or code='WEB' order by kind,occurred_at`, [id]);
  const after = new Date(+cutoff + 1000);
  assert.deepEqual(rows, [
    { kind: "LOGIN", occurred_at: after },
    ...[-1000, 0, 1000].map(offset => ({ kind: "NICKNAME_CHANGED", occurred_at: new Date(+cutoff + offset) })),
    { kind: "SERVER_STARTED", occurred_at: after },
  ]);
  assert.deepEqual(await history(), expected);
  await oracle.query("delete from achievement_completion where user_id=$1", [id]);
  assert.deepEqual(await history(), { ...expected, current: 0 });
  await oracle.query(`insert into operation_event(kind,code,occurred_at)
    select 'DB_RETRY','RACE',$1 from generate_series(1,501)`, [cutoff]);
  assert.equal(await pruneOperationEvents(db, now), 500);
  assert.equal(await pruneOperationEvents(db, now), 1);
});

const clock = Date.parse("2025-03-02T03:00:00Z");
function query(view: "logs" | "points", filter: string, asOf = clock) {
  const q = adminQuery(view, new URLSearchParams(filter), asOf);
  assert.ok(q);
  return q;
}

// The reader opens nested savepoints. Roll back the entire fixture even on success.
async function fixture(run: (db: Parameters<Parameters<typeof app.db.transaction>[0]>[0]) => Promise<void>) {
  const done = new Error("rollback fixture");
  try {
    await drizzle(oracle, { schema }).transaction(async tx => {
      await run(tx);
      throw done;
    });
  } catch (error) {
    if (error !== done) throw error;
  }
}

test("KST 월 경계와 마지막 마이크로초, 전체 원장 검산과 세부 필터·페이지 독립성", () => fixture(async db => {
  await oracle.query(`insert into "user"(id,name,email) values('reader','private-name','private-email');
    insert into point_ledger(user_id,type,amount,balance_after,reference_id,description,created_at)
    select 'reader',kind,n,1000,'private-ref-' || seq,'private-body',at::timestamptz
    from (values
      (1,'DAILY',2000000000,'2025-02-28 14:59:59.999999Z'),
      (2,'DAILY',90,'2025-02-28 15:00:00Z'),
      (3,'RELIEF',10,'2025-02-28 15:00:00Z'),
      (4,'COLLECTION_PURCHASE',-40,'2025-02-28 15:00:00Z'),
      (5,'GOLDEN_CHEER',-5,'2025-02-28 15:00:00Z'),
      (6,'MARQUEE_PURCHASE',-30,'2025-02-28 15:00:00Z'),
      (7,'BET',-10,'2025-02-28 15:00:00Z'),
      (8,'PAYOUT',10,'2025-02-28 15:00:00Z'),
      (9,'PAYOUT',30,'2025-02-28 15:00:00Z'),
      (10,'REFUND',5,'2025-02-28 15:00:00Z'),
      (11,'MARQUEE_REFUND',30,'2025-02-28 15:00:00Z'),
      (12,'ADMIN_CREDIT',27,'2025-03-01 14:59:59.999998Z'),
      (13,'ADMIN_DEBIT',-12,'2025-03-01 14:59:59.999999Z'),
      (14,'DAILY',2000000000,'2025-03-01 15:00:00Z'),
      (15,'DAILY',15,'2025-03-02 03:00:00.000001Z')
    ) v(seq,kind,n,at);
    insert into admin_action(actor_id,target_id,request_id,kind,reason,before_points,after_points,ledger_id,occurred_at)
      select user_id,user_id,gen_random_uuid(),'POINTS','테스트 조정',973,1000,id,created_at
      from point_ledger where user_id='reader' and type='ADMIN_CREDIT'`);
  const range = "period=custom&start=2025-03-01&end=2025-03-01";
  const read = (filter: string) => readAdminPoints(db, query("points", filter));
  const expected = {
    issued: "100", spent: "75", bets: "10", payouts: "40", refunds: "35",
    adminCredit: "27", adminDebit: "12", net: "105",
    byType: { DAILY: "90", RELIEF: "10", COLLECTION_PURCHASE: "40", GOLDEN_CHEER: "5", MARQUEE_PURCHASE: "30",
      BET: "10", PAYOUT: "40", REFUND: "5", MARQUEE_REFUND: "30", ADMIN_CREDIT: "27", ADMIN_DEBIT: "12" },
  };
  const first = await read(range + "&limit=1");
  assert.deepEqual(first.totals, expected);
  assert.equal(first.items[0].occurredAt, "2025-03-01T14:59:59.999999Z");
  assert.ok(first.nextCursor);
  const rest = await read(range + "&cursor=" + first.nextCursor);
  assert.deepEqual(rest.totals, expected);
  assert.equal(rest.items.length, 11);
  assert.equal(rest.items[0].detail.action?.before, 973);
  assert.equal(rest.items[0].detail.action?.reason, "테스트 조정");
  assert.doesNotMatch(JSON.stringify(rest), /private-/);
  const filtered = await read(range + "&userId=reader&pointType=PAYOUT");
  assert.deepEqual(filtered.totals, expected);
  assert.deepEqual(filtered.items.map(item => item.detail.amount).sort((a, b) => a - b), [10, 30]);
  assert.equal((await read("period=today")).totals.net, "2000000000");
  assert.equal((await read("period=week")).startsAt, "2025-02-23T15:00:00.000Z");
  const all = await read("period=all");
  assert.equal(all.totals.net, "4000000105");
  const later = (filter: string) => readAdminPoints(db, query("points", "period=all&pointType=DAILY" + filter, clock + 1000));
  assert.deepEqual((await later("&asOf=" + all.asOf + "&ledgerCount=" + all.ledgerCount)).totals, all.totals);
  assert.equal((await later("")).totals.net, "4000000120");
  assert.equal((await read("period=custom&start=2025-02-28&end=2025-02-28")).totals.net, "2000000000");
}));

test("혼합 원천 6분류와 동시각 키 순서, 실제 송출·마감·정산 및 연결된 단일 거래", () => fixture(async db => {
  const race = randomUUID(), bet = randomUUID(), order = randomUUID(), receipt = randomUUID();
  const login = randomUUID(), retry = randomUUID(), reaction = randomUUID();
  const at = "2025-03-01T00:02:00Z";
  await drizzle(oracle).insert(racers).values(getBaseRacerSeedRows()).onConflictDoNothing();
  await oracle.query(`insert into "user"(id,name,email,created_at) values('target','private-name','private-email','${at}');
    insert into player_profile(user_id,nickname) values('target','TrackUser');
    insert into races(id,round_number,status,track_condition,track_config,seed,created_at,betting_ends_at,
      betting_closed_at,attempt,attempt_expires_at,published_at,race_starts_at,started_at,race_ends_at,
      replay_url,falls_url,prepared_result,finished_at,winner_racer_id)
      values('${race}',200,'FINISHED','STANDARD','{}',0,'2025-03-01 00:00:00Z','2025-03-01 00:01:00Z',
      '2025-03-01 00:01:01Z',1,'2025-03-01 00:01:04Z','2025-03-01 00:01:02Z','2025-03-01 00:01:03Z',
      '2025-03-01 00:01:04Z','${at}','private-url','private-falls','{"private-result":1}','${at}','cola-can');
    insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data,final_rank)
      values('${race}','cola-can',0,'{}','{}',1);
    insert into bets(id,user_id,race_id,entry_id,amount,status,payout,settled_at)
      select '${bet}','target',race_id,id,10,'DRAW',10,'${at}' from race_entries where race_id='${race}';
    insert into bet_receipts(user_id,request_id,race_id,racer_id,all_in,amount,accepted_at)
      values('target','${receipt}','${race}','cola-can',false,10,'2025-03-01 00:00:30Z');
    insert into marquee_order(id,user_id,request_id,nickname,message,price,status,accepted_at,started_at,completed_at)
      values('${order}','target',gen_random_uuid(),'private-old-name','private-message',30,'COMPLETED',
      '2025-03-01 00:01:15Z','2025-03-01 00:01:30Z','${at}');
    insert into achievement_reaction(user_id,request_id,race_id,racer_id,kind,golden,phrase,viewing_ms,accepted_at,broadcast_at)
      values('target','${reaction}','${race}','cola-can','cheer',true,'WIN',1000,
        '2025-03-01 00:01:20Z','2025-03-01 00:01:21Z');
    insert into collection_ownership(user_id,item_id) values('target','avatar-analyst');
    insert into point_ledger(id,user_id,type,amount,balance_after,reference_id,description,created_at) values
      (101,'target','BET',-10,90,'${receipt}','private-description','2025-03-01 00:00:30Z'),
      (102,'target','MARQUEE_PURCHASE',-30,60,'${order}','private-description','2025-03-01 00:01:15Z'),
      (103,'target','GOLDEN_CHEER',-5,55,'${race}','private-description','2025-03-01 00:01:20Z'),
      (104,'target','PAYOUT',10,65,'${bet}','private-description','${at}'),
      (105,'target','COLLECTION_PURCHASE',-40,25,'avatar-analyst','private-description','${at}');
    insert into operation_event(source_id,kind,code,user_id,occurred_at) values
      ('${login}','LOGIN','SUCCESS','target','${at}'),('${retry}','DB_RECOVERED','RACE',null,'${at}');
    with activity as (
      insert into achievement_activity(user_id,kind,source_id,version,occurred_at,processed_at)
      values('target','settlement','${bet}',1,'${at}','${at}') returning id)
    insert into achievement_completion(user_id,achievement_id,activity_id,version,completed_at)
      select 'target','prophet',id,1,'${at}' from activity`);
  const { rows: [transition] } = await oracle.query("select id from achievement_transition where user_id='target'");
  const finish = "race:" + race + ":RACE_FINISHED", closed = "race:" + race + ":BETTING_CLOSED";
  const opened = "race:" + race + ":BETTING_OPENED", start = "race:" + race + ":RACE_STARTED";
  const achievement = "achievement:" + transition.id, settled = "settlement:" + bet;
  const accepted = "marquee:" + order + ":MARQUEE_ACCEPTED", started = "marquee:" + order + ":MARQUEE_STARTED";
  const completed = "marquee:" + order + ":MARQUEE_COMPLETED";
  const golden = "golden:" + race + ":target:GOLDEN_ACCEPTED", broadcast = "golden:" + race + ":target:GOLDEN_BROADCAST";
  const keys: Record<AdminCategory, string[]> = {
    user: ["signup:target", "operation:" + login], system: ["operation:" + retry],
    race: [settled, finish, start, closed, opened], points: [105,104,103,102,101].map(n => "ledger:" + n),
    achievement: [achievement], usage: ["purchase:105", completed, started, broadcast, golden, accepted],
  };
  const expected = [
    ...["signup:target", settled, finish, "purchase:105", "operation:" + retry, "operation:" + login,
      completed, "ledger:105", "ledger:104", achievement].sort().reverse(),
    started, broadcast, "ledger:103", golden, accepted, "ledger:102", start, closed, "ledger:101", opened,
  ];
  const filter = "period=custom&start=2025-03-01&end=2025-03-01&limit=2";
  async function collect(extra = "") {
    const items: AdminLog[] = [];
    let cursor: string | null = null;
    do {
      const result = await readAdminLogs(db, query("logs", filter + extra + (cursor ? "&cursor=" + cursor : "")));
      assert.doesNotMatch(JSON.stringify(result), /private-/);
      assert.ok(!JSON.stringify(result).includes(reaction));
      assert.ok(!JSON.stringify(result).includes(receipt));
      assert.ok(result.items.length <= 2 && items.length <= expected.length);
      items.push(...result.items);
      cursor = result.nextCursor;
    } while (cursor);
    return items;
  }
  const items = await collect();
  assert.deepEqual(items.map(item => item.key), expected);
  for (const [category, list] of Object.entries(keys)) {
    assert.deepEqual((await collect("&category=" + category)).map(item => item.key), list);
  }
  assert.deepEqual((await collect("&round=1&userId=target")).map(item => item.key),
    [settled, "ledger:104", achievement, broadcast, "ledger:103", golden, "ledger:101"]);
  assert.deepEqual((await collect("&round=1&userId=target&pointType=PAYOUT")).map(item => item.key), ["ledger:104"]);
  assert.deepEqual((await collect("&round=1&userId=other")), []);
  const get = (key: string) => items.find(item => item.key === key)!;
  assert.equal(get(finish).detail.winnerRacerId, "cola-can");
  assert.equal(get(closed).detail.scheduledAt, "2025-03-01T00:01:00.000Z");
  assert.equal(get(closed).occurredAt, "2025-03-01T00:01:01.000000Z");
  assert.equal(get(start).occurredAt, "2025-03-01T00:01:04.000000Z");
  assert.equal(get(started).ledgerId, "102");
  assert.equal(get(settled).ledgerId, "104");
  assert.equal(get(settled).result, "DRAW");
  assert.equal(items.filter(item => item.detail.amount !== undefined).length, 5);
  const before = await readAdminLogs(db, query("logs", filter.replace("limit=2", "limit=50"), Date.parse(at) - 1));
  assert.doesNotMatch(JSON.stringify(before), /winnerRacerId|RACE_FINISHED|SETTLEMENT|PAYOUT/);
}));

test("정리 전에도 720시간이 된 로그인·시스템만 가리고 수집 시작과 취소 원인을 반환한다", () => fixture(async db => {
  await oracle.query(`update operation_collection set started_at='2025-01-01 00:00Z';
    insert into "user"(id,name,email,created_at) values('retained','private','private-retention','2024-12-01 00:00Z');
    insert into operation_event(kind,code,user_id,occurred_at)
      select kind,code,uid,'2025-01-31 03:00Z'::timestamptz + delta * interval '1 second'
      from (values('LOGIN','SUCCESS','retained'),('NICKNAME_CHANGED','SUCCESS','retained'),
        ('SERVER_STARTED','WEB',null)) e(kind,code,uid) cross join generate_series(-1,1) delta;
    insert into races(status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
      values('CANCELLED','STANDARD','{}',0,'2025-01-31 02:59Z','2025-01-31 03:00Z',
        '2025-01-31 03:00Z','PREPARATION_TIMEOUT')`);
  const result = await readAdminLogs(db, query("logs", "period=custom&start=2025-01-31&end=2025-01-31"));
  assert.equal(result.collectionStartedAt, "2025-01-01T00:00:00.000Z");
  assert.equal(result.retentionCutoff, "2025-01-31T03:00:00.000Z");
  for (const kind of ["LOGIN", "SERVER_STARTED"]) {
    assert.deepEqual(result.items.filter(e => e.kind === kind).map(e => e.occurredAt), ["2025-01-31T03:00:01.000000Z"]);
  }
  assert.equal(result.items.filter(e => e.kind === "NICKNAME_CHANGED").length, 3);
  assert.deepEqual(result.items.filter(e => e.category === "race").map(e => [e.kind, e.result]), [
    ["RACE_CANCELLED", "PREPARATION_TIMEOUT"], ["BETTING_OPENED", "SUCCESS"],
  ]);
  const prior = await readAdminLogs(db, query("logs", "period=custom&start=2024-12-01&end=2024-12-01"));
  assert.deepEqual(prior.items.map(e => e.kind), ["SIGNUP"]);
}));

async function adminLogin(t: TestContext) {
  const id = randomUUID(), email = id + "@example.invalid";
  const prior = process.env.ADMIN_EMAILS;
  t.after(() => {
    const remaining = process.env.ADMIN_EMAILS?.split(",").filter(entry => entry !== email).join(",");
    if (remaining) process.env.ADMIN_EMAILS = remaining;
    else delete process.env.ADMIN_EMAILS;
  });
  process.env.ADMIN_EMAILS = [prior, email].filter(Boolean).join(",");
  await oracle.query(`insert into "user"(id,name,email,email_verified,role) values ($1,'Operator',$2,true,'admin')`,
    [id, email]);
  const session = { id: randomUUID(), expiresAt: new Date(Date.now() + 3600000) };
  await app.db.insert(schema.session).values({ ...session, userId: id, token: randomUUID(), updatedAt: new Date() });
  return { user: { id }, session };
}

async function adjustmentTarget(reserved = 0) {
  const id = randomUUID();
  await oracle.query(`insert into "user"(id,name,email,reserved_payout) values($1,'Runner',$2,$3)`,
    [id, id + "@example.invalid", reserved]);
  return id;
}

async function adjustmentState(targetId: string) {
  return (await oracle.query(`select points,reserved_payout,
    (select count(*)::int from point_ledger where user_id=$1) ledger,
    (select coalesce(sum(amount),0)::int from point_ledger where user_id=$1) net,
    (select count(*)::int from admin_action where target_id=$1) actions
    from "user" where id=$1`, [targetId])).rows[0];
}

function adjustment(targetId: string, expectedPoints: number, delta: number): AdminPointRequest {
  return {
    targetId, requestId: randomUUID(), reason: "검증 사유", direction: delta > 0 ? "credit" : "debit",
    amount: Math.abs(delta), expectedPoints,
  };
}

test("동일 요청은 한 번만 확정하고 두 관리자가 같은 잔액에서 차감하면 한 건만 반영한다", async t => {
  const actor = await adminLogin(t), other = await adminLogin(t);
  const target = await adjustmentTarget();
  const credit = adjustment(target, 0, 100);
  const apply = () => adjustAdminPoints(app.db, actor, credit);
  const receipts = await Promise.all([apply(), apply(), apply()]);
  assert.deepEqual(receipts, [receipts[0], receipts[0], receipts[0]]);
  assert.deepEqual(await adjustmentState(target), { points: 100, reserved_payout: 0, net: 100, ledger: 1, actions: 1 });

  const debits = await Promise.allSettled([actor, other].map(login =>
    adjustAdminPoints(app.db, login, adjustment(target, 100, -40))));
  assert.equal(debits.filter(d => d.status === "fulfilled").length, 1);
  const denied = debits.find(d => d.status === "rejected");
  assert.equal(denied?.reason.code, "STALE_BALANCE");
  assert.deepEqual(await apply(), receipts[0]);
  const expected = { points: 60, reserved_payout: 0, net: 60, ledger: 2, actions: 2 };
  assert.deepEqual(await adjustmentState(target), expected);
  await assert.rejects(adjustAdminPoints(app.db, actor, adjustment(target, 100, -1)), { code: "STALE_BALANCE" });
  assert.deepEqual(await adjustmentState(target), expected);
  await oracle.query(`update "user" set role='user' where id=$1`, [actor.user.id]);
  await assert.rejects(apply(), { code: "NOT_FOUND" });
  await assert.rejects(adjustAdminPoints(app.db, actor, adjustment(target, 60, -1)), { code: "NOT_FOUND" });
  assert.deepEqual(await adjustmentState(target), expected);
  const entries = await oracle.query(`select type,amount,balance_after from point_ledger where user_id=$1 order by id`, [target]);
  assert.deepEqual(entries.rows, [
    { type: "ADMIN_CREDIT", amount: 100, balance_after: 100 },
    { type: "ADMIN_DEBIT", amount: -40, balance_after: 60 },
  ]);
});

test("같은 처리자의 요청 키를 두 대상에 동시에 사용하면 한 대상만 변경한다", async t => {
  const actor = await adminLogin(t);
  const targets = [await adjustmentTarget(), await adjustmentTarget()];
  const requestId = randomUUID();
  const outcomes = await Promise.allSettled(targets.map(id =>
    adjustAdminPoints(app.db, actor, { ...adjustment(id, 0, 15), requestId })));
  assert.equal(outcomes.filter(r => r.status === "fulfilled").length, 1);
  for (const [index, result] of outcomes.entries()) {
    if (result.status === "rejected") assert.equal(result.reason.code, "KEY_CONFLICT");
    const n = result.status === "fulfilled" ? 1 : 0;
    assert.deepEqual(await adjustmentState(targets[index]),
      { points: 15 * n, reserved_payout: 0, net: 15 * n, ledger: n, actions: n });
  }
});

test("예약액을 포함한 상한과 0P는 허용하고 1P 초과 지급·차감은 무변경이다", async t => {
  const actor = await adminLogin(t);
  const target = await adjustmentTarget(30);
  const apply = (points: number, delta: number) => adjustAdminPoints(app.db, actor, adjustment(target, points, delta));
  const limit = 2147483617;
  await apply(0, limit);
  await assert.rejects(apply(limit, 1), { code: "BALANCE_LIMIT" });
  assert.deepEqual(await adjustmentState(target), { points: limit, reserved_payout: 30, net: limit, ledger: 1, actions: 1 });
  await apply(limit, -limit);
  await assert.rejects(apply(0, -1), { code: "INSUFFICIENT_POINTS" });
  assert.deepEqual(await adjustmentState(target), { points: 0, reserved_payout: 30, net: 0, ledger: 2, actions: 2 });
});

test("원장 추가 후 감사 기록 실패 시 전체 롤백하고 같은 키로 다시 확정한다", async t => {
  const actor = await adminLogin(t);
  const target = await adjustmentTarget();
  const request = adjustment(target, 0, 80);
  const apply = () => adjustAdminPoints(app.db, actor, request);
  await oracle.query(`create function fail_admin_audit() returns trigger language plpgsql as $$
    begin
      if exists (select 1 from point_ledger l join "user" u on u.id=l.user_id
        where l.id=new.ledger_id and l.reference_id=new.id::text and l.balance_after=u.points and u.points=80)
      then raise exception 'after ledger' using errcode='P9001'; end if;
      return new;
    end $$;
    create trigger fail_admin_audit after insert on admin_action for each row execute function fail_admin_audit()`);
  try {
    await assert.rejects(apply(), (error: Error) => {
      assert.ok(error.cause instanceof Error && "code" in error.cause);
      return error.cause.code === "P9001";
    });
    assert.deepEqual(await adjustmentState(target), { points: 0, reserved_payout: 0, net: 0, ledger: 0, actions: 0 });
  } finally {
    await oracle.query("drop trigger fail_admin_audit on admin_action; drop function fail_admin_audit()");
  }
  await apply();
  assert.deepEqual(await adjustmentState(target), { points: 80, reserved_payout: 0, net: 80, ledger: 1, actions: 1 });
});

function toggleRequest(targetId: string, enabled: boolean) {
  return {
    targetId, requestId: randomUUID(), reason: "누락 확인", achievementId: "weekly", expectedEnabled: !enabled, enabled,
  };
}

async function achievementState(id: string) {
  return (await oracle.query(`select
    array(select achievement_id from achievement_completion where user_id=$1) current,
    array(select achievement_id from achievement_notification where user_id=$1) alerts,
    array(select achievement_id from achievement_featured where user_id=$1) featured,
    array(select enabled from achievement_transition where user_id=$1 order by id) transitions,
    array(select item_id from collection_ownership where user_id=$1) owned,
    (select count(*)::int from achievement_first_completion where user_id=$1) history,
    (select count(*)::int from admin_action where target_id=$1) actions,
    (select count(*)::int from achievement_activity where user_id=$1 and kind='admin') sources`, [id])).rows[0];
}

test("같은 키는 한 번만 처리하고 선행 활동과 다른 회원, 해제 뒤 재요청과 권한 회수를 구분한다", async t => {
  const actor = await adminLogin(t);
  const a = await adjustmentTarget(), b = await adjustmentTarget();
  const on = toggleRequest(a, true);
  const apply = () => changeAdminAchievement(app.db, actor, on);
  const initial = await achievementState(a);
  const view = (source: string) => app.db.transaction(tx => recordAchievementActivity(tx, a, source, { type: "view" }));
  await view("earlier");
  await assert.rejects(apply(), { code: "PENDING_ACTIVITIES" });
  assert.deepEqual(await achievementState(a), initial);
  await changeAdminAchievement(app.db, actor, toggleRequest(b, true));
  const peer = await achievementState(b);
  assert.equal((await processPendingAchievements(app.db)).processed, 1);
  const [first, retry] = await Promise.all([apply(), apply()]);
  assert.deepEqual(retry, first);
  assert.deepEqual(await achievementState(a), peer);
  const check = async () => (await oracle.query(`select f.completed_at, f.activity_id, o.acquired_at
    from achievement_first_completion f join collection_ownership o using(user_id)
    where f.user_id=$1 and f.achievement_id='weekly' and o.item_id='title-weekly'`, [a])).rows;
  const original = await check();
  assert.equal(original[0].completed_at.toISOString(), first.occurredAt);
  assert.deepEqual(original[0].acquired_at, original[0].completed_at);

  await view("while-on");
  assert.deepEqual(await apply(), first);
  await processPendingAchievements(app.db);
  const off = toggleRequest(a, false);
  const revoke = () => changeAdminAchievement(app.db, actor, off);
  const [disabled, duplicate] = await Promise.all([revoke(), revoke()]);
  assert.deepEqual(duplicate, disabled);
  assert.deepEqual(await apply(), first);
  assert.deepEqual(await achievementState(a), {
    current: [], alerts: [], featured: [], owned: ["title-weekly"], history: 1,
    actions: 2, sources: 1, transitions: [true, false],
  });
  // A manual grant and an unrelated activity must not manufacture seven days of progress.
  await app.db.transaction(tx => recordAchievementActivity(tx, a, "day", {
    type: "daily", kstDate: "2026-12-14", balanceAfter: 10,
  }));
  assert.equal((await processPendingAchievements(app.db)).processed, 1);
  assert.deepEqual((await achievementState(a)).current, ["newcomer"]);
  const again = toggleRequest(a, true);
  const restored = await changeAdminAchievement(app.db, actor, again);
  assert.deepEqual(await check(), original);
  const { rows } = await oracle.query(`select a.id,a.request_id,a.actor_id,a.reason,a.achievement_id,
      a.before_enabled,a.after_enabled,a.occurred_at,t.enabled,t.occurred_at as transition_at,
      s.kind,s.source_id,s.processed_at,s.payload
    from admin_action a join achievement_transition t on a.id=t.action_id and a.target_id=t.user_id
    left join achievement_activity s on t.activity_id=s.id and s.user_id=a.target_id
    where a.target_id=$1 order by t.id`, [a]);
  assert.equal(rows.length, 3);
  for (const [i, result, request] of [[0, first, on], [1, disabled, off], [2, restored, again]] as const) {
    const at = new Date(result.occurredAt);
    assert.deepEqual(rows[i], {
      id: result.actionId, request_id: request.requestId, actor_id: actor.user.id, reason: "누락 확인",
      achievement_id: "weekly", before_enabled: !request.enabled, after_enabled: request.enabled,
      occurred_at: at, enabled: request.enabled, transition_at: at, payload: null,
      kind: request.enabled ? "admin" : null, source_id: request.enabled ? result.actionId : null,
      processed_at: request.enabled ? at : null,
    });
  }
  assert.deepEqual(await achievementState(b), peer);
  await oracle.query(`update "user" set role='user' where id=$1`, [actor.user.id]);
  await assert.rejects(apply(), { code: "NOT_FOUND" });
  await assert.rejects(changeAdminAchievement(app.db, actor, toggleRequest(b, false)), { code: "NOT_FOUND" });
  assert.deepEqual(await achievementState(b), peer);
});

test("지급 후 알림 실패와 대표 해제 후 이력 실패는 조치와 모든 변경을 롤백한다", async t => {
  const actor = await adminLogin(t);
  const id = await adjustmentTarget();
  const on = toggleRequest(id, true), off = toggleRequest(id, false);
  for (const [request, table] of [[on, "achievement_notification"], [off, "achievement_transition"]] as const) {
    const before = await achievementState(id);
    await oracle.query(`create function reject_toggle() returns trigger language plpgsql as $$
      begin raise exception 'reject' using errcode='P9002'; end $$;
      create trigger reject_toggle after insert on ${table} for each row execute function reject_toggle()`);
    try {
      await assert.rejects(changeAdminAchievement(app.db, actor, request), (error: Error) =>
        error.cause instanceof Error && "code" in error.cause && error.cause.code === "P9002");
      assert.deepEqual(await achievementState(id), before);
    } finally {
      await oracle.query(`drop trigger reject_toggle on ${table}; drop function reject_toggle()`);
    }
    await changeAdminAchievement(app.db, actor, request);
    if (request.enabled) await oracle.query("insert into achievement_featured values ($1,1,'weekly')", [id]);
  }
  assert.deepEqual(await achievementState(id), {
    current: [], alerts: [], featured: [], owned: ["title-weekly"], history: 1,
    actions: 2, sources: 1, transitions: [true, false],
  });
});

test("조회 전에 발생하고 조회 뒤 커밋된 거래는 기존 페이지·필터와 섞이지 않는다", async () => {
  const id = randomUUID();
  const range = "period=custom&start=2021-01-01&end=2021-01-01";
  const read = (suffix: string) => readAdminPoints(app.db, query("points", range + suffix));
  const add = (amount: number) => oracle.query(`insert into point_ledger
    (user_id,type,amount,balance_after,reference_id,description,created_at)
    values ($1,'DAILY',$2,10,$3,'test','2021-01-01 01:00Z')`, [id, amount, randomUUID()]);
  await oracle.query('insert into "user"(id,name,email) values ($1,$1,$1)', [id]);
  await add(1);
  await add(2);
  await oracle.query("begin");
  try {
    await add(3);
    const first = await read("&limit=1");
    assert.ok(first.nextCursor);
    assert.equal(first.totals.net, "3");
    await oracle.query("commit");
    await assert.rejects(read("&cursor=" + first.nextCursor), LedgerChanged);
    await assert.rejects(read("&pointType=DAILY&asOf=" + first.asOf + "&ledgerCount=" + first.ledgerCount), LedgerChanged);
    const fresh = await read("");
    assert.equal(fresh.totals.net, "6");
    assert.equal(fresh.items.length, 3);
  } catch (error) {
    await oracle.query("rollback");
    throw error;
  }
});

test("일일 번호로 여러 날짜를 검색하고 자정 후 취소도 발생일과 개시일을 구분한다", () => fixture(async db => {
  const first = randomUUID(), second = randomUUID();
  await oracle.query(`insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,
    cancelled_at,cancel_reason)
    select id::uuid,'CANCELLED','STANDARD','{}',0,at,at+interval '60 seconds',at+interval '62 seconds','PREPARATION_FAILED'
    from (values ($1::uuid,'2025-02-28 14:59:30Z'::timestamptz),($2::uuid,'2025-02-28 15:02:00Z')) as times(id,at)`,
    [first, second]);
  await oracle.query(`insert into operation_event(kind,code,occurred_at) values ('DB_RETRY','RACE','2025-02-28 15:01:00Z')`);
  const read = async (end: string, start = end) => {
    const filter = "period=custom&start=" + start + "&end=" + end + "&round=1";
    const { items } = await readAdminLogs(db, query("logs", filter));
    return items.map(item => [item.key, item.roundDate, item.dailyRoundNumber]);
  };
  const before = [["race:" + first + ":BETTING_OPENED", "2025-02-28", 1]];
  const after = [
    ["race:" + second + ":RACE_CANCELLED", "2025-03-01", 1],
    ["race:" + second + ":BETTING_OPENED", "2025-03-01", 1],
    ["race:" + first + ":RACE_CANCELLED", "2025-02-28", 1],
  ];
  assert.deepEqual(await read("2025-03-01", "2025-02-28"), [...after, ...before]);
  assert.deepEqual(await read("2025-02-28"), before);
  assert.deepEqual(await read("2025-03-01"), after);
}));
