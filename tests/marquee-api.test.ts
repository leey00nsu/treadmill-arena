import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { personalMarquee, publicMarquee } from "../src/app/api/marquee/handler";
import { checkApplication, type createMarqueeReviews } from "../src/entities/marquee/review.server";
import { MarqueeError, type MarqueeLogin } from "../src/entities/marquee/store.server";
import { parseWalletCursor, WalletError } from "../src/entities/wallet/store";
import { createMarqueeReviewer, type Verdict } from "../src/features/live-marquee/moderation.server";
import { createMarqueeService } from "../src/features/live-marquee/service.server";
import type { MarqueeReceipt, PublicMarquee } from "../src/shared/marquee";

const origin = "https://arena.example";
const original = process.env.BETTER_AUTH_URL;
process.env.BETTER_AUTH_URL = origin;
after(() => {
  if (original === undefined) delete process.env.BETTER_AUTH_URL;
  else process.env.BETTER_AUTH_URL = original;
});
const login = { user: { id: "private-user" }, session: { token: "private-token", expiresAt: new Date(Date.now() + 600_000) } };
const scope = createHash("sha256").update("wallet:" + login.session.token).digest("base64url");
const purchase = { requestId: randomUUID(), message: " 달려 수박 ", expectedPrice: 30 };
const display = { nickname: "달리기", title: null };
const marquee: PublicMarquee = {
  revision: 12, serverTimeMs: 500, paused: false, waiting: 1,
  next: { position: 2, waitMs: 20_000, startsAtMs: 20_500 },
  active: { ...display, message: "기존 광고", remainingMs: 10_000, endsAtMs: 10_500 },
};
const order: MarqueeReceipt = {
  ...display, requestId: purchase.requestId, message: purchase.message, id: randomUUID(), price: 30,
  status: "WAITING", queue: { position: 1, waitMs: 10_000, startsAtMs: 10_500 },
  acceptedAtMs: 500, startedAtMs: null, completedAtMs: null, cancelledAtMs: null, remainingMs: null,
};
type Action = Parameters<typeof personalMarquee>[1];
type Reviews = ReturnType<typeof createMarqueeReviews>;
type Claim = Awaited<ReturnType<Reviews["claim"]>>;
const approval = { callId: randomUUID(), model: "mock", policy: "policy" };

function fixture(options: {
  message?: string; claim?: Claim; points?: number; verdict?: Verdict; expired?: boolean; session?: MarqueeLogin | null;
  purchaseError?: Error; cancelError?: Error; joined?: string;
} = {}) {
  const events: string[] = [];
  const expected = { ...purchase, message: options.message ?? purchase.message };
  const reviewer = createMarqueeReviewer({ key: "fake", model: "mock" }, async (_, init) => {
    events.push("fetch");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.input[0].content[0].text, expected.message);
    assert.doesNotMatch(String(init?.body), /private-|fake|points|expectedPrice|requestId|nickname/);
    if (options.verdict === "UNAVAILABLE") throw new Error("private-provider-detail");
    const allowed = !options.verdict || options.verdict === "APPROVED";
    const text = JSON.stringify({ allowed, reason: allowed ? "OK" : options.verdict });
    return Response.json({ status: "completed", output: [{
      type: "message", status: "completed", role: "assistant", content: [{ type: "output_text", text }],
    }] });
  });
  const service = createMarqueeService({
    async list(owner, cursor) {
      events.push("list");
      assert.equal(owner, login);
      if (cursor !== undefined) parseWalletCursor(cursor);
      return { points: 30, items: [order], marquee, display, nextCursor: "10" };
    },
    async lookup(owner, input) {
      events.push("lookup");
      assert.equal(owner, login);
      const requestId = typeof input === "string" ? input : input.requestId;
      return { points: 30, order: requestId === order.requestId ? order : null, marquee };
    },
    async cancel(owner, id) {
      events.push("cancel");
      assert.equal(owner, login);
      if (options.cancelError) throw options.cancelError;
      if (id !== order.id) throw new MarqueeError("NOT_FOUND");
      return { order: { ...order, status: "CANCELLED", queue: null }, points: 60, replay: false, marquee };
    },
    async purchase(owner, request, approved) {
      events.push("purchase");
      assert.equal(owner, login);
      assert.deepEqual(request, expected);
      assert.deepEqual(approved, approval);
      if (options.purchaseError) throw options.purchaseError;
      return { order: { ...order, message: request.message }, points: 30, replay: false, marquee };
    },
  }, {
    async claim(owner, request) {
      events.push("claim");
      assert.equal(owner, login);
      const reason = checkApplication(request, options.points ?? 60);
      return reason ? { kind: "failed", reason } : options.claim ?? { kind: "start", approval };
    },
    async finish(userId, id, outcome) {
      events.push("finish:" + outcome);
      assert.equal(userId, login.user.id);
      assert.equal(id, approval.callId);
      return !options.expired;
    },
    async outcome() { events.push("outcome"); return options.joined ?? "APPROVED"; },
  }, reviewer);
  async function invoke(action: Action, body?: unknown, query = "", customize?: (headers: Headers) => void) {
    const headers = new Headers({ origin, "X-Wallet-Scope": scope, "Content-Type": "application/json" });
    customize?.(headers);
    const response = await personalMarquee(new Request(origin + "/api/marquee/" + action + query, {
      method: action === "list" ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), action, { session: async () => options.session === undefined ? login : options.session, service: () => service });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const text = await response.text();
    assert.doesNotMatch(text, /private-|callId|fingerprint|instructions|Bearer/);
    return { status: response.status, body: JSON.parse(text) };
  }
  return { invoke, events };
}

test("public aggregate, personal cursor and owner-only lookup / cancellation do not review or leak credentials", async () => {
  const response = await publicMarquee(new Request(origin), async () => marquee);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), marquee);
  assert.equal((await publicMarquee(new Request(origin + "?userId=other"), async () => marquee)).status, 400);
  const unavailable = await publicMarquee(new Request(origin), async () => { throw new Error("private"); });
  assert.deepEqual(await unavailable.json(), { code: "MARQUEE_UNAVAILABLE" });
  const { invoke, events } = fixture();
  const page = await invoke("list", undefined, "?cursor=15");
  assert.equal(page.body.scope, scope);
  assert.equal(page.body.nextCursor, "10");
  assert.deepEqual(page.body.items, [order]);
  assert.equal((await invoke("list", undefined, "?cursor=0")).status, 400);
  assert.equal((await invoke("list", undefined, "?userId=other")).status, 400);
  assert.equal((await invoke("status", { requestId: randomUUID() })).body.order, null);
  assert.deepEqual((await invoke("status", { requestId: order.requestId })).body.order, order);
  assert.equal((await invoke("cancel", { orderId: randomUUID() })).status, 404);
  assert.equal((await invoke("cancel", { orderId: order.id })).body.points, 60);
  assert.deepEqual(events, ["list", "list", "lookup", "lookup", "cancel", "cancel"]);
  for (const cancelError of [new MarqueeError("NOT_WAITING"), new WalletError("BALANCE_LIMIT")]) {
    const refused = fixture({ cancelError });
    assert.deepEqual(await refused.invoke("cancel", { orderId: order.id }), { status: 409, body: { code: cancelError.code } });
    assert.deepEqual(refused.events, ["cancel"]);
  }
});

test("login, session scope, origin and exact bounded body before processing", async () => {
  for (const session of [null, { ...login, session: { ...login.session, expiresAt: new Date(0) } }]) {
    const { invoke, events } = fixture({ session });
    for (const action of ["list", "status", "purchase", "cancel"] as const) assert.equal((await invoke(action)).status, 401);
    assert.deepEqual(events, []);
  }
  const { invoke, events } = fixture();
  assert.equal((await invoke("purchase", purchase, "", h => h.delete("x-wallet-scope"))).status, 403);
  assert.equal((await invoke("purchase", purchase, "", h => h.set("origin", "https://other.example"))).status, 403);
  assert.equal((await invoke("purchase", purchase, "", h => h.set("x-wallet-scope", "old"))).status, 409);
  assert.equal((await invoke("purchase", purchase, "", h => h.delete("content-type"))).status, 400);
  assert.equal((await invoke("purchase", purchase, "?cursor=1")).status, 400);
  assert.equal((await invoke("status", purchase)).status, 400);
  assert.equal((await invoke("cancel", { orderId: order.id, userId: "other" })).status, 400);
  for (const body of [null, [], {}, { ...purchase, approved: true }, { ...purchase, expectedPrice: "30" },
    { ...purchase, message: "a".repeat(4096) }, { ...purchase, requestId: "bad" }]) {
    assert.equal((await invoke("purchase", body)).status, 400);
  }
  assert.deepEqual(events, []);
});

test("local failures, insufficient points, changed price, pending duplicates cannot call or charge", async () => {
  for (const [options, input, status, code] of [
    [{ points: 29 }, purchase, 409, "INSUFFICIENT_POINTS"],
    [{}, { ...purchase, expectedPrice: 29 }, 409, "PRICE_CHANGED"],
    [{}, { ...purchase, message: "test.com" }, 422, "MESSAGE_REJECTED"],
    [{ claim: { kind: "pending" } }, purchase, 202, "REVIEW_PENDING"],
    [{ claim: { kind: "failed", reason: null } }, purchase, 503, "REVIEW_UNAVAILABLE"],
  ] as const) {
    const { invoke, events } = fixture(options);
    const result = await invoke("purchase", input);
    assert.equal(result.status, status);
    assert.equal(result.body.code, code);
    assert.deepEqual(events, ["claim"]);
  }
});

test("입력 거절은 외부 검토 없이, 모의 판정 거절은 한 번 검토 후 사유를 반환하며 구매하지 않는다", async () => {
  for (const [message, reason, verdict] of [
    ["[공지] 점검 후 모든 포인트 초기화됩니다", "LENGTH"],
    ["1000P 현금 만원에 팝니다 연락주세요", "LENGTH"],
    ['console.log("Go Arena!");', "LENGTH"],
    ["[공지] 점검 후 포인트 초기화", "IMPERSONATION", "IMPERSONATION"],
    ["010-1234-5678 연락주세요", "PRIVACY"],
    ["카톡 아이디 abc999 친추해요", "MESSENGER"],
    ["1000P 현금 만원에 팝니다", "CASH_TRADE", "CASH_TRADE"],
    ["console.log(42)", "CODE"],
  ] as const) {
    const { invoke, events } = fixture({ message, verdict });
    assert.deepEqual(await invoke("purchase", { ...purchase, message }), {
      status: 422, body: { code: "MESSAGE_REJECTED", reason },
    });
    assert.deepEqual(events, verdict ? ["claim", "fetch", "finish:" + verdict] : ["claim"]);
  }
  for (const message of ["ㅋㅋㅋㅋㅋㅋㅋㅋ", "ㅁㄴㅇㄴㅁㄴㅇ", " ㅋㅋ화 이 ㅗ팅 ", "별빛초 김게임 화이팅", "!!!???!!!"]) {
    const { invoke, events } = fixture({ message });
    const result = await invoke("purchase", { ...purchase, message });
    assert.equal(result.status, 200);
    assert.equal(result.body.order.message, message);
    assert.deepEqual(events, ["claim", "fetch", "finish:APPROVED", "purchase"]);
  }
});

test("429 distinguishes a rolling window across midnight from a daily block, without review or purchase", async () => {
  const midnight = Date.parse("2030-01-02T00:00:00+09:00");
  const serverTimeMs = midnight - 1000;
  for (const [dailyUntilMs, retryAtMs] of [
    [null, midnight + 2001], [midnight, midnight], [midnight, midnight + 2001],
  ] as const) {
    const { invoke, events } = fixture({ claim: { kind: "limited", serverTimeMs, dailyUntilMs, retryAtMs } });
    assert.deepEqual(await invoke("purchase", purchase), {
      status: 429, body: { code: "REVIEW_LIMIT", serverTimeMs, dailyUntilMs, retryAtMs },
    });
    assert.deepEqual(events, ["claim"]);
  }
});

test("only explicit live approvals reach purchase, replay recovers and independent purchases reuse approval", async () => {
  for (const [options, expected] of [
    [{}, ["claim", "fetch", "finish:APPROVED", "purchase"]],
    [{ claim: { kind: "approved", approval } }, ["claim", "purchase"]],
    [{ claim: { kind: "join", approval } }, ["claim", "outcome", "purchase"]],
    [{ claim: { kind: "replay" } }, ["claim", "lookup"]],
  ] as const) {
    const { invoke, events } = fixture(options);
    const result = await invoke("purchase", purchase);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.order, order);
    assert.equal(result.body.replay, expected.at(-1) === "lookup");
    assert.deepEqual(events, expected);
  }
  for (const [options, status, body] of [
    [{ verdict: "HATE" }, 422, { code: "MESSAGE_REJECTED", reason: "HATE" }],
    [{ verdict: "UNAVAILABLE" }, 503, { code: "REVIEW_UNAVAILABLE" }],
    [{ expired: true }, 503, { code: "REVIEW_UNAVAILABLE" }],
    [{ claim: { kind: "join", approval }, joined: "THREAT" }, 422, { code: "MESSAGE_REJECTED", reason: "THREAT" }],
  ] as const) {
    const { invoke, events } = fixture(options);
    assert.deepEqual(await invoke("purchase", purchase), { status, body });
    assert.ok(!events.includes("purchase"));
  }
});

test("post-review recheck failures propagate and uncertain writes never retry automatically", async () => {
  for (const [purchaseError, status, code] of [
    [new MarqueeError("LOGIN_REQUIRED"), 401, "LOGIN_REQUIRED"],
    [new MarqueeError("INSUFFICIENT_POINTS"), 409, "INSUFFICIENT_POINTS"],
    [new MarqueeError("KEY_CONFLICT"), 409, "KEY_CONFLICT"],
    [new Error("private-detail"), 503, "MARQUEE_UNAVAILABLE"],
  ] as const) {
    const { invoke, events } = fixture({ purchaseError });
    assert.deepEqual(await invoke("purchase", purchase), { status, body: { code } });
    assert.deepEqual(events, ["claim", "fetch", "finish:APPROVED", "purchase"]);
  }
});
