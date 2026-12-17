import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { adoptLegacy, checkPublic, coordinate, type Unit } from "../src/features/race-lifecycle/runtime-direct";
import { readiness } from "../src/app/api/runtime/handler";
import { pulseRuntime } from "../src/features/race-lifecycle/runtime-health";
import { processPendingAchievements } from "../src/entities/achievements/store.server";
import { settlePending } from "../src/entities/betting/settlement";
import { placeBet } from "../src/entities/betting/store";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { createCheerReceiver } from "../src/features/race-lifecycle/cheers";
import { createCheerStore } from "../src/features/race-lifecycle/current.server";
import {
  readRuntimeState, transitionRuntime, type RuntimeCommand,
} from "../src/features/race-lifecycle/runtime";
import { processSpectatorActivity } from "../src/features/race-lifecycle/spectator-activity";
import { createRaceStore, type Preparation } from "../src/features/race-lifecycle/store";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { racers } from "../src/shared/db/schema";
import { raceTiming } from "../src/shared/replay/timing";

const url = URL.parse(process.env.RUNTIME_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || url.hostname !== "127.0.0.1" ||
    !url.port || url.search || url.hash || !/^\/runtime_test_[a-f0-9]+$/.test(url.pathname) ||
    process.env.DATABASE_URL !== url.href || process.env.RUNTIME_TEST_DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback runtime_test_<hex> database.");
}
const oracle = new Pool({ connectionString: url.href });
const first = createDatabaseConnection(url.href);
const second = createDatabaseConnection(url.href);
const { db } = first;
before(async () => {
  const { rows: [r] } = await oracle.query(`
    select current_database() as name, current_setting('server_version_num')::int as version,
      (select count(*)::int from runtime_deployment) as deployments, (select count(*)::int from races) as races
  `);
  assert.equal(r.name, url.pathname.slice(1));
  assert.ok(r.version >= 170000 && r.version < 180000);
  assert.deepEqual([r.deployments, r.races], [0, 0]);
  await db.insert(racers).values(getBaseRacerSeedRows().slice(0, 8));
});
after(async () => { await Promise.all([first.close(), second.close(), oracle.end()]); });

const change = (cmd: RuntimeCommand) => transitionRuntime(db, cmd);
const advance = () => createRaceStore(db).advance();
const raceCount = async () => (await oracle.query("select count(*)::int as n from races")).rows[0].n;
const latest = async () => (await oracle.query(`
  select id,status,betting_ends_at,finished_at,cancelled_at,round_number::int as round,
    array(select racer_id from race_entries where race_id=r.id order by lane_index) as lanes
  from races r order by round_number desc limit 1`)).rows[0] as {
    id: string; status: string; betting_ends_at: Date; finished_at: Date | null; cancelled_at: Date | null;
    round: number; lanes: string[];
  };
const identity = (generation: number) => ({ generation, requestId: "d" + generation, targetVersion: "v" + generation });
const request = (generation: number, currentVersion: string): RuntimeCommand => ({
  kind: "request", requestId: "d" + generation, expectedGeneration: generation - 1, targetVersion: "v" + generation, currentVersion,
});
const switching = (generation: number) => change({ kind: "switch", ...identity(generation) });
async function signal(generation: number, version: string) {
  const instances = { web: randomUUID(), runner: randomUUID() };
  await oracle.query(`
    insert into runtime_signal(role,instance_id,generation,version,started_at,seen_at,ready_at)
    values ('web',$1,$3,$4,now(),now(),now()),('runner',$2,$3,$4,now(),now(),now())
    on conflict (role) do update set instance_id=excluded.instance_id,generation=excluded.generation,version=excluded.version,
      started_at=now(),seen_at=now(),ready_at=now(),stopped_at=null`, [instances.web, instances.runner, generation, version]);
  return instances;
}

function verifiedFixture(job: Preparation, order?: string[]) {
  const racerIds = job.input.entrants.map(e => e.id);
  return {
    replay: Buffer.from("verified"), falls: Buffer.from("{}"),
    result: {
      ...raceTiming(1200, 2), racerIds, track: job.trackConfig, eliminations: [], falls: [],
      rankings: (order ?? racerIds).map((racerId, i) =>
        ({ racerId, rank: i + 1, progressMeters: racerIds.length - i, eliminatedAtTick: null })),
    },
  };
}

test("비공개 작업은 한 번만 회수하고 T 정각까지만 저장하며 늦은 결과와 손상은 폐기한다", async t => {
  const previous = process.env.NODE_ENV;
  Object.assign(process.env, { NODE_ENV: "test" });
  t.after(() => {
    if (previous === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: previous });
  });
  for (const scenario of ["ready", "late", "corrupt", "failed", "publishLate"]) {
    const rollback = new Error("rollback private fixture");
    await assert.rejects(db.transaction(async tx => {
      let now = 0;
      const restart = () => createRaceStore(tx, { now: () => now, draw: () => 0 }, "local");
      await restart().advance();
      const first = await restart().advance();
      assert.ok(first?.token);
      assert.equal(+first.expiresAt, 30000);
      now = 30000;
      assert.equal(await restart().advance(), null);
      now++;
      const retry = await restart().advance();
      assert.ok(retry?.token && retry.token !== first.token);
      assert.equal(+retry.expiresAt, 60000);
      assert.equal(retry.attempt, 2);
      assert.deepEqual(retry.input, first.input);
      assert.equal(await restart().complete(first, verifiedFixture(first)), false);
      if (scenario === "failed") {
        assert.ok(await restart().complete(retry, null));
        assert.equal(await restart().advance(), null);
        assert.equal((await tx.execute("select id from races where status='BETTING' and revision=1")).rowCount, 1);
      }
      now = scenario === "late" ? 60001 : 60000;
      if (scenario !== "failed") {
        assert.equal(await restart().complete(retry, verifiedFixture(retry)), scenario !== "late");
      }
      if (scenario === "corrupt") await tx.execute("update race_preparations set checksum='corrupt'");
      const job = await restart().advance();
      if (scenario === "ready" || scenario === "publishLate") {
        assert.ok(job?.verified);
        assert.equal(+job.expiresAt, 62000);
        const publication = { replayUrl: "/replay", fallsUrl: "/falls", result: job.verified.result };
        now = scenario === "ready" ? 62000 : 62001;
        assert.equal(await restart().publish(job, publication), scenario === "ready");
        assert.equal(await restart().advance(), null);
        assert.equal(await restart().publish(job, publication), false);
        if (scenario === "ready") {
          assert.equal((await tx.execute("select id from races where fixed_start and race_starts_at=to_timestamp(64)")).rowCount, 1);
        } else {
          assert.equal((await tx.execute("select id from races where status='CANCELLED' and race_starts_at is null")).rowCount, 1);
        }
      } else {
        assert.equal(job, null);
        assert.equal((await tx.execute("select id from races where status='CANCELLED' and published_at is null")).rowCount, 1);
        assert.equal(await restart().complete(retry, verifiedFixture(retry)), false);
      }
      assert.equal((await tx.execute("select race_id from race_preparations")).rowCount, 0);
      throw rollback;
    }), rollback);
  }
});

test("초기 폐쇄, 세대별 중복·만료·취소, 교체 실패와 독립 복귀", async () => {
  assert.equal((await readRuntimeState(db)).phase, "SWITCHING");
  await advance();
  assert.equal(await raceCount(), 0);
  assert.equal((await change(request(1, "v0"))).outcome, "conflict");
  const local = new Error("roll back local run");
  await assert.rejects(db.transaction(async tx => {
    await createRaceStore(tx, undefined, "local").advance();
    assert.equal((await readRuntimeState(tx)).deployment, null);
    assert.equal((await tx.execute("select id from races")).rowCount, 1);
    throw local;
  }), local);
  const install = { kind: "install", requestId: "d1", expectedGeneration: 0, targetVersion: "v1" } as const;
  await assert.rejects(db.transaction(async tx => {
    await tx.execute("insert into runtime_signal(role,instance_id,generation,version,started_at,seen_at) values ('runner',gen_random_uuid(),0,'old',now(),now())");
    assert.equal((await transitionRuntime(tx, install)).outcome, "conflict");
    throw local;
  }), local);
  assert.deepEqual((await Promise.all([change(install), transitionRuntime(second.db, install)]))
    .map(r => r.outcome).sort(), ["applied", "replay"]);
  await createRaceStore(db, undefined, "local").advance();
  assert.equal(await raceCount(), 0);
  const activate = { kind: "activate", ...identity(1), version: "v1", instances: await signal(0, "v1") } as const;
  assert.equal((await change(activate)).outcome, "waiting");
  const open = { ...activate, instances: await signal(1, "v1") };
  assert.equal((await change(open)).state.phase, "ACTIVE");
  assert.equal((await change(open)).outcome, "replay");
  const draining = await change(request(2, "v1"));
  assert.equal(draining.state.phase, "DRAINING");
  assert.ok(draining.deployment?.deadlineAt);
  assert.equal(draining.deployment.deadlineAt.getTime() - draining.deployment.requestedAt.getTime(), 300_000);
  assert.equal((await change({ ...request(2, "v1"), targetVersion: "other" })).outcome, "conflict");
  assert.equal((await change({ kind: "cancel", ...identity(2) })).state.currentVersion, "v1");
  assert.equal((await switching(2)).outcome, "conflict");
  assert.equal((await change(request(3, "v1"))).outcome, "applied");
  assert.equal((await change(request(2, "v1"))).deployment?.status, "CANCELLED");
  assert.equal((await change(open)).outcome, "conflict");
  await oracle.query("update runtime_deployment set deadline_at=now() where generation=3");
  assert.equal((await switching(3)).state.deployment?.status, "EXPIRED");
  await change(request(4, "v1"));
  assert.equal((await switching(4)).outcome, "applied");
  assert.equal((await switching(4)).outcome, "replay");
  await oracle.query("update runtime_deployment set deadline_at=now() where generation=4");
  assert.equal((await change({ kind: "cancel", ...identity(4) })).outcome, "conflict");
  const rollback = { kind: "rollback", ...identity(4), reason: "READINESS_FAILED" } as const;
  const target = { kind: "activate", ...identity(4), version: "v4", instances: await signal(4, "v4") } as const;
  assert.equal((await change(rollback)).outcome, "applied");
  assert.equal((await change(rollback)).outcome, "replay");
  assert.equal((await change(target)).outcome, "conflict");
  assert.equal((await change({ ...target, version: "v1" })).outcome, "waiting");
  assert.equal((await change({ kind: "fail", ...identity(4), version: "v1", reason: "ROLLBACK_FAILED" }))
    .state.phase, "SWITCHING");
  await advance();
  assert.equal(await raceCount(), 0);
  const restored = { ...target, version: "v1", instances: await signal(4, "v1") };
  assert.equal((await change(restored)).outcome, "conflict");
  const recovered = await change({ ...restored, kind: "recover" });
  assert.equal(recovered.state.currentVersion, "v1");
  assert.equal(recovered.deployment?.rollbackReason, "READINESS_FAILED");
  assert.deepEqual((await oracle.query(`
    select generation,status,reason,completed_at is not null as done from runtime_deployment order by generation
  `)).rows, [
    { generation: 1, status: "SUCCEEDED", reason: null, done: true },
    { generation: 2, status: "CANCELLED", reason: "CANCELLED", done: true },
    { generation: 3, status: "EXPIRED", reason: "DRAIN_TIMEOUT", done: true },
    { generation: 4, status: "ROLLED_BACK", reason: "ROLLBACK_FAILED", done: true },
  ]);
});

async function shiftEnd(secondsAgo: number) {
  await oracle.query(`
    update races set created_at=created_at-d, betting_ends_at=betting_ends_at-d,
      attempt_expires_at=attempt_expires_at-d, published_at=published_at-d,
      race_starts_at=race_starts_at-d, race_ends_at=race_ends_at-d, finished_at=finished_at-d
    from (select id as rid,race_ends_at-now()+$1*interval '1 second' d
      from races order by round_number desc limit 1) x where id=rid`, [secondsAgo]);
}

// Exercise the DB boundary independently of physics and HTTP. Shift the private
// completion timestamp with the round so the saved result predates closure.
async function lockRound(job: Preparation | null, order?: string[]) {
  assert.ok(job?.token);
  const data = verifiedFixture(job, order);
  const store = createRaceStore(second.db);
  assert.equal(await advance(), null);
  assert.equal(await store.complete(job, data), true);
  assert.equal(await store.complete(job, data), false);
  assert.equal(await advance(), null);
  const { rows } = await oracle.query("select status, revision, prepared_result, replay_url from races where id=$1", [job.raceId]);
  assert.deepEqual(rows, [{ status: "BETTING", revision: 1, prepared_result: null, replay_url: null }]);
  await oracle.query(`update race_preparations set completed_at=now()-interval '2 seconds';
    update races set created_at=now()-interval '61 seconds', betting_ends_at=now()-interval '1 second'
    where status='BETTING'`);
  const claims = (await Promise.all([advance(), store.advance()])).filter(Boolean);
  assert.equal(claims.length, 1);
  const [lease] = claims;
  assert.ok(lease?.verified);
  assert.deepEqual(lease.verified.result, data.result);
  assert.equal(await store.advance(), null);
  return lease;
}

async function publish(lease: Awaited<ReturnType<typeof lockRound>>) {
  const store = createRaceStore(second.db);
  const response = { replayUrl: "/replay.gz", fallsUrl: "/falls.json", result: lease.verified!.result };
  assert.equal(await store.publish(lease, response), true);
  assert.equal(await store.publish(lease, response), false);
  assert.equal((await oracle.query("select * from race_preparations")).rowCount, 0);
  const { rows } = await oracle.query(`
    select fixed_start and race_starts_at - betting_ends_at = interval '4 seconds' as countdown,
      race_ends_at - race_starts_at = interval '20 seconds' as duration
    from races where id = $1`, [lease.raceId]);
  assert.deepEqual(rows, [{ countdown: true, duration: true }]);
  await assert.rejects(oracle.query("update races set fixed_start=false where id=$1", [lease.raceId]),
    /Race start policy is fixed at scheduling/);
  await assert.rejects(oracle.query("update races set race_starts_at=published_at + interval '3.5 seconds' where id=$1",
    [lease.raceId]), { code: "23514", constraint: "races_publication_check" });
  for (const delta of [-1, 1]) {
    await assert.rejects(oracle.query(`
      update races set race_starts_at = race_starts_at + $2 * interval '1 millisecond'
      where id = $1`, [lease.raceId, delta]), { code: "23514", constraint: "races_publication_check" });
  }
}

async function player(id: string, raceId: string, racerId: string, amount: 5 | 10) {
  const requestId = randomUUID();
  await oracle.query('insert into "user"(id,name,email,points) values ($1,$1,$2,50)', [id, id + "@example.invalid"]);
  await db.transaction(tx => placeBet(tx, { user: { id } }, { requestId, raceId, racerId, amount, allIn: false }));
  const { rows: [bet] } = await oracle.query("select id from bets where user_id=$1", [id]);
  return { id, requestId, betId: bet.id as string };
}

async function golden(userId: string, raceId: string, racerId: string, accepted: boolean) {
  const login = { userId, token: randomUUID(), scope: "test" };
  await oracle.query(`insert into session(id,token,user_id,expires_at,updated_at)
    values ($1,$1,$2,now() at time zone 'UTC' + interval '1 hour',now())`, [login.token, userId]);
  await oracle.query("insert into player_profile(user_id,nickname) values ($1,$2)", [userId, "응원" + userId]);
  const requestId = randomUUID();
  const input = { raceId, racerId, requestId, golden: true, expectedPrice: 10, proof: "test", scope: "test", phrase: "WIN" };
  let broadcasts = 0;
  const store = createCheerStore(() => oracle);
  const receiver = () => createCheerReceiver(store, () => "seat", () => { broadcasts++; });
  const response = await receiver()(login, input);
  assert.equal(response.status, accepted ? 200 : 409);
  if (accepted) {
    const at = new Date();
    await store.recordBroadcast!(userId, requestId, at);
    await store.recordBroadcast!(userId, requestId, new Date(at.getTime() + 100));
    assert.equal((await receiver()(login, input)).status, 200);
    assert.equal((await oracle.query("select broadcast_at from achievement_reaction where request_id=$1", [requestId]))
      .rows[0].broadcast_at.getTime(), at.getTime());
  }
  assert.equal(broadcasts, accepted ? 1 : 0);
  return requestId;
}

async function failCredit() {
  await oracle.query(`
    create function reject_credit() returns trigger language plpgsql as $$
    begin raise exception 'injected credit failure'; end $$;
    create trigger reject_credit before insert on point_ledger for each row
      when (new.type in ('PAYOUT','REFUND')) execute function reject_credit();`);
  try {
    assert.equal(await settlePending(db), 1);
    assert.equal((await oracle.query("select count(*)::int as n from bets where status='PENDING'")).rows[0].n, 1);
    assert.equal((await oracle.query('select count(*)::int as n from "user" where reserved_payout>0')).rows[0].n, 1);
  } finally {
    await oracle.query("drop trigger reject_credit on point_ledger; drop function reject_credit()");
  }
}

async function restartWorkers() {
  const restarted = createDatabaseConnection(url!.href);
  try {
    const peers = [second.db, restarted.db];
    for (const worker of [settlePending, processSpectatorActivity]) {
      assert.deepEqual(await Promise.all(peers.map(peer => worker(peer))), [0, 0]);
    }
    for (const r of await Promise.all(peers.map(peer => processPendingAchievements(peer)))) assert.equal(r.failed, 0);
    assert.deepEqual(await processPendingAchievements(restarted.db), { failed: 0, processed: 0, remaining: 0 });
  } finally {
    await restarted.close();
  }
}

// Fixed before injecting failures. 1st pays 3x, 5th pays zero, cancellation returns principal.
// A cancelled preparation never reaches RACING, so a golden cheer costs and refunds 0P.
const expected = [
  { id: "A", rank: 1, stake: 5, status: "WON", payout: 15, golden: -10, goldenRefund: 0,
    points: 50, achievements: ["first-cheer", "intuition", "underdog"] },
  { id: "B", rank: 5, stake: 10, status: "LOST", payout: 0, golden: 0, goldenRefund: 0,
    points: 40, achievements: [] },
  { id: "C", rank: null, stake: 10, status: "REFUNDED", payout: 10, golden: 0, goldenRefund: 0,
    points: 50, achievements: [] },
] as const;

test("편성 경합, 경기별 보류, 지연 종료·지급·취소 환급 복구 후 정확한 원장·업적", async () => {
  // Hold the first transaction open across the competing scheduler's start.
  let competing: ReturnType<typeof advance> | undefined;
  await db.transaction(async tx => {
    assert.equal((await transitionRuntime(tx, request(5, "v1"))).outcome, "applied");
    competing = createRaceStore(second.db).advance();
    const deadline = Date.now() + 5000;
    for (;;) {
      const { rows } = await oracle.query(`
        select pid from pg_locks where locktype='advisory' and not granted and classid=1734439525 and objid=1
          and database=(select oid from pg_database where datname=current_database())`);
      if (rows.length) break;
      assert.ok(Date.now() < deadline, "second scheduler should wait for the deployment lock");
    }
  });
  await competing;
  assert.equal(await raceCount(), 0);
  await oracle.query("update runtime_deployment set deadline_at=now() where generation=5");
  const firstJobs = await Promise.all([advance(), createRaceStore(second.db).advance()]);
  assert.equal((await readRuntimeState(db)).deployment?.status, "EXPIRED");
  assert.equal(await raceCount(), 1);
  const race = await latest();
  const order = ["cola-can", "watermelon", "tennis-ball", "brick", "milk-carton", "egg", "blue-duct-tape", "instant-noodle-cup"];
  assert.deepEqual([...race.lanes].sort(), [...order].sort());
  const cancel = (generation: number) => change({ kind: "cancel", ...identity(generation) });
  async function drain(generation: number, status: string) {
    assert.equal((await latest()).status, status);
    assert.equal((await change(request(generation, "v1"))).outcome, "applied");
    assert.equal((await switching(generation)).outcome, "waiting");
  }
  await drain(6, "BETTING");
  const a = await player("A", race.id, order[0], 5);
  const b = await player("B", race.id, order[4], 10);
  assert.deepEqual((await latest()).betting_ends_at, race.betting_ends_at);
  const lease = await lockRound(firstJobs[0] ?? firstJobs[1], order);
  await cancel(6);
  await drain(7, "LOCKED");
  await publish(lease);
  await shiftEnd(-18);
  await advance();
  await cancel(7);
  await drain(8, "RACING");
  const cheer = await golden("A", race.id, order[0], true);
  await shiftEnd(16);
  await Promise.all([advance(), createRaceStore(second.db).advance()]);
  assert.equal((await latest()).status, "FINISHED");
  assert.equal(await raceCount(), 1); // finish.scheduleNext and ordinary schedule
  await failCredit();
  assert.equal((await switching(8)).outcome, "waiting");
  await restartWorkers();
  assert.equal((await switching(8)).outcome, "applied");
  await advance();
  assert.equal(await raceCount(), 1);
  const resume = { kind: "activate", ...identity(8), version: "v8", instances: await signal(8, "v8") } as const;
  assert.deepEqual((await Promise.all([change(resume), transitionRuntime(second.db, resume)]))
    .map(r => r.outcome).sort(), ["applied", "replay"]);
  const nextJobs = await Promise.all([advance(), createRaceStore(second.db).advance()]);
  assert.equal(await raceCount(), 2);
  assert.equal((await oracle.query("select sum(total_wins)::int as wins from racers")).rows[0].wins, 1);

  const next = await latest();
  await publish(await lockRound(nextJobs[0] ?? nextJobs[1], next.lanes));
  await shiftEnd(1);
  await advance();
  assert.equal((await latest()).status, "FINISHED");
  assert.equal((await change(request(9, "v8"))).outcome, "applied");
  assert.equal((await switching(8)).outcome, "conflict");
  assert.equal((await switching(9)).outcome, "waiting");
  await shiftEnd(15);
  assert.equal((await switching(9)).outcome, "applied");
  await change({ kind: "rollback", ...identity(9), reason: "DEPLOY_FAILED" });
  assert.equal((await change({ kind: "activate", ...identity(9), version: "v8", instances: await signal(9, "v8") }))
    .state.deployment?.status, "ROLLED_BACK");

  await advance();
  const cancelled = await latest();
  const c = await player("C", cancelled.id, cancelled.lanes[0], 10);
  await change(request(10, "v8"));
  const store = createRaceStore(second.db);
  const original = await lockRound(await advance());
  const retry = await store.fail(original);
  assert.deepEqual(retry?.expiresAt, original.expiresAt);
  assert.equal(await store.fail(original), null);
  assert.ok(retry && retry.attempt === 2);
  await store.fail(retry);
  assert.equal((await latest()).status, "CANCELLED");
  assert.equal((await switching(10)).outcome, "waiting");
  await golden("C", cancelled.id, cancelled.lanes[0], false);
  await oracle.query("update races set cancelled_at=now()-interval '15 seconds' where status='CANCELLED'");
  await failCredit();
  await advance();
  assert.equal(await raceCount(), 3);
  assert.equal((await switching(10)).outcome, "waiting");
  await restartWorkers();
  await restartWorkers();
  assert.equal((await switching(10)).outcome, "applied");
  assert.equal((await change({ kind: "fail", ...identity(10), version: "v10", reason: "UNKNOWN_RESULT" }))
    .state.phase, "SWITCHING");
  await advance();
  assert.equal(await raceCount(), 3);
  await assert.rejects(db.transaction(tx => placeBet(tx, { user: { id: "C" } }, {
    requestId: randomUUID(), raceId: cancelled.id, racerId: cancelled.lanes[0], amount: 5, allIn: false,
  })), { code: "BETTING_CLOSED" });

  const actual = (await oracle.query(`
    select u.id,e.final_rank as rank,b.amount as stake,b.status,b.payout,u.points,
      coalesce((select sum(amount)::int from point_ledger where user_id=u.id and type='GOLDEN_CHEER'),0) as golden,
      coalesce((select sum(amount)::int from point_ledger where user_id=u.id and type='GOLDEN_CHEER_REFUND'),0) as "goldenRefund",
      array(select achievement_id from achievement_completion where user_id=u.id order by achievement_id) as achievements,
      u.reserved_payout, b.settled_at is not null as settled
    from "user" u full join bets b on u.id=b.user_id left join race_entries e on b.entry_id=e.id order by u.id`)).rows;
  assert.deepEqual(actual, expected.map(row => ({ ...row, reserved_payout: 0, settled: true })));
  const rows = async (query: string) => (await oracle.query({ text: query, rowMode: "array" })).rows;
  assert.deepEqual(await rows("select user_id,type,reference_id,amount,balance_after from point_ledger order by user_id,id"), [
    ["A", "BET", a.requestId, -5, 45], ["A", "GOLDEN_CHEER", race.id, -10, 35], ["A", "PAYOUT", a.betId, 15, 50],
    ["B", "BET", b.requestId, -10, 40], ["C", "BET", c.requestId, -10, 40], ["C", "REFUND", c.betId, 10, 50],
  ]);
  assert.deepEqual(await rows(`select user_id,kind,source_id,processed_at is not null
    from achievement_activity order by user_id,kind`), [
    ["A", "reaction", cheer, true], ["A", "reaction-result", race.id, true], ["A", "settlement", a.betId, true],
    ["B", "settlement", b.betId, true], ["C", "refund", c.betId, true],
  ]);
  assert.deepEqual(await rows(`select user_id,request_id,race_id,golden,broadcast_at is not null,processed_at is not null
    from achievement_reaction`), [["A", cheer, race.id, true, true, true]]);
});

test("배포 제어는 두 프로세스와 볼륨 확인 후 한 번만 재개하고 송출 중단 시간을 보존한다", async t => {
  const client = await oracle.connect();
  const { rows: [{ session }] } = await client.query(
    "select pg_backend_pid() as session, pg_advisory_lock(1734439526,hashtext('v10'))");
  const instance = (role: "web" | "runner", version: string) => ({ role, version, instanceId: randomUUID(), session });
  t.after(() => client.release(true));
  let web = instance("web", "v10");
  let runner = instance("runner", "v10");
  async function check(status: string) {
    const response = await readiness({ db, self: web });
    assert.equal(response.status, status === "ready" ? 200 : 503);
    const body = await response.json();
    assert.equal(body.status, status);
    assert.equal(body.version, "v10");
    assert.equal(body.active, (await readRuntimeState(db)).phase !== "SWITCHING");
  }
  const beat = () => pulseRuntime(db, runner, { verifiedWeb: web.instanceId });
  const server = () => pulseRuntime(db, web, "web");
  const board = async () => (await oracle.query(`
    select remaining_ms as ms, checkpoint_at as at, workers,
      array(select message||':'||status from marquee_order order by sequence) as queue from marquee_state
  `)).rows[0];
  const disconnected = createDatabaseConnection(url!.href);
  await disconnected.close();
  const unavailable = await readiness({ db: disconnected.db, self: web });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(await unavailable.json(), { status: "db_unavailable", version: "v10", active: false, generation: null });
  await check("seed_missing");
  await db.insert(racers).values(getBaseRacerSeedRows().slice(8));
  await pulseRuntime(db, web, "claim");
  await server();
  await check("runner_unavailable");
  await pulseRuntime(db, runner, "claim");
  await pulseRuntime(db, runner, { verifiedWeb: null });
  await check("storage_unavailable");
  await beat();
  await check("waiting");
  const instances = { web: web.instanceId, runner: runner.instanceId };
  const recover = { ...identity(10), kind: "recover" as const, version: "v10", instances };
  const oldWeb = web;
  web = instance("web", "v10");
  await pulseRuntime(db, web, "claim");
  await server();
  assert.equal(await pulseRuntime(second.db, oldWeb, "stop"), "replaced");
  await pulseRuntime(db, runner, { verifiedWeb: oldWeb.instanceId });
  await check("storage_unavailable");
  assert.equal((await change(recover)).outcome, "waiting");
  await beat();
  recover.instances.web = web.instanceId;
  const applied = await Promise.all([change(recover), change(recover)]);
  assert.deepEqual(applied.map(r => r.outcome).sort(), ["applied", "replay"]);
  assert.deepEqual((await oracle.query(`select status,reason,completed_at is not null as done
    from runtime_deployment where generation=10`)).rows, [{ status: "SUCCEEDED", reason: "UNKNOWN_RESULT", done: true }]);
  const jobs = await Promise.all([db, second.db].map(peer => createRaceStore(peer, undefined, runner).advance()));
  assert.equal(await raceCount(), 4);

  await oracle.query(`insert into marquee_order(user_id,request_id,nickname,message,price,status,accepted_at)
    select 'A',gen_random_uuid(),'테스트',i::text,30,'WAITING',now() from generate_series(1,3) i order by i`);
  await beat();
  const start = await board();
  assert.deepEqual(start.queue, ["1:ACTIVE", "2:WAITING", "3:WAITING"]);
  assert.equal(start.ms, 10_000);
  await oracle.query("select pg_sleep(0.04)");
  await pulseRuntime(db, web, "stop");
  await check("web_unavailable");
  const stopped = await board();
  assert.equal(stopped.ms, 10_000 - (+stopped.at - +start.at));
  assert.ok(stopped.ms < 10_000);
  assert.deepEqual(stopped.workers, {});
  await beat();
  await oracle.query("select pg_sleep(0.04)");
  web = instance("web", "v10");
  await pulseRuntime(db, web, "claim");
  await server();
  await check("storage_unavailable");
  await beat();
  assert.equal((await board()).ms, stopped.ms);
  await oracle.query("select pg_sleep(0.04)");
  const oldRunner = runner;
  runner = instance("runner", "v10");
  await pulseRuntime(db, runner, "claim");
  assert.equal(await pulseRuntime(second.db, oldRunner, { verifiedWeb: web.instanceId }), "replaced");
  await beat();
  assert.equal((await board()).ms, stopped.ms);
  await check("ready");
  assert.equal((await change(request(11, "v10"))).outcome, "applied");
  await oracle.query("select pg_sleep(0.04)");
  await beat(); // web is still on the previous generation
  assert.ok((await board()).ms < stopped.ms);
  await server();
  await check("ready");
  await pulseRuntime(db, runner, "stop");
  await check("runner_unavailable");
  const paused = await board();
  await server();
  assert.deepEqual(paused.workers, {});
  assert.deepEqual(paused.queue, start.queue);
  assert.equal((await board()).ms, paused.ms);
  assert.equal((await change({ kind: "switch", ...identity(11) })).outcome, "waiting");
  assert.equal((await change({ kind: "cancel", ...identity(11) })).outcome, "applied");
  assert.equal((await change({ kind: "switch", ...identity(11) })).outcome, "conflict");

  // Keep both old processes running after the client switches to its update UI.
  runner = instance("runner", "v10");
  await pulseRuntime(db, runner, "claim");
  await server();
  await beat();
  await change(request(12, "v10"));
  const raceStore = createRaceStore(second.db);
  const retry = await raceStore.fail(await lockRound(jobs[0] ?? jobs[1]));
  assert.ok(retry);
  await raceStore.fail(retry);
  await oracle.query("update races set cancelled_at=now()-interval '16 seconds' where status='CANCELLED'");
  await server();
  await beat();
  assert.ok(Object.keys((await board()).workers).length);
  assert.equal((await switching(12)).outcome, "applied");
  const frozen = await board();
  assert.deepEqual(frozen.workers, {});
  for (let i = 0; i < 3; i++) {
    await oracle.query("select pg_sleep(0.04)");
    await server();
    await beat();
    assert.equal((await board()).ms, frozen.ms);
    assert.deepEqual((await board()).workers, {});
  }
});

test("동일 커밋 후보 경합, 세션 단절, 교체 실패 복귀, 만료 차단과 이전 이미지의 경기 인수", async t => {
  const files = new Set<string>();
  async function start(source = "a", version = "direct." + source.repeat(40) + "." + randomUUID()) {
    const client = await oracle.connect();
    const { rows: [{ session }] } = await client.query(
      "select pg_backend_pid() as session, pg_advisory_lock(1734439526,hashtext($1))", [version]);
    let online = true;
    const disconnect = async () => {
      if (!online) return;
      await client.query("select pg_advisory_unlock_all()");
      client.release(true);
      online = false;
    };
    t.after(disconnect);
    files.add(version);
    const unit: Unit = {
      session, version, web: randomUUID(), runner: randomUUID(),
      initialGeneration: (await readRuntimeState(db)).generation, fileLocked: peer => files.has(peer),
    };
    const web = { role: "web" as const, version, session, instanceId: unit.web };
    const runner = { role: "runner" as const, version, session, instanceId: unit.runner };
    return {
      unit, web, runner, disconnect, stop: async () => { await disconnect(); files.delete(version); },
      step: (prepared = true) => coordinate(db, unit, prepared),
      ready: async () => (await readiness({ db, self: web })).status,
      store: createRaceStore(db, undefined, runner),
      async claim() {
        assert.equal(await pulseRuntime(db, web, "claim"), "claimed");
        await pulseRuntime(db, web, "web");
        assert.equal(await pulseRuntime(db, runner, "claim"), "claimed");
        assert.equal(await pulseRuntime(db, runner, { verifiedWeb: web.instanceId }), "ok");
      },
    };
  }
  async function confirm(unit: Unit) {
    const target = (await checkPublic(db, unit))?.target;
    assert.ok(target);
    assert.equal((await checkPublic(db, unit, target))?.confirmed, true);
    assert.equal(await checkPublic(db, unit, target), undefined);
  }
  const a = await start();
  assert.equal(await a.step(), "legacy");
  assert.equal(await adoptLegacy(db, "d12", a.unit), false);
  await change({ kind: "rollback", ...identity(12), reason: "DEPLOY_FAILED" });
  await change({ kind: "activate", ...identity(12), version: "v10", instances: await signal(12, "v10") });
  assert.equal(await adoptLegacy(db, "d12", a.unit), false);
  await oracle.query("update runtime_signal set stopped_at=now(),ready_at=null");
  assert.equal(await adoptLegacy(db, "d12", a.unit), true);
  await a.claim();
  assert.equal(await a.ready(), 503);
  assert.equal(await a.step(), "active");
  assert.equal(await a.ready(), 200);
  await confirm(a.unit);
  const [one, two] = await Promise.all([start(), start()]);
  assert.equal(await coordinate(db, { ...one.unit, fileLocked: () => false }, true), "starting");
  assert.equal((await readRuntimeState(db)).phase, "ACTIVE");
  const results = await Promise.all([one.step(), two.step()]);
  assert.deepEqual([...results].sort(), ["draining", "rejected"]);
  const b = results[0] === "draining" ? one : two;
  assert.equal(await b.ready(), 503);
  assert.equal(await a.ready(), 200);
  assert.equal(await pulseRuntime(db, b.runner, "claim"), "waiting");
  const signals = async () => (await oracle.query("select instance_id from runtime_signal order by role")).rows;
  assert.deepEqual(await signals(), [{ instance_id: a.unit.runner }, { instance_id: a.unit.web }]);
  await b.disconnect();
  assert.equal(await b.step(), "rejected");
  assert.equal(await a.step(), "serving"); // DB 연결만 끊어졌고 파일 잠금이 남아 있다.
  assert.equal((await readRuntimeState(db)).phase, "DRAINING");
  await b.stop();
  assert.equal(await a.step(), "cancelled");
  const expired = await start();
  assert.equal(await expired.step(false), "starting");
  assert.equal((await readRuntimeState(db)).phase, "ACTIVE");
  assert.equal(await expired.step(), "draining");
  await oracle.query("update runtime_deployment set deadline_at=now() where status='DRAINING'");
  assert.equal(await expired.step(), "rejected");
  await expired.stop();
  const retry = await start("a", expired.unit.version);
  assert.equal(await retry.step(), "rejected");
  const failed = await start();
  assert.equal(await failed.step(), "draining");
  assert.equal(await failed.step(), "SWITCHING");
  await failed.claim();
  assert.equal(await failed.ready(), 503);
  assert.equal(await a.ready(), 503);
  await failed.stop();
  assert.equal(await a.step(), "restoring");
  await a.claim();
  assert.equal(await a.step(), "active");
  await confirm(a.unit);
  // Simulate a POST admitted before handoff whose first mutation arrives late.
  const oldWriter = new Pool({ connectionString: url!.href, options: "-c arena.web_id=" + a.unit.web });
  const write = 'update "user" set points = points where false';
  await oldWriter.query(write);
  const next = await start("b");
  assert.equal(await next.step(), "draining");
  assert.equal(await next.step(), "SWITCHING");
  await next.claim();
  assert.equal(await next.step(), "active");
  assert.equal(await pulseRuntime(db, a.web, "stop"), "replaced");
  assert.equal(await pulseRuntime(db, a.runner, "claim"), "waiting");
  await Promise.all([a.store.advance(), next.store.advance()]);
  assert.equal(await raceCount(), 4);
  assert.equal(await next.ready(), 200);
  assert.equal(await a.ready(), 503);
  assert.equal((await (await readiness({ db, self: next.web })).json()).publicPending, true);
  await assert.rejects(oldWriter.query(write), { code: "55000" });
  await oldWriter.end();
  const waitingWriter = new Pool({ connectionString: url!.href, options: "-c arena.web_id=" + next.unit.web });
  await assert.rejects(waitingWriter.query(write), { code: "55000" });
  await waitingWriter.end();
  assert.equal((await checkPublic(db, next.unit))?.target, undefined);
  assert.equal((await checkPublic(db, { ...next.unit, fileLocked: () => false }))?.target, undefined);
  assert.equal(await (await start()).step(), "rejected");
  // 새 소유자가 확인 중 사라지면 직전 소유자가 새 세대로 다시 확인한다.
  const before = await readRuntimeState(db);
  const stale = { requestId: before.deployment!.requestId, generation: before.generation,
    version: next.unit.version, web: next.unit.web };
  await next.stop();
  assert.equal(await a.step(), "recovering");
  await a.claim();
  assert.equal(await a.step(), "active");
  const lost = await start("b", next.unit.version);
  assert.equal(await lost.step(), "rejected");
  assert.equal((await checkPublic(db, a.unit))?.target, undefined);
  await lost.stop();
  assert.equal((await checkPublic(db, a.unit, stale))?.confirmed, false);
  const target = (await checkPublic(db, a.unit))!.target!;
  assert.equal(target.generation, before.generation + 1);
  for (const change of [{ generation: 0 }, { requestId: "stale" }, { version: "old" }, { web: "old" }]) {
    assert.equal((await checkPublic(db, a.unit, { ...target, ...change }))?.confirmed, false);
  }
  await a.store.advance();
  assert.equal(await raceCount(), 4);
  await a.stop();
  const restarted = await start("a", a.unit.version);
  await restarted.claim();
  assert.equal(await restarted.step(), "pending");
  assert.equal((await checkPublic(db, restarted.unit, target))?.confirmed, false);
  const age = (seconds: number) => oracle.query(
    "update runtime_deployment set public_started_at=now()-$1*interval '1s' where generation=$2",
    [seconds, target.generation]);
  await age(29);
  assert.equal((await checkPublic(db, restarted.unit))?.warn, false);
  await age(30);
  const attempts = await Promise.all([db, second.db].map(peer => checkPublic(peer, restarted.unit)));
  assert.equal(attempts.filter(r => r?.warn).length, 1);
  await restarted.store.advance();
  assert.equal(await raceCount(), 4);
  await confirm(restarted.unit);
  await Promise.all([restarted.store.advance(), createRaceStore(second.db, undefined, restarted.runner).advance()]);
  assert.equal(await raceCount(), 5);
  assert.deepEqual((await oracle.query(`select created_at >= public_confirmed_at as after,
    betting_ends_at-created_at=interval '60 seconds' as full_window
    from races cross join runtime_deployment where generation=$1 order by round_number desc limit 1`,
  [target.generation])).rows, [{ after: true, full_window: true }]);
  const open = await latest();
  assert.equal(open.status, "BETTING");
  await restarted.stop();
  const restored = await start();
  assert.equal(await restored.step(), "recovering");
  await restored.claim();
  assert.equal(await restored.step(), "active");
  await restored.store.advance();
  assert.deepEqual(await latest(), open);
  assert.equal(await raceCount(), 5);
  assert.equal((await oracle.query("select count(*)::int as n from point_ledger")).rows[0].n, 6);
});
