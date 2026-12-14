// 별도 로컬 이미지 두 개와 postgres:17-alpine이 필요하다. 실제 프록시와 부하 검사는 별도다.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { fixture, failMigration, until } from "./verify-direct.mjs";
import { latency, stream } from "./verify-stream.mjs";
import { accounts, seedRound, verifyBalances } from "./verify-accounts.mjs";
import { spectators } from "./verify-browser.mjs";
import { assets, board, retention, shift } from "./verify-recovery.mjs";

const lab = fixture();
const { rows, docker } = lab;
let feed, ui;
const count = async n => assert.deepEqual(await rows("select count(*)::int from races"), [[n]]);
const status = async () => (await rows(`select status from runtime_state join runtime_deployment using(request_id)`))[0][0];
const wait = value => until(value, async () => await status() === value);
const signals = () => rows("select role,instance_id,version from runtime_signal order by role");
const current = async () => (await fetch(lab.proxy + "/api/races/current")).json();
const ledger = () => rows("select id,type,amount,balance_after,reference_id from point_ledger order by id");
const ready = app => fetch(app.origin + "/api/runtime/ready", { signal: AbortSignal.timeout(5000) });
const closeBets = (seconds = 0) => lab.db.query(`update races set created_at=now()-interval '60 seconds'-$1*interval '1 second',
  betting_ends_at=now()-$1*interval '1 second' where status='BETTING'`, [seconds]);

async function compare(round, cookie) {
  feed?.close();
  feed = await stream(lab.proxy, cookie);
  const state = await feed.wait("race", race => race.roundNumber === round);
  const snapshot = await current();
  const [[id, number]] = await rows("select id, round_number::int from races order by round_number desc limit 1");
  for (const item of [state, snapshot]) {
    assert.deepEqual([item.raceId, item.roundNumber, item.runtime.version],
      [id, number, (await (await ready(lab.app)).json()).version]);
  }
  await count(round);
  return state;
}

async function candidate(image = "b") {
  const before = await signals();
  const candidate = await lab.boot(image);
  await wait("DRAINING");
  assert.deepEqual(await signals(), before);
  assert.equal((await ready(lab.app)).status, 200);
  const response = await ready(candidate);
  assert.equal(response.status, 503);
  const { version, active } = await response.json();
  assert.equal(active, false);
  assert.notEqual(version, before[0][2]);
  const [[target, budget]] = await rows(`select target_version,extract(epoch from deadline_at-requested_at)::int
    from runtime_state join runtime_deployment using(request_id)`);
  assert.deepEqual([version, budget], [target, 300]);
  for (const path of ["/", "/api/races/current", "/api/races/events"]) {
    const blocked = await fetch(candidate.origin + path, { signal: AbortSignal.timeout(4000) });
    assert.equal(blocked.status, 503);
  }
  return candidate;
}

async function blockCredit() {
  await lab.db.query(`create function reject_credit() returns trigger language plpgsql as $$
    begin raise exception 'injected credit failure'; end $$;
    create trigger reject_credit before insert on point_ledger for each row
      when (new.type in ('PAYOUT','REFUND')) execute function reject_credit();`);
}
async function releaseCredit() {
  await until("미정산 한 건", async () => (await rows("select id from bets where status='PENDING'")).length === 1);
  assert.equal(await status(), "DRAINING");
  await lab.db.query("drop trigger reject_credit on point_ledger; drop function reject_credit()");
}
async function signalChild(uid, signal) {
  await lab.exec("0", "node", "-e", `
    const fs = require("node:fs");
    const child = fs.readdirSync("/proc").find(p => /^[0-9]+$/.test(p) &&
      fs.statSync("/proc/" + p).uid === ${uid} && +p !== 1);
    if (!child) process.exit(1);
    process.kill(+child, "${signal}");
  `);
}
async function restartChild(app, uid) {
  const before = await signals();
  const state = await current();
  await signalChild(uid, "SIGKILL");
  assert.notEqual(await docker("wait", app.id), "0");
  assert.equal((await lab.restart(app)).version, state.runtime.version);
  assert.notEqual((await signals())[0][1], before[0][1]);
  assert.equal((await current()).raceId, state.raceId);
}

async function verify() {
  await lab.start();
  await failMigration(lab);
  assert.deepEqual(await rows("select to_regclass('public.races')"), [[null]]);
  const a = await lab.boot("a");
  const first = await lab.serve(a);
  const history = () => rows("select hash,created_at from drizzle.__drizzle_migrations order by id");
  const initial = await history();
  assert.ok(initial.length);
  const [[id]] = await until("첫 경기", async () => {
    const r = await rows("select id from races");
    return r.length && r;
  });
  await seedRound(lab, id);
  await assert.rejects(lab.exec("10001", "touch", "/data/replays/web"));
  await lab.exec("1000", "touch", "/data/replays/writer");
  await lab.exec("10001", "cat", "/data/replays/writer");
  await lab.rejectBuild();
  assert.equal((await lab.serve(a)).generation, first.generation);
  for (const setting of [true, "BETTER_AUTH_SECRET=" + " ".repeat(32), "BETTER_AUTH_URL=http://example.org"]) {
    const broken = await lab.boot("b", setting);
    assert.notEqual(await docker("wait", broken.id), "0");
  }
  assert.equal((await lab.serve(a)).generation, first.generation);
  const killed = await candidate("a");
  assert.equal((await (await ready(killed)).json()).version.split(".")[1], first.version.split(".")[1]);
  const rejected = await lab.boot("b");
  assert.notEqual(await docker("wait", rejected.id), "0");
  await docker("kill", killed.id);
  await wait("CANCELLED");
  await docker("start", rejected.id);
  assert.notEqual(await docker("wait", rejected.id), "0");
  assert.equal(await status(), "CANCELLED");
  const expired = await candidate();
  await lab.db.query("update runtime_deployment set deadline_at=now() where status='DRAINING'");
  await wait("EXPIRED");
  assert.notEqual(await docker("wait", expired.id), "0");
  await docker("start", expired.id);
  assert.notEqual(await docker("wait", expired.id), "0");
  assert.equal(await status(), "EXPIRED");
  await compare(1);
  feed.close();

  const players = await accounts(lab);
  await latency(lab, () => players.A.bet(id, "milk-carton", 1));
  feed = await stream(lab.proxy, players.A.cookie);
  ui = await spectators(lab, players.B);
  await feed.seats(1 + (ui?.count ?? 0));
  if (ui) await ui.placeBet();
  else await players.B.bet(id, "instant-noodle-cup", 10);
  const b = await candidate();
  await feed.wait("race", race => race.runtime.phase === "DRAINING");
  await ui?.notice("이번 경기 후 업데이트합니다.");
  await ui?.capture("notice");
  await closeBets();
  await feed.wait("race", race => race.status === "LOCKED");
  const racing = await feed.wait("race", race => race.status === "RACING");
  const cheer = await players.A.cheer(id, "milk-carton", feed);
  const files = await assets(lab, racing);
  await blockCredit();
  await shift(lab, id, 1);
  await feed.wait("race", race => race.status === "RESULT");
  await ui?.notice("결과 안내 후 업데이트합니다.");
  await ui?.capture("result");
  await until("결과 15초", async () => (await rows("select now() >= finished_at + interval '15s' from races"))[0][0]);
  await count(1);
  await releaseCredit();
  await feed.wait("race", data => data.runtime.phase === "SWITCHING");
  const second = await lab.serve(b);
  assert.notEqual(first.version, second.version);
  assert.equal((await ready(a)).status, 503);
  assert.ok(feed.live());
  await docker("stop", "-t", "15", a.id);
  await until("기존 SSE 종료", () => !feed.live());
  const round = await compare(2);
  await ui?.resumed();
  await ui?.close();
  ui = undefined;
  assert.deepEqual(await assets(lab, racing), files);
  await lab.db.query(`insert into marquee_order(user_id,request_id,nickname,message,price,status,accepted_at)
    select 'Board',gen_random_uuid(),'관중',i::text,30,'WAITING',now() from generate_series(1,4) i order by i`);
  const started = await until("전광판 송출", async () => {
    const now = await board(lab);
    return now.active && now.ms > 0 && now.queue[0] === "1:ACTIVE" && now;
  });
  await restartChild(b, 1000);
  await restartChild(b, 10001);
  assert.deepEqual((await board(lab)).queue, started.queue);
  const before = await ledger();
  await docker("kill", b.id);
  const restored = await lab.boot("a");
  const recovery = await lab.serve(restored);
  assert.equal(recovery.version.split(".")[1], first.version.split(".")[1]);
  assert.equal((await compare(2)).raceId, round.raceId);
  assert.deepEqual(await ledger(), before);
  assert.deepEqual(await assets(lab, racing), files);

  await lab.exec("1000", "chmod", "0555", "/data/replays");
  try {
    await until("볼륨 쓰기 실패", async () => (await ready(restored)).status === 503);
  } finally {
    await lab.exec("1000", "chmod", "0755", "/data/replays");
  }
  await lab.serve(restored);
  await docker("pause", lab.dbHost);
  try {
    assert.equal((await ready(restored)).status, 503);
  } finally {
    await docker("unpause", lab.dbHost);
  }
  await lab.restart(restored);
  assert.equal((await compare(2)).raceId, round.raceId);
  await closeBets();
  const last = await feed.wait("race", race => race.status === "RACING");
  await shift(lab, last.raceId, 1);
  await feed.wait("race", race => race.status === "RESULT");
  const interrupted = await candidate();
  await shift(lab, last.raceId, 16);
  await wait("SWITCHING");
  await docker("kill", interrupted.id);
  await wait("ROLLED_BACK");
  await lab.serve(restored);
  await until("세 번째 경기", async () => (await current()).roundNumber === 3);
  const third = await compare(3, players.C.cookie);
  await players.C.bet(third.raceId, third.entries[0].racerId, 10);
  const final = await candidate();
  await blockCredit();
  await closeBets(16);
  await feed.wait("race", race => race.status === "CANCELLED");
  await players.C.cheer(third.raceId, third.entries[0].racerId, feed, true);
  await lab.db.query("update races set cancelled_at=now()-interval '16 seconds' where id=$1", [third.raceId]);
  await sleep(1500);
  await releaseCredit();
  await lab.serve(final);
  const fourth = await compare(4);
  await until("업적 처리", async () => !(await rows("select id from achievement_activity where processed_at is null")).length);
  await verifyBalances(lab, players, id, cheer);
  await retention(lab, racing, last);
  assert.deepEqual(await history(), initial);
  assert.deepEqual(await rows("select status from runtime_deployment order by generation"), [
    ["SUCCEEDED"], ["CANCELLED"], ["EXPIRED"], ["SUCCEEDED"], ["SUCCEEDED"], ["ROLLED_BACK"], ["SUCCEEDED"],
  ]);
  const paid = await ledger();
  await signalChild(1000, "SIGSTOP");
  assert.notEqual(await docker("wait", final.id), "0");
  await lab.serve(restored);
  assert.equal((await compare(4)).raceId, fourth.raceId);
  assert.deepEqual(await ledger(), paid);
  console.log("활성 실행기 정지 후 이전 버전의 동일 경기 복구 및 원장 일치");
  console.log("직접 빌드 인계·복구, SSE, 원장, 재생 파일 검증 완료");
}

try {
  await verify();
} finally {
  try {
    feed?.close();
    await ui?.close();
  } finally {
    await lab.close();
  }
}
