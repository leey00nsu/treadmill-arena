// From the project root, supply RUNTIME_TEST_IMAGE_A and RUNTIME_TEST_IMAGE_B
// (two already built local images, B includes management). For the Chrome
// checks set RUNTIME_TEST_PLAYWRIGHT to a resolvable playwright-core package.
// No application environment or registry access is needed.
import assert from "node:assert/strict";
import { fixture, failMigration, until } from "./verify-compose.mjs";
import { setTimeout as sleep } from "node:timers/promises";
import { latency, stream } from "./verify-stream.mjs";
import { accounts, seedRound, verifyBalances } from "./verify-accounts.mjs";
import { spectators } from "./verify-browser.mjs";
import { assets, board, failWeb, interrupt, readinessFaults, retention, shift } from "./verify-recovery.mjs";

const lab = await fixture();
const { rows, manage, compose, control } = lab;
const install = { requestId: "first", generation: 1, targetVersion: "a" };

async function initialize() {
  await lab.start();
  assert.deepEqual(await manage({ ...install, kind: "reserve" }), { migrated: false });
  await failMigration(lab);
  assert.deepEqual(await rows("select count(*)::int, to_regclass('public.races') from drizzle.__drizzle_migrations"), [[0, null]]);
  assert.deepEqual(await manage({ ...install, kind: "retry" }), { migrated: false });
  await compose("run", "--rm", "--no-deps", "--pull", "never", "-T", "migrate");
  assert.equal((await manage({ ...install, kind: "install" })).outcome, "applied");
  console.log("reserve → migration failure → retry → install");
  await lab.boot("a");
  assert.deepEqual(await rows("select count(*)::int from races"), [[0]]);
  assert.equal((await manage({ ...install, kind: "open", version: "a" })).outcome, "applied");
  await until("first round", async () => (await rows("select id from races")).length);
  assert.equal((await control()).state.phase, "ACTIVE");
  console.log("first round ACTIVE");
}

let ui, feed;
const current = async () => (await fetch(lab.proxy + "/api/races/current")).json();
const raceCount = async n => assert.deepEqual(await rows("select count(*)::int from races"), [[n]]);
const identity = generation => ({ generation, requestId: "request-" + generation,
  targetVersion: generation <= 6 ? "b" : "a" });
async function drain(generation) {
  const { requestId, targetVersion } = identity(generation);
  const cmd = { kind: "request", requestId, targetVersion, expectedGeneration: generation - 1,
    currentVersion: targetVersion === "b" ? "a" : "b" };
  assert.equal((await control(cmd)).outcome, "applied");
  assert.equal((await control(cmd)).outcome, "replay");
  await switching(generation, false);
}
async function switching(generation, ready) {
  assert.equal((await control({ kind: "switch", ...identity(generation) }, ready ? 200 : 202)).outcome,
    ready ? "applied" : "waiting");
}
async function cancel(generation) {
  assert.equal((await control({ kind: "cancel", ...identity(generation) })).outcome, "applied");
}
async function closeBets(seconds = 0) {
  await lab.db.query(`update races set created_at=now()-interval '60 seconds'-$1*interval '1 second',
    betting_ends_at=now()-$1*interval '1 second' where status='BETTING'`, [seconds]);
}

async function first(players, id) {
  const { A, B } = players;
  await latency(lab, () => A.bet(id, "milk-carton", 1));
  feed = await stream(lab.proxy, A.cookie);
  await feed.seats(1);
  ui = await spectators(lab, B);
  await feed.seats(1 + (ui?.count ?? 0));
  if (ui) await ui.placeBet();
  else await B.bet(id, "instant-noodle-cup", 10);
  await drain(2);
  await feed.wait("race", race => race.runtime.phase === "DRAINING");
  await ui?.notice("이번 경기 후 업데이트합니다.");
  await ui?.capture("notice");
  await cancel(2);
  await feed.wait("race", race => race.runtime.phase === "ACTIVE");
  await drain(3);
  await lab.db.query("update runtime_deployment set deadline_at=now() where generation=3");
  await until("expired", async () => (await control()).state.deployment.status === "EXPIRED");
  await closeBets();
  await feed.wait("race", race => race.status === "LOCKED");
  await drain(4);
  await cancel(4);
  const racing = await feed.wait("race", race => race.status === "RACING");
  await drain(5);
  const cheer = await A.cheer(id, "milk-carton", feed);
  console.log("race 1", racing.timing.endTick, "golden cheer broadcast");
  await sleep(500);
  return { cheer, racing };
}

async function blockCredit() {
  await lab.db.query(`create function reject_credit() returns trigger language plpgsql as $$
    begin raise exception 'injected credit failure'; end $$;
    create trigger reject_credit before insert on point_ledger for each row
      when (new.type in ('PAYOUT','REFUND')) execute function reject_credit();`);
}

async function releaseCredit(generation) {
  assert.deepEqual(await rows("select count(*)::int from bets where status='PENDING'"), [[1]]);
  await switching(generation, false);
  await lab.db.query("drop trigger reject_credit on point_ledger; drop function reject_credit()");
  await until("settlement", async () => !(await rows("select id from bets where status='PENDING'")).length);
  await switching(generation, true);
}

async function replace(race) {
  const original = await assets(lab, race);
  await lab.db.query(`insert into marquee_order(user_id,request_id,nickname,message,price,status,accepted_at)
    select 'Board',gen_random_uuid(),'관중',i::text,30,'WAITING',now() from generate_series(1,4) i order by i`);
  await until("marquee started", async () => (await rows("select remaining_ms from marquee_state"))[0][0]);
  await interrupt(lab, "runner");
  await interrupt(lab, "web");
  feed.close();
  feed = await stream(lab.proxy);
  await feed.seats(1 + (ui?.count ?? 0));
  assert.equal(feed.latest("race").raceId, race.raceId);
  assert.deepEqual(await assets(lab, await current()), original);
  await raceCount(1);
  await blockCredit();
  await cancel(5);
  await shift(lab, race.raceId, -2);
  await feed.wait("race", data => data.status === "RESULT");
  await drain(6);
  await feed.wait("race", data => data.status === "RESULT" && data.runtime.phase === "DRAINING");
  await ui?.notice("결과 안내 후 업데이트합니다.");
  await ui?.capture("result");
  await until("15s result", async () => (await rows("select now() >= finished_at + interval '15s' from races"))[0][0]);
  assert.equal((await current()).status, "RESULT");
  await ui?.notice("결과 안내 후 업데이트합니다.");
  await raceCount(1);
  await releaseCredit(6);
  await feed.wait("race", data => data.runtime.phase === "SWITCHING");
  await ui?.notice("경기장 업데이트 중");
  await compose("stop", "runner", "web");
  feed.close();
  const stopped = await board(lab);
  assert.ok(!stopped.active && stopped.ms > 0);
  await ui?.retry();
  await ui?.capture("transition");
  await lab.boot("b");
  const waiting = await board(lab);
  assert.equal(waiting.ms, stopped.ms);
  assert.deepEqual(waiting.queue, stopped.queue);
  console.log("switch paused", stopped.ms, waiting.ms, waiting.queue);
  await raceCount(1);
  const { instances } = await control();
  const open = { ...identity(6), kind: "activate", version: "b", instances };
  assert.equal((await control(open)).outcome, "applied");
  assert.equal((await control(open)).outcome, "replay");
  feed = await stream(lab.proxy);
  const second = await feed.wait("race", data => data.roundNumber === 2 && data.runtime.version === "b");
  await ui?.resumed();
  await feed.seats(1 + (ui?.count ?? 0));
  await ui?.close();
  ui = undefined;
  await feed.seats(1);
  await raceCount(2);
  assert.deepEqual(await assets(lab, race), original);
  console.log("generation 6: ACTIVE b, round 2, previous files preserved, seats reclaimed");
  return second;
}

async function rollback(generation, failed, permanent = false) {
  const target = identity(generation);
  feed.close();
  await compose("stop", "runner", "web");
  lab.select("a");
  if (failed === "migration") await failMigration(lab);
  else await failWeb(lab);
  const offline = async () => assert.equal((await fetch(lab.proxy + "/api/runtime/control")).status, 502);
  await offline();
  const op = { ...target, kind: "rollback", reason: "DEPLOY_FAILED" };
  assert.equal((await manage(op)).outcome, "applied");
  assert.equal((await manage(op)).outcome, "replay");
  await offline();
  const [[priorRounds]] = await rows("select count(*)::int from races");
  await raceCount(priorRounds);
  if (permanent) {
    lab.select("b");
    await failWeb(lab);
    assert.equal((await manage({ ...target, kind: "fail", reason: "ROLLBACK_FAILED", version: "b" })).outcome, "applied");
  }
  await lab.boot("b");
  await raceCount(priorRounds);
  if (permanent) return;
  const result = await manage({ ...target, kind: "open", version: "b" });
  assert.equal(result.outcome, "applied");
  assert.equal(result.state.generation, generation);
  assert.equal(result.state.deployment.status, "ROLLED_BACK");
  assert.equal((await control({ kind: "switch", ...identity(6) }, 409)).outcome, "conflict");
  await until("one new round", async () => (await current()).roundNumber === priorRounds + 1);
  await raceCount(priorRounds + 1);
  console.log(failed, "failed → independent rollback b, generation", generation, "round", priorRounds + 1);
}

async function recovery(second, players) {
  await closeBets();
  const racing = await feed.wait("race", data => data.status === "RACING");
  assert.equal(racing.raceId, second.raceId);
  const secondFiles = await assets(lab, racing);
  await drain(7);
  await shift(lab, second.raceId, 1);
  await feed.wait("race", data => data.status === "RESULT");
  await switching(7, false); // no pending bets, only the display deadline blocks
  await shift(lab, second.raceId, 16);
  await switching(7, true);
  await rollback(7, "migration");
  assert.deepEqual(await assets(lab, racing), secondFiles);
  assert.deepEqual(await rows("select sum(total_wins)::int from racers"), [[2]]);
  await readinessFaults(lab);
  feed = await stream(lab.proxy, players.C.cookie);
  const { raceId, entries } = feed.latest("race");
  await players.C.bet(raceId, entries[0].racerId, 10);
  await drain(8);
  await blockCredit();
  await closeBets(16);
  await feed.wait("race", data => data.status === "CANCELLED");
  await switching(8, false);
  await players.C.cheer(raceId, entries[0].racerId, feed, true);
  await lab.db.query("update races set cancelled_at=now()-interval '16s' where id=$1", [raceId]);
  await sleep(1500);
  await releaseCredit(8);
  await rollback(8, "web");
  feed = await stream(lab.proxy);
  const final = feed.latest("race");
  await drain(9);
  await closeBets(16);
  await feed.wait("race", data => data.status === "CANCELLED");
  await lab.db.query("update races set cancelled_at=now()-interval '16s' where id=$1", [final.raceId]);
  await switching(9, true);
  await rollback(9, "web", true);
  // Even a stale, future-dated BETTING row must not bypass a failed deployment.
  // This is the last fixture round, with no bets, publication or settlement.
  await lab.db.query(`update races set status='BETTING',cancel_reason=null,cancelled_at=null,
    created_at=now(),betting_ends_at=now()+interval '60s',betting_closed_at=null
    where id=$1 and status='CANCELLED' and attempt=0`, [final.raceId]);
  assert.deepEqual(await rows("select status,betting_ends_at>now() from races where id=$1", [final.raceId]),
    [["BETTING", true]]);
  await players.C.bet(final.raceId, final.entries[0].racerId, 5, true);
  await sleep(1200);
  await raceCount(4);
  assert.deepEqual(await rows("select count(*)::int from bets where race_id=$1", [final.raceId]), [[0]]);
  assert.equal((await current()).runtime.phase, "SWITCHING");
  assert.deepEqual(await rows("select generation,status,reason from runtime_deployment order by generation"), [
    [1, "SUCCEEDED", null], [2, "CANCELLED", "CANCELLED"], [3, "EXPIRED", "DRAIN_TIMEOUT"],
    [4, "CANCELLED", "CANCELLED"], [5, "CANCELLED", "CANCELLED"], [6, "SUCCEEDED", null],
    [7, "ROLLED_BACK", null], [8, "ROLLED_BACK", null], [9, "FAILED", "ROLLBACK_FAILED"],
  ]);
  console.log("generation 9: ROLLBACK_FAILED → SWITCHING, bet rejected, zero new bets");
  return racing;
}

try {
  await initialize();
  const history = () => rows("select hash,created_at from drizzle.__drizzle_migrations order by id");
  const initial = await history();
  assert.ok(initial.length);
  const [[id]] = await rows("select id from races");
  await seedRound(lab, id);
  const players = await accounts(lab);
  const { cheer, racing } = await first(players, id);
  const second = await replace(racing);
  const last = await recovery(second, players);
  await verifyBalances(lab, players, id, cheer);
  await retention(lab, racing, last);
  assert.deepEqual(await history(), initial);
  console.log(initial.length, "migration records unchanged");
} finally {
  try {
    feed?.close();
    await ui?.close();
  } finally {
    await lab.close();
  }
}
