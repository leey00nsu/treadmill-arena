import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { GET as achievements, POST as change } from "../src/app/api/admin/achievements/route";
import { GET as logs } from "../src/app/api/admin/logs/route";
import { GET as overview } from "../src/app/api/admin/overview/route";
import { GET as points, POST as adjust } from "../src/app/api/admin/points/route";
import { GET as retention } from "../src/app/api/admin/retention/route";
import { GET as users } from "../src/app/api/admin/users/route";
import { GET as wallet } from "../src/app/api/wallet/route";
import type { AdminAchievements, AdminAchievementReceipt, AdminLogs, AdminOverview, AdminPointReceipt, AdminPoints, AdminRetention } from "../src/entities/admin/types";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { audienceLogin } from "../src/app/api/races/events/observer";
import { raceFeed } from "../src/features/race-lifecycle/current.server";
import { getAuth } from "../src/shared/auth/server";
import { racers } from "../src/shared/db/schema";

const url = URL.parse(process.env.ADMIN_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/admin_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href ||
    process.env.ADMIN_TEST_DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback admin_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const origin = "http://localhost:3000";
const adminEmail = "private-email@example.invalid";
const routes = { achievements, logs, overview, points, retention, users };
const markers = ["private-", "@example.invalid", "192.0.2.123"];
let admin: Headers, ordinary: Headers;

before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000);
  Object.assign(process.env, {
    BETTER_AUTH_SECRET: "private-test-only-admin-integration-key-" + randomUUID(),
    BETTER_AUTH_URL: origin, ADMIN_EMAILS: adminEmail, GOOGLE_CLIENT_ID: "private-client", GOOGLE_CLIENT_SECRET: "private-config",
  });
  await oracle.query(`insert into "user"(id,name,email,email_verified,role,points,image) values
    ('operator','private-name',$1,true,'admin',12,'private-photo'),
    ('member','private-member','private-member@example.invalid',true,'user',173,'private-url');
  `, [adminEmail]);
  await oracle.query(`insert into player_profile(user_id,nickname) values('operator','Captain'),('member','Runner')`);
  const auth = betterAuth({ ...getAuth()!.options, plugins: [testUtils()] });
  const { test: fixture } = await auth.$context;
  const login = async (userId: string) => {
    const result = await fixture.login({ userId });
    markers.push(result.token, result.session.id);
    return result.headers;
  };
  admin = await login("operator");
  ordinary = await login("member");
  await oracle.query(`update session set ip_address='192.0.2.123',user_agent='private-agent';
    insert into point_ledger(user_id,type,amount,balance_after,reference_id,description)
      values('member','DAILY',173,173,'private-reference','private-description');
    insert into marquee_order(user_id,request_id,nickname,message,price,status,accepted_at)
      values('member',gen_random_uuid(),'private-source-name','private-message',30,'WAITING',now());
    insert into operation_event(kind,code) values('DB_RETRY','SETTLEMENT')`);
});
after(async () => { await oracle.end(); });

async function get(path: keyof typeof routes, params = "", headers = admin, status = 200) {
  const response = await routes[path](new Request(origin + "/api/admin/" + path + "?" + params, { headers }));
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.status, status, path + " " + params);
  const raw = await response.text();
  for (const marker of markers) assert.ok(!raw.includes(marker), "private field in " + path);
  return JSON.parse(raw);
}

function writeRequest(path: "points" | "achievements", body: unknown, login: Headers, from: string | null) {
  const headers = new Headers(login);
  if (from === null) headers.delete("origin");
  else headers.set("origin", from);
  headers.set("content-type", "application/json");
  return new Request(origin + "/api/admin/" + path, { method: "POST", headers, body: JSON.stringify(body) });
}

function pointRequest(body: unknown, login = admin, from: string | null = origin) {
  return writeRequest("points", body, login, from);
}

function toggle(body: unknown, status = 200, login = admin, from: string | null = origin) {
  return post(writeRequest("achievements", body, login, from), status, change);
}

async function post(request: Request, status = 200, handler = adjust) {
  const response = await handler(request);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.status, status);
  const raw = await response.text();
  for (const marker of markers) assert.ok(!raw.includes(marker), "private field in admin write");
  return JSON.parse(raw);
}

const credit = () => ({
  targetId: "member", requestId: randomUUID(), reason: "  운영 확인용 사유  ",
  direction: "credit", amount: 27, expectedPoints: 173,
});

async function memberState() {
  return (await oracle.query(`select points,
    (select count(*)::int from point_ledger where user_id='member') ledger,
    (select count(*)::int from admin_action where target_id='member') actions
    from "user" where id='member'`)).rows[0];
}

test("게스트·일반·동일 세션의 목록 제외와 DB 권한 회수 시 입력 검증보다 먼저 같은 404", async () => {
  const denied = async (headers: Headers) => {
    assert.deepEqual(await toggle(null, 404, headers, null), { code: "NOT_FOUND" });
    assert.deepEqual(await get("achievements", "userId=member", headers, 404), { code: "NOT_FOUND" });
    assert.deepEqual(await post(pointRequest(credit(), headers), 404), { code: "NOT_FOUND" });
    assert.deepEqual(await post(pointRequest(null, headers, null), 404), { code: "NOT_FOUND" });
    for (const path of Object.keys(routes) as (keyof typeof routes)[]) {
      assert.deepEqual(await get(path, "invalid=1", headers, 404), { code: "NOT_FOUND" });
      assert.deepEqual(await get(path, "", headers, 404), { code: "NOT_FOUND" });
    }
  };
  await denied(new Headers());
  await denied(ordinary);
  await get("users");
  try {
    process.env.ADMIN_EMAILS = "";
    await denied(admin);
    process.env.ADMIN_EMAILS = adminEmail;
    await oracle.query(`update "user" set role='user' where id='operator'`);
    await denied(admin);
  } finally {
    process.env.ADMIN_EMAILS = adminEmail;
    await oracle.query(`update "user" set role='admin' where id='operator'`);
  }
  await get("users");
  assert.deepEqual(await memberState(), { points: 173, ledger: 1, actions: 0 });
});

test("저장량은 미측정과 실패·이전 집계를 구별하고 허용한 숫자만 읽는다", async () => {
  assert.deepEqual(await get("retention"), { races: null, replays: null });
  await get("retention", "delete=1", admin, 400);
  const metrics = { bytes: 4294967297, eligible: 0, protected: { recent: 2, reference: 1, unsafe: 3 } };
  const { rows: [row] } = await oracle.query(`insert into retention_status
    (job,attempted_at,succeeded_at,failed_at,processed,failures,measured_at,metrics) values
    ('replays',now(),now()-interval '1 day',now(),2,1,now()-interval '1 day',$1),
    ('races',now(),null,now(),0,1,null,null) returning attempted_at,measured_at`,
  [{ ...metrics, path: "private-path", protected: { ...metrics.protected, raw: "private-body" } }]);
  const state = async () => (await oracle.query(`
    select (select array_agg(xmin order by job) from retention_status) jobs,
      (select array_agg(xmin order by id) from session) sessions,
      (select array_agg(xmin order by id) from "user") users,
      (select count(*) from operation_event) events,
      (select count(*) from admin_action) actions`)).rows;
  const before = await state();
  const attemptedAt = row.attempted_at.toISOString();
  const measuredAt = row.measured_at.toISOString();
  const expected: AdminRetention = {
    races: { attemptedAt, succeededAt: null, failedAt: attemptedAt, failures: 1, processed: 0, measurement: null },
    replays: {
      attemptedAt, succeededAt: measuredAt, failedAt: attemptedAt, failures: 1, processed: 2,
      measurement: { measuredAt, stale: true, metrics },
    },
  };
  assert.deepEqual(await get("retention"), expected);
  assert.deepEqual(await get("retention"), expected);
  assert.deepEqual(await state(), before);
  await oracle.query(`update retention_status set metrics=metrics - 'bytes' where job='replays'`);
  assert.deepEqual(await get("retention", "", admin, 503), { code: "ADMIN_UNAVAILABLE" });
  await oracle.query("delete from retention_status");
});

test("닉네임·고유 ID로 같은 대상과 실제 잔액을 조회하고 원문·세션·내부 오류를 제외한다", async t => {
  const expected = { items: [{ userId: "member", nickname: "Runner", points: 173 }], hasMore: false };
  for (const params of ["q=unn", "q=member", "userId=member"]) assert.deepEqual(await get("users", params), expected);
  assert.deepEqual(await get("users", "q=%25"), { items: [], hasMore: false });
  const result: AdminLogs = await get("logs");
  assert.equal(result.items.filter(e => e.kind === "LOGIN").length, 2);
  assert.ok(result.items.some(e => e.kind === "DB_RETRY" && e.result === "SETTLEMENT"));
  assert.deepEqual(result.items.filter(e => e.category === "usage").map(e => e.kind), ["MARQUEE_ACCEPTED"]);
  const ledger: AdminPoints = await get("points", "period=all");
  assert.equal(ledger.items[0].summary, "일일 출석 보상");
  assert.deepEqual(ledger.items[0].detail, { amount: 173, balanceAfter: 173, pointType: "DAILY" });
  assert.equal(ledger.items[0].nickname, "Runner");
  t.mock.method(raceFeed, "overview", async () => { throw new Error("private-error"); });
  assert.deepEqual(await get("overview", "", admin, 503), { code: "ADMIN_UNAVAILABLE" });
});

test("잘못된 날짜·중복·다른 범위 커서를 거부하고 페이지 기준 시각을 고정한다", async () => {
  for (const params of [
    "period=custom&start=2025-02-29&end=2025-03-01", "period=custom&start=2025-03-01&end=2025-02-28",
    "period=week&start=2025-01-01", "category=race&category=user", "category=race&pointType=BET",
    "pointType=unknown", "cursor=invalid", "asOf=9999-12-01T00:00:00.000Z", "round=-1", "limit=101", "userId=", "period=all&end=2025-02-28",
  ]) assert.deepEqual(await get("logs", params, admin, 400), { code: "INVALID_REQUEST" });
  const first: AdminLogs = await get("logs", "limit=1");
  assert.ok(first.nextCursor);
  const next = "cursor=" + first.nextCursor;
  for (const param of ["category=user", "userId=member", "round=1", "period=week", "pointType=DAILY"]) {
    await get("logs", next + "&" + param, admin, 400);
  }
  await get("points", next + "&period=all", admin, 400);
  await oracle.query(`insert into operation_event(kind,code) values('LOG_RECOVERED','WEB')`);
  const more: AdminLogs = await get("logs", next);
  assert.equal(more.asOf, first.asOf);
  assert.ok(!more.items.some(item => item.key === first.items[0].key || item.kind === "LOG_RECOVERED"));
  assert.ok((await get("logs") as AdminLogs).items.some(item => item.kind === "LOG_RECOVERED"));
});

test("관전 연결과 표시 좌석만 세고 베팅 참여자와 공개 전 결과를 분리한다", async () => {
  const read = async (): Promise<AdminOverview> => get("overview");
  const waiting = await read();
  assert.equal(waiting.roundNumber, null);
  assert.equal(waiting.participantCount, null);
  assert.equal(waiting.viewerCount, 0);
  await drizzle(oracle).insert(racers).values(getBaseRacerSeedRows()).onConflictDoNothing();
  await oracle.query(`with race as (
    insert into races(status,track_condition,track_config,seed,created_at,betting_ends_at,betting_closed_at,
      attempt,attempt_expires_at,published_at,race_starts_at,race_ends_at,replay_url,falls_url,prepared_result)
    values('LOCKED','STANDARD','{}',0,now()-interval '60 seconds',now(),now(),1,now()+interval '4 seconds',
      now(),now()+interval '3 seconds',now()+interval '45 seconds','private-url','private-falls',
      '{"endTick":600,"eliminations":[],"winnerRacerId":"private-winner"}') returning id
  ), entry as (
    insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data)
      select id,'cola-can',0,'{}','{}' from race returning race_id,id
  ) insert into bets(user_id,race_id,entry_id,amount) select 'member',race_id,id,10 from entry`);
  const streams: Response[] = [];
  try {
    for (const login of [false, false, true, true, true]) {
      const headers = new Headers(login ? ordinary : undefined);
      headers.set("accept", "text/event-stream");
      headers.set("referer", origin + "/arena");
      const request = new Request(origin + "/api/races/events", { headers, signal: AbortSignal.timeout(5000) });
      const response = await raceFeed.events(request, undefined, audienceLogin(request));
      streams.push(response);
      assert.equal(response.status, 200);
      const reader = response.body!.getReader();
      for (;;) {
        const chunk = await reader.read();
        assert.ok(!chunk.done);
        if (new TextDecoder().decode(chunk.value).includes("event: audience-self")) break;
      }
      reader.releaseLock();
    }
    for (let i = 0; i < 2; i++) {
      const live = await read();
      assert.equal(live.viewerCount, 5);
      assert.equal(live.seatCount, 3);
      assert.equal(live.seatCapacity, 69);
      assert.equal(live.participantCount, 1);
      assert.ok(live.roundNumber);
      assert.ok(["LOCKED", "RACING"].includes(live.status));
      assert.ok(Number.isFinite(Date.parse(live.asOf)));
      const race: AdminLogs = await get("logs", "category=race");
      assert.doesNotMatch(JSON.stringify(race), /winnerRacerId|RACE_FINISHED|RACE_STARTED/);
    }
    await streams.pop()!.body!.cancel();
    const remaining = await read();
    assert.deepEqual([remaining.viewerCount, remaining.seatCount], [4, 3]);
    await streams.pop()!.body!.cancel();
    await streams.pop()!.body!.cancel();
    const guests = await read();
    assert.deepEqual([guests.viewerCount, guests.seatCount], [2, 2]);
  } finally {
    for (const stream of streams) await stream.body?.cancel();
  }
  assert.equal((await read()).seatCount, 0);
});

test("관리자 조정은 동일 출처와 정확한 입력만 허용하고 잔액이 달라지면 재확인한다", async () => {
  for (const from of [null, "https://other.invalid"]) {
    assert.deepEqual(await post(pointRequest(credit(), admin, from), 403), { code: "INVALID_ORIGIN" });
  }
  for (const change of [
    { actorId: "member" }, { targetId: "" }, { reason: " \n" }, { reason: null }, { reason: "a\0b" },
    { requestId: "invalid" }, { direction: "ADMIN_CREDIT" }, { expectedPoints: undefined }, { expectedPoints: -1 },
    { expectedPoints: 173.1 }, { amount: "27" }, { amount: 0 }, { amount: -1 }, { amount: 1.5 }, { amount: 2147483648 },
  ]) assert.deepEqual(await post(pointRequest({ ...credit(), ...change }), 400), { code: "INVALID_REQUEST" });
  assert.deepEqual(await post(pointRequest({ ...credit(), expectedPoints: 170 }), 409), { code: "STALE_BALANCE" });
  assert.deepEqual(await post(pointRequest({ ...credit(), targetId: "missing" }), 409), { code: "ACCOUNT_MISSING" });
  assert.deepEqual(await post(pointRequest({ ...credit(), direction: "debit", amount: 174 }), 409),
    { code: "INSUFFICIENT_POINTS" });
  assert.deepEqual(await memberState(), { points: 173, ledger: 1, actions: 0 });
});

test("동시 지급·차감 후 유실된 응답은 최초 영수증으로 복구하고 사유는 관리자만 조회한다", async () => {
  const body = credit();
  const receipts = await Promise.all([post(pointRequest(body)), post(pointRequest(body))]);
  const first: AdminPointReceipt = receipts[0];
  assert.deepEqual(first, receipts[1]);
  assert.deepEqual(await memberState(), { points: 200, ledger: 2, actions: 1 });
  const debit = { ...credit(), direction: "debit", amount: 12, expectedPoints: 200 };
  const lost = await adjust(pointRequest(debit));
  assert.equal(lost.status, 200);
  await lost.body?.cancel();
  const second: AdminPointReceipt = await post(pointRequest(debit));
  assert.deepEqual(await post(pointRequest(body)), first);
  for (const change of [
    { amount: 28 }, { direction: "debit" }, { reason: "다른 사유" }, { targetId: "operator" }, { expectedPoints: 188 },
  ]) assert.deepEqual(await post(pointRequest({ ...body, ...change }), 409), { code: "KEY_CONFLICT" });

  assert.deepEqual(await memberState(), { points: 188, ledger: 3, actions: 2 });
  const { rows } = await oracle.query(`select a.id, a.ledger_id, a.actor_id, a.target_id, a.request_id, a.reason,
    a.before_points, a.after_points, a.occurred_at, l.type, l.amount, l.balance_after, l.description,
    l.reference_id, l.created_at=a.occurred_at as same_time
    from admin_action a join point_ledger l on l.id=a.ledger_id and l.user_id=a.target_id
    where a.target_id='member' and a.kind='POINTS' order by l.id`);
  assert.equal(rows.length, 2);
  for (const [i, receipt, request, type, title, before, after] of [
    [0, first, body, "ADMIN_CREDIT", "관리자 지급", 173, 200],
    [1, second, debit, "ADMIN_DEBIT", "관리자 차감", 200, 188],
  ] as const) {
    const row = rows[i];
    assert.deepEqual(receipt, {
      actionId: row.id, ledgerId: row.ledger_id, targetId: "member", occurredAt: row.occurred_at.toISOString(),
      beforePoints: before, afterPoints: after,
    });
    assert.deepEqual(row, {
      id: receipt.actionId, ledger_id: receipt.ledgerId, actor_id: "operator", target_id: "member",
      request_id: request.requestId, reason: "운영 확인용 사유", before_points: before, after_points: after,
      occurred_at: new Date(receipt.occurredAt), type, amount: after - before, balance_after: after, description: title,
      reference_id: receipt.actionId, same_time: true,
    });
    const filter = "period=all&userId=member&pointType=" + type;
    const detail: AdminPoints = await get("points", filter);
    assert.equal(detail.totals.adminCredit, "27");
    assert.equal(detail.totals.adminDebit, "12");
    assert.equal(detail.totals.net, "188");
    assert.equal(detail.items.length, 1);
    assert.equal(detail.items[0].ledgerId, receipt.ledgerId);
    assert.deepEqual(detail.items[0].detail.action, {
      id: receipt.actionId, actorId: "operator", reason: row.reason, before, after, occurredAt: receipt.occurredAt,
    });
    assert.deepEqual((await get("logs", filter)).items, detail.items);
  }
  const personal = await wallet(new Request(origin + "/api/wallet", { headers: ordinary }));
  assert.equal(personal.status, 200);
  const raw = await personal.text();
  assert.doesNotMatch(raw, /운영 확인용|operator/);
  assert.deepEqual(JSON.parse(raw).entries.slice(0, 2).map((e: { description: string }) => e.description),
    ["관리자 차감", "관리자 지급"]);
});

test("선택 회원의 업적만 변경하고 해제 후에도 같은 키로 원래 결과와 최초 일시를 확인한다", async () => {
  const list = (id: string): Promise<AdminAchievements> => get("achievements", "userId=" + id);
  for (const params of ["", "q=member", "userId=", "userId=member&userId=operator", "userId=member&extra=1"]) {
    assert.deepEqual(await get("achievements", params, admin, 400), { code: "INVALID_REQUEST" });
  }
  assert.deepEqual(await get("achievements", "userId=missing", admin, 409), { code: "ACCOUNT_MISSING" });
  const before = await memberState();
  const operator = await list("operator");
  const member = await list("member");
  assert.equal(member.targetId, "member");
  assert.equal(member.items.length, 115);
  assert.equal(member.items.filter(item => item.category === "hidden").length, 13);
  for (const [id, name, reward] of [
    ["empty-track", "아무도 없었다", "유일한 목격자"],
    ["close-call", "구사일생", "천사 유령"],
    ["divine-aid", "하늘이 도왔다", "신의 가호"],
  ]) {
    const goal = member.items.find(item => item.id === id)!;
    assert.deepEqual([goal.name, goal.rewardName], [name, reward]);
    assert.match(goal.condition, /전원 탈락/);
  }
  assert.ok(member.items.every(item => !item.enabled && item.firstCompletedAt === null));
  const hidden = member.items.find(item => item.id === "secret")!;
  assert.equal(hidden.rewardName, "무지개 러버덕");
  const on = {
    targetId: "member", requestId: randomUUID(), reason: " 운영 복구 ",
    achievementId: hidden.id, expectedEnabled: false, enabled: true,
  };
  for (const from of [null, "https://other.invalid"]) {
    assert.deepEqual(await toggle(on, 403, admin, from), { code: "INVALID_ORIGIN" });
  }
  for (const fields of [
    { actorId: "operator" }, { reason: "  " }, { achievementId: "unknown" }, { expectedEnabled: undefined },
    { enabled: false }, { enabled: "true" }, { expectedEnabled: 0 }, { targetId: null },
  ]) assert.deepEqual(await toggle({ ...on, ...fields }, 400), { code: "INVALID_REQUEST" });
  assert.deepEqual(await toggle(on, 404, ordinary), { code: "NOT_FOUND" });
  assert.deepEqual(await list("member"), member);
  const [initial, retry]: AdminAchievementReceipt[] = await Promise.all([toggle(on), toggle(on)]);
  assert.deepEqual(initial, retry);
  assert.deepEqual((await list("member")).items.filter(item => item.enabled),
    [{ ...hidden, enabled: true, firstCompletedAt: initial.occurredAt }]);
  assert.deepEqual(await toggle({ ...on, requestId: randomUUID() }, 409), { code: "STALE_ACHIEVEMENT" });
  for (const fields of [
    { targetId: "operator" }, { reason: "다른 사유" }, { achievementId: "weekly" }, { enabled: false, expectedEnabled: true },
  ]) assert.deepEqual(await toggle({ ...on, ...fields }, 409), { code: "KEY_CONFLICT" });
  assert.deepEqual(await post(pointRequest({ ...credit(), requestId: on.requestId }), 409), { code: "KEY_CONFLICT" });

  const off = { ...on, requestId: randomUUID(), enabled: false, expectedEnabled: true };
  const disabled: AdminAchievementReceipt = await toggle(off);
  assert.deepEqual(await toggle(on), initial);
  assert.deepEqual(await toggle(off), disabled);
  assert.deepEqual(await list("operator"), operator);
  const current = await list("member");
  assert.ok(current.items.every(item => !item.enabled));
  assert.equal(current.items.find(item => item.id === hidden.id)?.firstCompletedAt, initial.occurredAt);
  const logs: AdminLogs = await get("logs", "category=achievement&userId=member");
  assert.equal(logs.items.length, 2);
  for (const [result, enabled] of [[initial, true], [disabled, false]] as const) {
    const entry = logs.items.find(item => item.detail.action?.id === result.actionId)!;
    assert.equal(entry.kind, enabled ? "ACHIEVEMENT_ON" : "ACHIEVEMENT_OFF");
    assert.equal(entry.detail.achievementId, hidden.id);
    assert.deepEqual(entry.detail.action, {
      id: result.actionId, actorId: "operator", reason: "운영 복구", occurredAt: result.occurredAt,
      before: !enabled, after: enabled,
    });
  }
  await oracle.query(`update "user" set role='user' where id='operator'`);
  try {
    assert.deepEqual(await toggle(on, 404), { code: "NOT_FOUND" });
    assert.deepEqual(await toggle({ ...on, requestId: randomUUID() }, 404), { code: "NOT_FOUND" });
    await get("achievements", "userId=member", admin, 404);
  } finally {
    await oracle.query(`update "user" set role='admin' where id='operator'`);
  }
  assert.deepEqual(await list("member"), current);
  assert.deepEqual(await memberState(), { ...before, actions: before.actions + 2 });
});
