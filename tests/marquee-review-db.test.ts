import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { Client } from "pg";
import { createMarqueeReviews } from "../src/entities/marquee/review.server";
import { createMarqueeStore, readPublicMarquee } from "../src/entities/marquee/store.server";
import { createMarqueeReviewer } from "../src/features/live-marquee/moderation.server";
import { createMarqueeService } from "../src/features/live-marquee/service.server";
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
const epoch = Date.parse("2030-01-01T00:00:00+09:00");
const day = 86_400_000;
let ms = 0;
const clock = () => new Date(epoch + ms);
const sent: string[] = [];

before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000);
  assert.equal((await oracle.query("select id from marquee_state")).rowCount, 1);
  assert.equal((await oracle.query("select 1 from marquee_order limit 1")).rowCount, 0);
  assert.equal((await oracle.query("select 1 from marquee_review_call limit 1")).rowCount, 0);
});
beforeEach(async () => {
  // No worker heartbeat: every order is waiting, so refund checks are deterministic.
  await oracle.query(`truncate marquee_order, marquee_review_join, marquee_review, marquee_review_call;
    update marquee_state set workers='{}', observed_at=null, checkpoint_at=null, remaining_ms=null, revision=0`);
  ms = 0;
  sent.length = 0;
});
after(async () => {
  await Promise.all([first.close(), second.close(), oracle.end()]);
});

async function account(points = 600) {
  const id = randomUUID();
  const session = { token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) };
  await oracle.query('insert into "user"(id,name,email,points) values($1,$1,$2,$3)', [id, id + "@example.invalid", points]);
  await oracle.query("insert into session(id,user_id,token,expires_at,updated_at) values($1,$1,$2,$3,now())",
    [id, session.token, session.expiresAt]);
  return { user: { id }, session };
}
type Owner = Awaited<ReturnType<typeof account>>;
const request = (message = "수박 달려") => ({ requestId: randomUUID(), message, expectedPrice: 30 });
function answer(reason = "OK") {
  const text = JSON.stringify({ allowed: reason === "OK", reason });
  return Response.json({ status: "completed", output: [{
    type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text }],
  }] });
}
function service(connection = first, options: {
  model?: string; policy?: string; noKey?: boolean; reply?: () => Promise<Response>;
} = {}) {
  const reviewer = createMarqueeReviewer({ key: options.noKey ? "" : "mock-key", model: options.model }, async (_, init) => {
    sent.push(String(init?.body));
    return options.reply ? options.reply() : answer();
  });
  if (options.policy) reviewer.policy = options.policy;
  return createMarqueeService(createMarqueeStore(connection.db, clock), createMarqueeReviews(connection.db, clock), reviewer);
}
type Submission = Awaited<ReturnType<ReturnType<typeof service>["submit"]>>;
function accepted(result: Submission) {
  assert.ok("order" in result && result.order, JSON.stringify(result));
  return result.order;
}
async function facts(owner: Owner) {
  const { rows: [row] } = await oracle.query(`
    select points, (select count(*)::int from marquee_review_call where user_id=$1) as calls,
      (select count(*)::int from marquee_review where user_id=$1 and approved_until is not null) as approvals,
      array(select status from marquee_order where user_id=$1 order by sequence) as orders,
      array(select amount from point_ledger where user_id=$1 order by id) as amounts
    from "user" where id=$1`, [owner.user.id]);
  return row;
}

test("only actual reviews consume quota, denied or invalid reviews never charge, disclose or silently retry", async () => {
  const poor = await account(29);
  const owner = await account();
  const a = service();
  await assert.rejects(a.submit(poor, request()), { code: "INSUFFICIENT_POINTS" });
  await assert.rejects(a.submit(owner, { ...request(), expectedPrice: 31 }), { code: "PRICE_CHANGED" });
  for (const text of [" ", "개새끼", "01012345678", "www.example.net", "스".repeat(21)]) {
    assert.equal((await a.submit(owner, request(text))).code, "MESSAGE_REJECTED");
  }
  assert.equal((await service(first, { noKey: true }).submit(owner, request())).code, "REVIEW_UNAVAILABLE");
  assert.equal(sent.length, 0);
  assert.deepEqual(await facts(poor), { points: 29, calls: 0, approvals: 0, orders: [], amounts: [] });
  const denied = request("저 특정 이용자를 모욕");
  for (const [input, reply, code] of [
    [denied, async () => answer("HARASSMENT"), "MESSAGE_REJECTED"],
    [request("다른 문구"), async () => Response.json({ private: "raw" }), "REVIEW_UNAVAILABLE"],
    [request("늦은 검토"), async () => { throw new DOMException("timeout", "TimeoutError"); }, "REVIEW_UNAVAILABLE"],
  ] as const) {
    const failure = await service(first, { reply }).submit(owner, input);
    assert.equal(failure.code, code);
    assert.deepEqual(await service(second).submit(owner, input), failure);
  }
  await assert.rejects(a.submit(owner, { ...denied, message: "바뀐 문구" }), { code: "KEY_CONFLICT" });
  assert.deepEqual(await a.submit(owner, request()), {
    code: "REVIEW_LIMIT", serverTimeMs: epoch, dailyUntilMs: null, retryAtMs: epoch + 60_000,
  });
  assert.deepEqual(await facts(owner), { points: 600, calls: 3, approvals: 0, orders: [], amounts: [] });
  assert.equal(sent.length, 3);
  assert.ok(sent.every(text => ![owner.user.id, owner.session.token, "@example", "mock-key", denied.requestId]
    .some(secret => text.includes(secret))));
  const logs = (await oracle.query("select * from marquee_review_call")).rows;
  assert.doesNotMatch(JSON.stringify(logs), /특정 이용자|raw|mock-key/);
  assert.deepEqual(logs.map(l => l.outcome).sort(), ["HARASSMENT", "UNAVAILABLE", "UNAVAILABLE"]);
  assert.equal((await readPublicMarquee(first.db, clock)).waiting, 0);
});

test("입력 거절은 한도 0회, 모의 외부 거절은 1회만 집계하고 모두 무차감·미예약이다", async () => {
  const owner = await account(30);
  const untouched = { points: 30, calls: 0, approvals: 0, orders: [], amounts: [] };
  for (const [text, reason] of [
    ["[공지] 점검 후 모든 포인트 초기화됩니다", "LENGTH"],
    ["1000P 현금 만원에 팝니다 연락주세요", "LENGTH"],
    ['console.log("Go Arena!");', "LENGTH"],
    ["010-1234-5678 연락주세요", "PRIVACY"],
    ["카톡 아이디 abc999 친추해요", "MESSENGER"],
    ["console.log(42)", "CODE"],
  ]) {
    assert.deepEqual(await service().submit(owner, request(text)), { code: "MESSAGE_REJECTED", reason });
  }
  assert.equal(sent.length, 0);
  assert.deepEqual(await facts(owner), untouched);
  let calls = 0;
  for (const [text, reason] of [
    ["[공지] 점검 후 포인트 초기화", "IMPERSONATION"],
    ["1000P 현금 만원에 팝니다", "CASH_TRADE"],
  ]) {
    const input = request(text);
    const result = await service(first, { reply: async () => answer(reason) }).submit(owner, input);
    assert.deepEqual(result, { code: "MESSAGE_REJECTED", reason });
    assert.deepEqual(await service(second).submit(owner, input), result);
    calls++;
    assert.equal(sent.length, calls);
    assert.deepEqual(await facts(owner), { ...untouched, calls });
  }
  assert.equal((await readPublicMarquee(first.db, clock)).waiting, 0);
});

test("independent servers share one in-flight call and only explicit separate orders debit", { timeout: 15_000 }, async () => {
  const owner = await account(90);
  const other = await account();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const input = request();
  const a = service(first, { reply: async () => { started.resolve(); await release.promise; return answer(); } });
  const b = service(second);
  const pending = a.submit(owner, input);
  await started.promise;
  const reviews = createMarqueeReviews(second.db, clock);
  const joined = Promise.withResolvers<void>();
  const concurrent = createMarqueeService(createMarqueeStore(second.db, clock), {
    ...reviews,
    async claim(...args) {
      const claim = await reviews.claim(...args);
      joined.resolve();
      return claim;
    },
  }, createMarqueeReviewer({ key: "mock", model: undefined }, async () => { throw new Error("unexpected fetch"); }));
  const different = concurrent.submit(owner, request());
  try {
    await joined.promise;
    assert.deepEqual(await b.submit(owner, input), { code: "REVIEW_PENDING" });
    assert.equal((await b.lookup(owner, input.requestId)).order, null);
    assert.deepEqual(await facts(owner), { points: 90, calls: 1, approvals: 0, orders: [], amounts: [] });
  } finally {
    release.resolve();
  }
  const order = accepted(await pending);
  assert.notEqual(accepted(await different).id, order.id);
  assert.equal(accepted(await b.submit(owner, input)).id, order.id);
  assert.equal((await b.lookup(other, input.requestId)).order, null);
  await assert.rejects(b.cancel(other, order.id), { code: "NOT_FOUND" });
  assert.equal((await b.list(other)).items.length, 0);
  assert.deepEqual(await facts(owner), { points: 30, calls: 1, approvals: 1, orders: ["WAITING", "WAITING"], amounts: [-30, -30] });
  assert.equal(sent.length, 1);
});

test("four simultaneous unique requests across pools, restart, refund, cache and account isolation", async () => {
  const owner = await account();
  const other = await account();
  const entries = [0, 1, 2, 3].map(i => request("달려 " + i));
  const results = await Promise.all(entries.map((input, i) => service(i % 2 ? first : second).submit(owner, input)));
  assert.equal(results.filter(r => "order" in r).length, 3);
  assert.deepEqual(results.filter(r => r.code), [{
    code: "REVIEW_LIMIT", serverTimeMs: epoch, dailyUntilMs: null, retryAtMs: epoch + 60_000,
  }]);
  const order = accepted(results.find(r => "order" in r)!);
  const restarted = createDatabaseConnection(url.href);
  try {
    const next = service(restarted);
    await next.cancel(owner, order.id);
    ms = 59_999;
    assert.equal((await next.submit(owner, request("또 다른 문구"))).code, "REVIEW_LIMIT");
    accepted(await service(restarted, { noKey: true }).submit(owner, request(order.message)));
    assert.equal(sent.length, 3);
    accepted(await next.submit(other, request(order.message)));
    assert.equal(sent.length, 4);
    ms++;
    accepted(await next.submit(owner, request("또 다른 문구")));
    assert.equal(sent.length, 5);
    const row = await facts(owner);
    assert.equal(row.calls, 4);
    assert.equal(row.points, 480);
    assert.deepEqual(row.amounts, [-30, -30, -30, 30, -30, -30]);
  } finally {
    await restarted.close();
  }
});

test("daily tenth and eleventh, later of both limits, KST midnight only clears the daily window", async () => {
  for (const offset of [90_000, 57_999]) {
    const owner = await account();
    const a = service();
    const b = service(second);
    // Each account starts before midnight. Keep the shared board clock monotone.
    const boundary = offset === 90_000 ? day : 2 * day;
    ms = boundary - 600_000;
    for (let i = 0; i < 7; i++) {
      accepted(await a.submit(owner, request("달려 " + i)));
      ms += 61_000;
    }
    ms = boundary - offset;
    for (let i = 7; i < 10; i++) accepted(await b.submit(owner, request("달려 " + i)));
    const midnight = epoch + boundary;
    const retryAtMs = offset === 90_000 ? midnight : midnight + 2001;
    const extra = request("다음 신청");
    ms = boundary - 1000;
    assert.deepEqual(await service(second).submit(owner, extra), {
      code: "REVIEW_LIMIT", serverTimeMs: midnight - 1000, dailyUntilMs: midnight, retryAtMs,
    });
    accepted(await a.submit(owner, request("달려 0")));
    assert.equal((await facts(owner)).calls, 10);
    const page = await b.list(owner);
    assert.equal(page.items.length, 10);
    assert.ok(page.nextCursor);
    assert.equal((await a.list(owner, page.nextCursor)).items.length, 1);
    if (offset < 60_000) {
      for (const elapsed of [0, 2000]) {
        ms = boundary + elapsed;
        assert.deepEqual(await b.submit(owner, extra), {
          code: "REVIEW_LIMIT", serverTimeMs: midnight + elapsed, dailyUntilMs: null, retryAtMs,
        });
      }
      assert.equal((await facts(owner)).calls, 10);
    }
    ms = retryAtMs - epoch;
    accepted(await a.submit(owner, extra));
    assert.equal((await facts(owner)).calls, 11);
  }
  assert.equal(sent.length, 22);
});

test("rolling-only block across KST midnight never reports a daily limit", async () => {
  const owner = await account();
  const a = service();
  ms = day - 57_999;
  for (let i = 0; i < 3; i++) accepted(await a.submit(owner, request("달려 " + i)));
  const extra = request("내일도 달려");
  for (const elapsed of [-1000, 0, 2000]) {
    ms = day + elapsed;
    assert.deepEqual(await service(second).submit(owner, extra), {
      code: "REVIEW_LIMIT", serverTimeMs: epoch + ms, dailyUntilMs: null, retryAtMs: epoch + day + 2001,
    });
  }
  accepted(await a.submit(owner, request("달려 0")));
  assert.equal(sent.length, 3);
  ms++;
  accepted(await a.submit(owner, extra));
  assert.equal(sent.length, 4);
});

test("정책 지문 변경은 기존 주문을 보존하고 새 주문의 같은 원문만 재검토한다", async () => {
  const owner = await account(90);
  const input = request(" ㅋㅋ화 이 ㅗ팅 ");
  const previousPolicy = "27b0f9d0079df879653169a1f8a31a743ff6e0d97cc43c2e97e8c61b9e3079d8";
  const old = accepted(await service(first, { policy: previousPolicy }).submit(owner, input));
  const current = service(second);
  assert.deepEqual(accepted(await current.submit(owner, input)), old);
  assert.equal(sent.length, 1);
  for (let i = 0; i < 2; i++) {
    const order = accepted(await current.submit(owner, request(input.message)));
    assert.equal(order.message, input.message);
    assert.notEqual(order.id, old.id);
    assert.equal(sent.length, 2);
  }
  assert.deepEqual(await facts(owner), {
    points: 0, calls: 2, approvals: 2, orders: ["WAITING", "WAITING", "WAITING"], amounts: [-30, -30, -30],
  });
});

test("exact text, model and policy partition fixed 24h approval from verdict time, never from reuse", async () => {
  const owner = await account();
  const original = request();
  accepted(await service(first, { reply: async () => { ms += 200; return answer(); } }).submit(owner, original));
  const approvalTime = ms;
  accepted(await service(second).submit(owner, request("수박 달려 ")));
  accepted(await service(second, { model: "other" }).submit(owner, request()));
  ms += 60_000;
  accepted(await service(first, { policy: "new-policy" }).submit(owner, request()));
  ms = approvalTime + day - 1;
  accepted(await service(second).submit(owner, request()));
  assert.equal(sent.length, 4);
  ms++;
  accepted(await service().submit(owner, request()));
  assert.equal(sent.length, 5);
  assert.equal(accepted(await service().submit(owner, original)).requestId, original.requestId);
  assert.equal((await facts(owner)).points, 420);
  assert.equal(JSON.parse(sent[1]).input[0].content[0].text, "수박 달려 ");
  assert.equal(JSON.parse(sent[2]).model, "other");
});

test("a new lease supersedes the late owner, which cannot buy or overwrite the verdict", async () => {
  const owner = await account();
  const stale = request();
  const newer = request();
  let replacement: Submission | undefined;
  const slow = service(first, { reply: async () => {
    ms = 12_001;
    replacement = await service(second).submit(owner, newer);
    return answer();
  } });
  assert.equal((await slow.submit(owner, stale)).code, "REVIEW_UNAVAILABLE");
  assert.ok(replacement);
  assert.equal(accepted(replacement).requestId, newer.requestId);
  assert.equal((await service().submit(owner, stale)).code, "REVIEW_UNAVAILABLE");
  assert.equal((await service().lookup(owner, stale.requestId)).order, null);
  const rows = await oracle.query("select request_id, outcome from marquee_review_call order by called_at");
  assert.deepEqual(rows.rows, [{ request_id: stale.requestId, outcome: "EXPIRED" }, { request_id: newer.requestId, outcome: "APPROVED" }]);
  assert.deepEqual(await facts(owner), { points: 570, calls: 2, approvals: 1, orders: ["WAITING"], amounts: [-30] });
});

test("post-review balance loss and session revocation leave no order or ledger", async () => {
  for (const change of ["balance", "logout"]) {
    const owner = await account(30);
    const a = service(first, { reply: async () => {
      await oracle.query(change === "balance" ? 'update "user" set points=29 where id=$1' : "delete from session where user_id=$1",
        [owner.user.id]);
      return answer();
    } });
    await assert.rejects(a.submit(owner, request()), { code: change === "balance" ? "INSUFFICIENT_POINTS" : "LOGIN_REQUIRED" });
    assert.deepEqual(await facts(owner), {
      points: change === "balance" ? 29 : 30, calls: 1, approvals: 1, orders: [], amounts: [],
    });
  }
});

for (const denied of [true, false]) {
  test(`joined key preserves ${denied ? "rejection" : "outage"} across retries and server changes`, { timeout: 15000 }, async () => {
    const owner = await account(90);
    const joined = request();
    const reviews = createMarqueeReviews(second.db, clock);
    const primary = service(first, { reply: async () => {
      const reviewer = createMarqueeReviewer({ key: "mock-key", model: undefined });
      assert.equal((await reviews.claim(owner, joined, reviewer)).kind, "join");
      return denied ? answer("HARASSMENT") : new Response(null, { status: 503 });
    } });
    const result = await primary.submit(owner, request());
    assert.equal("code" in result && result.code, denied ? "MESSAGE_REJECTED" : "REVIEW_UNAVAILABLE");
    assert.deepEqual(await service(second).submit(owner, joined), result);
    await assert.rejects(service().submit(owner, { ...joined, message: "바나나 파이팅" }), { code: "KEY_CONFLICT" });
    assert.equal(sent.length, 1);
    assert.deepEqual(await facts(owner), { points: 90, calls: 1, approvals: 0, orders: [], amounts: [] });
  });
}
