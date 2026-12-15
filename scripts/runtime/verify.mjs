// 별도 로컬 이미지 두 개와 postgres:17-alpine이 필요하다. 실제 프록시와 부하 검사는 별도다.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { fixture, failMigration, until } from "./verify-direct.mjs";
import { latency, stream, switching } from "./verify-stream.mjs";
import { accounts, fixtureWinner, seedRound, verifyBalances } from "./verify-accounts.mjs";
import { blockedWrites, delayPublic, opened, owner } from "./verify-public.mjs";
import { lostBets } from "./verify-bets.mjs";
import { spectators } from "./verify-browser.mjs";
import { assets, board, retention, shift } from "./verify-recovery.mjs";

const lab = fixture();
const { rows, docker } = lab;
let feed, ui;
const count = async n => assert.deepEqual(await rows("select count(*)::int from races"), [[n]]);
const status = async () => (await rows(`select status from runtime_state join runtime_deployment using(request_id)`))[0][0];
const wait = value => until(value, async () => await status() === value);
const signals = () => rows("select role,instance_id,version from runtime_signal order by role");
const current = async () => {
  const response = await fetch(lab.proxy + "/api/races/current", { signal: AbortSignal.timeout(4500) });
  assert.equal(response.status, 200);
  return response.json();
};
const settled = () => rows(`select id, status, finished_at, cancelled_at,
  (select jsonb_agg(b order by b.id) from bets b where b.race_id=races.id)
  from races where status in ('FINISHED','CANCELLED') order by round_number`);
const ledger = () => rows("select id,type,amount,balance_after,reference_id from point_ledger order by id");
const ready = app => fetch(app.origin + "/api/runtime/ready", { signal: AbortSignal.timeout(5000) });
const closeBets = (seconds = 0) => lab.db.query(`update races set created_at=now()-interval '60 seconds'-$1*interval '1 second',
  betting_ends_at=now()-$1*interval '1 second' where status='BETTING'`, [seconds]);

async function compare(round, cookie, ended) {
  feed?.close();
  feed = await stream(lab.proxy, cookie);
  const state = await feed.wait("race", race => race.roundNumber === round);
  const snapshot = await current();
  const [[id, number, deadline]] = await rows("select id, round_number::int, betting_ends_at from races order by round_number desc limit 1");
  const active = await (await ready(lab.app)).json();
  assert.equal(active.publicPending, false);
  for (const item of [state, snapshot]) {
    assert.deepEqual([item.raceId, item.roundNumber, item.runtime.version, item.bettingEndsAt, item.bettingOpen],
      [id, number, active.version, deadline.toISOString(), true]);
  }
  if (ended) {
    const gap = feed.all("race").find(f => f.data === state).at - ended;
    console.log("SSE EOF → matching race ms", Math.round(gap), "first sample remaining ms", deadline - Date.parse(state.serverTime));
    assert.ok(gap > 0 && gap < 90000);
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
async function handoffTiming(id) {
  const [[end, switched, elapsed]] = await rows(`select coalesce(finished_at,cancelled_at), switching_at,
    extract(epoch from switching_at-coalesce(finished_at,cancelled_at))::float8
    from runtime_state join runtime_deployment using(request_id) cross join races where races.id=$1`, [id]);
  assert.ok(elapsed >= 15);
  console.log("서버 결과·취소 → 인계", { end, switched, elapsed });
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
  await opened(lab, 1, first.generation);
  const roundFixture = await seedRound(lab, id);
  const pick = fixtureWinner(roundFixture);
  await failMigration(lab);
  assert.deepEqual(await history(), initial);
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
  await latency(lab, () => players.A.bet(id, pick, 1));
  feed = await stream(lab.proxy, players.A.cookie);
  ui = await spectators(lab, players.B);
  await feed.seats(1 + (ui?.viewers ?? 0));
  if (ui) await ui.placeBet();
  else await players.B.bet(id, "instant-noodle-cup", 10);
  const same = await candidate("a");
  await feed.wait("race", race => race.runtime.phase === "DRAINING");
  await ui?.notice("이번 경기 후 업데이트합니다.");
  await ui?.capture("notice");
  await closeBets();
  await feed.wait("race", race => race.status === "LOCKED");
  const racing = await feed.wait("race", race => race.status === "RACING");
  const cheer = await players.A.cheer(id, pick, feed);
  const files = await assets(lab, racing);
  await blockCredit();
  await shift(lab, id, 1);
  await feed.wait("race", race => race.status === "RESULT");
  await ui?.notice("결과 안내 후 업데이트합니다.");
  await ui?.capture("result");
  await until("결과 15초", async () => (await rows("select now() >= finished_at + interval '15s' from races"))[0][0]);
  await count(1);
  await sleep(1500);
  await releaseCredit();
  lab.blocked = true;
  const { active: second, ended } = await switching(lab, feed, same);
  assert.ok(first.buildId);
  assert.equal(second.buildId, first.buildId);
  assert.equal(second.version.split(".")[1], first.version.split(".")[1]);
  await handoffTiming(id);
  assert.notEqual(first.version, second.version);
  assert.equal((await ready(a)).status, 503);
  assert.ok(!feed.live());
  assert.equal(second.publicPending, true);
  const check = await lab.exec("10001", "node", "-e",
    "fetch('http://127.0.0.1:3000/api/runtime/ready/traffic').then(r=>console.log(r.status))");
  assert.equal(check, "200");
  await blockedWrites(lab, [a, same], players.A, id, feed.latest("audience-self").proof);
  const views = () => rows("select user_id,source_id from achievement_activity where kind='view' order by id");
  const beforeWaiting = await views();
  await ui?.displayed();
  await ui?.arrivals();
  await ui?.suspend();
  await docker("stop", "-t", "15", a.id);
  await delayPublic(lab, same, second.generation);
  await ui?.retry();
  assert.deepEqual(await views(), beforeWaiting);
  lab.blocked = false;
  await opened(lab, 2, second.generation);
  await compare(2, undefined, ended);
  await ui?.resumed(feed, false);
  await ui?.close();
  ui = undefined;

  // Repeat without the injected delay, this time crossing a build boundary.
  ui = await spectators(lab, players.B);
  await feed.seats(1 + (ui?.viewers ?? 0));
  const b = await candidate();
  await ui?.notice("이번 경기 후 업데이트합니다.");
  await closeBets(16);
  const cancelled = await feed.wait("race", race => race.status === "CANCELLED");
  await ui?.notice("결과 안내 후 업데이트합니다.");
  const changed = await switching(lab, feed, b);
  assert.notEqual(changed.active.version.split(".")[1], first.version.split(".")[1]);
  await handoffTiming(cancelled.raceId);
  await ui?.displayed(true);
  await docker("stop", "-t", "15", same.id);
  await opened(lab, 3, changed.active.generation);
  const round = await compare(3, undefined, changed.ended);
  await ui?.resumed(feed, true);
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
  ui = await spectators(lab, players.B);
  feed = await stream(lab.proxy);
  await feed.seats(1 + (ui?.viewers ?? 0));
  const before = await ledger();
  const killedAt = performance.now();
  await docker("kill", b.id);
  const restored = await lab.boot("a");
  const recovery = await lab.serve(restored);
  const reroutedAt = performance.now();
  console.log("SIGKILL → A routing ms", Math.round(reroutedAt - killedAt));
  await until("공개 경로 복구", async () => !(await (await ready(restored)).json()).publicPending);
  assert.equal(recovery.version.split(".")[1], first.version.split(".")[1]);
  assert.equal((await compare(3)).raceId, round.raceId);
  await owner(lab, recovery);
  await ui?.resumed(feed, true, { start: killedAt, end: reroutedAt });
  await ui?.close();
  ui = undefined;
  assert.deepEqual(await ledger(), before);
  assert.deepEqual(await assets(lab, racing), files);

  await lab.exec("1000", "chmod", "0555", "/data/replays");
  try {
    await until("볼륨 쓰기 실패", async () => (await ready(restored)).status === 503);
  } finally {
    await lab.exec("1000", "chmod", "0755", "/data/replays");
  }
  await lab.serve(restored);
  const paidBeforePause = await ledger();
  await docker("pause", lab.dbHost);
  try {
    const [health, write] = await Promise.all([
      ready(restored),
      fetch(restored.origin + "/api/wallet/daily", {
        method: "POST", headers: { cookie: players.A.cookie, origin: lab.proxy,
          "content-type": "application/json", "x-wallet-scope": players.A.scope },
        body: JSON.stringify({ date: new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10) }),
        signal: AbortSignal.timeout(5000),
      }),
    ]);
    assert.equal(health.status, 503);
    assert.equal(write.status, 503);
  } finally {
    await docker("unpause", lab.dbHost);
  }
  await lab.restart(restored);
  assert.deepEqual(await ledger(), paidBeforePause);
  assert.equal((await compare(3)).raceId, round.raceId);
  ui = await spectators(lab, players.B);
  await feed.seats(1 + (ui?.viewers ?? 0));
  await closeBets();
  const last = await feed.wait("race", race => race.status === "RACING");
  await shift(lab, last.raceId, 1);
  await feed.wait("race", race => race.status === "RESULT");
  const interrupted = await candidate();
  const previousResults = await settled();
  const previousPaid = await ledger();
  await wait("SWITCHING");
  await docker("kill", interrupted.id);
  await wait("ROLLED_BACK");
  const rollback = await lab.serve(restored);
  assert.equal(rollback.version, recovery.version);
  await opened(lab, 4, rollback.generation);
  await owner(lab, rollback);
  assert.deepEqual(await settled(), previousResults);
  assert.deepEqual(await ledger(), previousPaid);
  const fourth = await compare(4, players.C.cookie);
  await ui?.resumed(feed, false);
  await ui?.close();
  await players.C.bet(fourth.raceId, fourth.entries[0].racerId, 10);
  ui = await spectators(lab, players.B);
  await feed.seats(1 + (ui?.viewers ?? 0));
  const final = await candidate();
  await blockCredit();
  await closeBets(16);
  await feed.wait("race", race => race.status === "CANCELLED");
  await players.C.cheer(fourth.raceId, fourth.entries[0].racerId, feed, true);
  await ui?.notice("결과 안내 후 업데이트합니다.");
  await until("취소 15초", async () => (await rows("select now() >= cancelled_at + interval '15s' from races where id=$1", [fourth.raceId]))[0][0]);
  await sleep(1500);
  await releaseCredit();
  lab.blocked = true;
  const { active: pending } = await switching(lab, feed, final);
  await handoffTiming(fourth.raceId);
  assert.equal(pending.publicPending, true);
  await ui?.displayed(true);
  const beforeLoss = await settled();
  await count(4);
  await until("업적 처리", async () => !(await rows("select id from achievement_activity where processed_at is null")).length);
  await verifyBalances(lab, players, id, cheer, roundFixture);
  assert.deepEqual(await history(), initial);
  assert.deepEqual(await rows("select status from runtime_deployment order by generation"), [
    ["SUCCEEDED"], ["CANCELLED"], ["EXPIRED"], ["SUCCEEDED"], ["SUCCEEDED"], ["SUCCEEDED"], ["ROLLED_BACK"], ["SUCCEEDED"],
  ]);
  const paid = await ledger();
  await signalChild(1000, "SIGSTOP");
  // Keep the proxy pinned to B through actual loss. Normal handoffs and
  // pending heartbeats before B loses readiness must still return 200.
  const unavailableAt = await until("B runner unavailable", async () => {
    const sent = performance.now();
    const response = await ready(final);
    if (response.ok) return false;
    assert.equal(response.status, 503);
    assert.equal((await response.json()).status, "runner_unavailable");
    return sent;
  });
  assert.notEqual(await docker("wait", final.id), "0");
  const resumed = await lab.serve(restored);
  const restoredAt = performance.now();
  console.log("runner unavailable → A routing ms", Math.round(restoredAt - unavailableAt));
  assert.equal(resumed.generation, pending.generation + 1);
  assert.equal(resumed.publicPending, true);
  const attempts = lab.probes;
  await until("원복 세대 공개 확인 재시도", () => lab.probes > attempts + 3);
  await count(4);
  await blockedWrites(lab, [restored], players.C, fourth.raceId, feed.latest("audience-self").proof);
  lab.blocked = false;
  assert.equal(resumed.version, recovery.version);
  await opened(lab, 5, resumed.generation);
  await owner(lab, resumed);
  await compare(5);
  await ui?.resumed(feed, false, { start: unavailableAt, end: restoredAt });
  await ui?.close();
  ui = undefined;
  assert.deepEqual(await settled(), beforeLoss);
  assert.deepEqual(await ledger(), paid);
  await retention(lab, racing, last);
  const [[date]] = await rows("select (now() at time zone 'Asia/Seoul')::date::text");
  const daily = await fetch(lab.proxy + "/api/wallet/daily", { method: "POST",
    headers: { origin: lab.proxy, cookie: players.C.cookie, "x-wallet-scope": players.C.scope,
      "content-type": "application/json" }, body: JSON.stringify({ date }) });
  assert.equal(daily.status, 200);
  assert.equal((await daily.json()).status, "claimed");
  console.log("활성 실행기 정지 후 원복 세대의 재확인, 원장 일치와 쓰기 재개");
  await lostBets(lab, players, closeBets);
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
