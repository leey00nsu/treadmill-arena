import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  AccountChanged, confirmedPurchase, estimateText, newPurchase, orderText, problemText, readShop, resolveAction, reviewLimitNotice,
} from "../src/features/live-marquee/shop";
import { createQueryClient } from "../src/shared/lib/query/client";
import { newerMarquee, type MarqueeReceipt, type PublicMarquee } from "../src/shared/marquee";

const client = createQueryClient();
const scope = "shop-a";
const signal = new AbortController().signal;
const display = { nickname: "귤", title: "방송국 사장", message: "  수박 응원해 👩‍🚀" };
const marquee: PublicMarquee = {
  revision: 7, serverTimeMs: 1000, paused: false, waiting: 3,
  active: { ...display, remainingMs: 10_000, endsAtMs: 11_000 },
  next: { position: 4, waitMs: 40_000, startsAtMs: 41_000 },
};
const order: MarqueeReceipt = {
  ...display, requestId: "00000000-0000-4000-8000-000000000001", id: "00000000-0000-4000-8000-000000000002",
  price: 30, status: "WAITING", acceptedAtMs: 1000, startedAtMs: null, completedAtMs: null,
  cancelledAtMs: null, remainingMs: null, queue: marquee.next,
};
const input = { requestId: order.requestId, expectedPrice: 30, message: display.message };
const account = { scope, expiresAt: "2099-01-01T00:00:00Z", points: 60, marquee };
const success = { ...account, order, replay: false };

function mock(t: TestContext, ...responses: (Response | Error)[]) {
  const calls: { url: string; scope: string | null; body: unknown }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push({ url, scope: new Headers(init.headers).get("X-Wallet-Scope"),
      body: init.body ? JSON.parse(String(init.body)) : null });
    const response = responses.shift();
    if (!response || response instanceof Error) throw response ?? new Error("unexpected call");
    return response;
  });
  return calls;
}

test("게스트·내 주문은 조회만 하고, 같은 문구의 별도 결제마다 새 키를 만든다", async t => {
  const calls = mock(t, Response.json(marquee), Response.json({ ...account, display, items: [order], nextCursor: "42" }),
    Response.json({ ...account, display, items: [], nextCursor: null }));
  assert.equal((await readShop(client, signal)).page, null);
  const { page } = await readShop(client, signal, scope);
  assert.equal(page?.display.title, display.title);
  await readShop(client, signal, scope, page!.nextCursor!);
  assert.deepEqual(calls, [
    { url: "/api/marquee", scope: null, body: null },
    { url: "/api/marquee/orders", scope, body: null },
    { url: "/api/marquee/orders?cursor=42", scope, body: null },
  ]);
  const first = newPurchase(display.message);
  assert.notEqual(first.requestId, newPurchase(display.message).requestId);
  assert.equal(first.message, display.message);
  assert.equal(first.expectedPrice, 30);
});

test("40초→30초 갱신, 중단, 경계와 완료를 표시하고 오래된 대기열을 폐기한다", () => {
  assert.equal(estimateText({ waitMs: 0, position: null, startsAtMs: 1000 }, 1000), "즉시 시작");
  assert.equal(orderText(order, marquee, 1000), "대기 4번째 · 약 40초 후");
  const queue = { position: 3, waitMs: 30_000, startsAtMs: 31_000 };
  assert.equal(orderText({ ...order, queue }, marquee, 1000), "대기 3번째 · 약 30초 후");
  assert.equal(estimateText(queue, 31_000), "순번 확인 중…");
  assert.equal(estimateText({ ...queue, startsAtMs: null }, 1000), "대기 3번째 · 송출 일시 중단");
  const active = { ...order, status: "ACTIVE", remainingMs: 6000, queue: null } as const;
  assert.equal(orderText(active, { ...marquee, paused: true }, 51_000), "송출 일시 중단 · 6초 남음");
  assert.equal(orderText(active, marquee, 6999), "송출 중 · 1초 남음");
  assert.equal(orderText(active, marquee, 7000), "종료 확인 중…");
  assert.equal(orderText({ ...order, status: "COMPLETED" }, marquee, 21_000), "송출 완료");
  assert.equal(newerMarquee(marquee, { ...marquee, revision: 6, serverTimeMs: 1001 }), false);
  assert.equal(newerMarquee(marquee, { ...marquee, serverTimeMs: 999 }), false);
  assert.equal(newerMarquee(marquee, { ...marquee, revision: 8 }), true);
});

test("결제 응답 유실과 202·503은 같은 키로 조회만 하고, null 뒤 사용자가 재시도하면 기존 주문을 확인한다", async t => {
  const calls = mock(t, new Error(), Response.json(success),
    Response.json({ code: "REVIEW_PENDING" }, { status: 202 }), Response.json({ ...account, order: null }),
    Response.json({ code: "MARQUEE_UNAVAILABLE" }, { status: 503 }), new Error(),
    Response.json({ ...success, replay: true }));
  const act = () => resolveAction(client, scope, signal, { kind: "buy", input });
  const result = await act();
  assert.equal(result.kind, "confirmed");
  assert.equal(result.data.points, 60);
  assert.match(result.text, /대기 4번째/);
  assert.equal((await act()).kind, "unknown");
  assert.equal((await act()).kind, "unknown");
  assert.equal(calls.length, 6);
  const retry = await act();
  assert.equal(retry.kind, "confirmed");
  assert.match(retry.text, /기존 주문/);
  for (const [i, call] of calls.entries()) {
    assert.deepEqual(call, i % 2 ? { url: "/api/marquee/status", scope, body: { requestId: input.requestId } }
      : { url: "/api/marquee/orders", scope, body: input });
  }
});

test("취소는 지정 주문만 보내고 중복 환급 결과와 통신 오류 후 확인을 구별한다", async t => {
  const cancelled = { ...account, points: 90, order: { ...order, status: "CANCELLED" } };
  const calls = mock(t, Response.json(cancelled), Response.json({ ...cancelled, replay: true }),
    new Error(), Response.json(cancelled), new Error(), Response.json(success));
  for (const label of [/예약을 취소/, /이미 취소/, /예약을 취소/]) {
    const result = await resolveAction(client, scope, signal, { kind: "cancel", input: order });
    assert.equal(result.kind, "confirmed");
    assert.match(result.text, label);
    assert.match(result.text, /30P 환급/);
    assert.equal(result.data.points, 90);
  }
  assert.equal((await resolveAction(client, scope, signal, { kind: "cancel", input: order })).kind, "unknown");
  assert.deepEqual(calls[0], { scope, url: "/api/marquee/cancel", body: { orderId: order.id } });
  assert.deepEqual(calls[3], { scope, url: "/api/marquee/status", body: { requestId: order.requestId } });
});

test("거절·장애·가격과 취소 실패를 구분하고 자동 결제하지 않는다", async t => {
  const cases = [
    ["MESSAGE_REJECTED", 422, /특정 이용자.*응원/],
    ["REVIEW_UNAVAILABLE", 503, /차감 없이/], ["APPROVAL_REQUIRED", 409, /차감 없이/],
    ["INSUFFICIENT_POINTS", 409, /부족/], ["PRICE_CHANGED", 409, /가격/], ["KEY_CONFLICT", 409, /기존 신청/],
    ["NOT_WAITING", 409, /송출을 시작/], ["NOT_FOUND", 404, /찾지 못/], ["BALANCE_LIMIT", 409, /환급할 수 없/],
  ] as const;
  const calls = mock(t, ...cases.map(([code, status]) =>
    Response.json({ code, reason: "HARASSMENT" }, { status })));
  for (const [code, , label] of cases) {
    const result = await resolveAction(client, scope, signal, ["NOT_WAITING", "NOT_FOUND", "BALANCE_LIMIT"].includes(code)
      ? { kind: "cancel", input: order } : { kind: "buy", input });
    assert.equal(result.kind, "failed");
    assert.match(result.text, label);
    assert.equal(result.priceChanged, code === "PRICE_CHANGED");
  }
  assert.equal(calls.length, cases.length);
});

test("전광판 미접수 사유에 맞는 안내를 표시하고 응원 원문을 유지한다", () => {
  for (const [reason, label] of [
    ["LENGTH", "공백을 포함해 한 줄에 1~20자로 작성해 주세요."],
    ["IMPERSONATION", "운영자 사칭 및 허위 공지성 문구는 등록할 수 없습니다."],
    ["PRIVACY", "전화번호 등 개인정보가 포함된 문구는 등록할 수 없습니다."],
    ["MESSENGER", "개인 연락처 및 메신저 아이디 공유는 금지되어 있습니다."],
    ["CASH_TRADE", "포인트 현금 거래를 유도하는 문구는 등록할 수 없습니다."],
    ["CODE", "코드 형식의 문구는 등록할 수 없습니다."],
  ] as const) assert.equal(problemText({ code: "MESSAGE_REJECTED", reason }), "미접수 · " + label);
  for (const text of [" ㅋㅋ화 이 ㅗ팅 ", "ㅁㄴㅇㄴㅁㄴㅇ", "ㅋㅋㅋㅋㅋㅋㅋㅋ", "별빛초 김게임 화이팅"]) {
    assert.equal(newPurchase(text).message, text);
  }
});

test("한국 자정에 일일 안내를 해제하고 남은 분당 제한만 올림한다. 시간 경과로 재신청하지 않는다", async t => {
  const midnight = Date.parse("2030-01-02T00:00:00+09:00");
  const serverTimeMs = midnight - 1000;
  const retryAtMs = midnight + 2001;
  const limited = (dailyUntilMs: number | null, retry: number) =>
    Response.json({ code: "REVIEW_LIMIT", dailyUntilMs, retryAtMs: retry, serverTimeMs }, { status: 429 });
  const calls = mock(t, limited(midnight, retryAtMs), limited(null, retryAtMs), limited(midnight, midnight),
    Response.json(success));
  async function submit() {
    const result = await resolveAction(client, scope, signal, { kind: "buy", input });
    assert.equal(result.kind, "limited");
    assert.equal(result.limit.serverTimeMs, serverTimeMs);
    return result.limit;
  }
  const both = await submit();
  const daily = { text: "오늘은 더 이상 검토할 수 없습니다.", nextMs: midnight };
  assert.deepEqual(reviewLimitNotice(both, serverTimeMs), daily);
  assert.deepEqual(reviewLimitNotice(both, midnight - 1), daily);
  assert.deepEqual(reviewLimitNotice(both, midnight), { text: "3초 후 다시 검토할 수 있습니다.", nextMs: midnight + 1 });
  assert.deepEqual(reviewLimitNotice(both, midnight + 1), { text: "2초 후 다시 검토할 수 있습니다.", nextMs: midnight + 1001 });
  assert.deepEqual(reviewLimitNotice(both, midnight + 2000), { text: "1초 후 다시 검토할 수 있습니다.", nextMs: retryAtMs });
  assert.equal(reviewLimitNotice(both, retryAtMs), null);
  assert.equal(calls.length, 1);
  const rolling = await submit();
  assert.deepEqual(reviewLimitNotice(rolling, serverTimeMs), { text: "4초 후 다시 검토할 수 있습니다.", nextMs: serverTimeMs + 1 });
  const today = await submit();
  assert.deepEqual(reviewLimitNotice(today, serverTimeMs), daily);
  assert.equal(reviewLimitNotice(today, midnight), null);
  assert.equal(calls.length, 3);
  const reuse = await resolveAction(client, scope, signal, { kind: "buy", input });
  assert.equal(reuse.kind, "confirmed");
  assert.equal(calls.length, 4);
});

test("세션 만료와 계정 교체 뒤 이전 주문·지연 응답을 폐기한다", async t => {
  const controller = new AbortController();
  const calls = mock(t, Response.json({ ...account, scope: "shop-b" }), Response.json({ code: "SESSION_CHANGED" }, { status: 409 }),
    Response.json({ code: "LOGIN_REQUIRED" }, { status: 401 }), Response.json(success));
  await assert.rejects(readShop(client, signal, scope), AccountChanged);
  await assert.rejects(resolveAction(client, scope, signal, { kind: "buy", input }), AccountChanged);
  await assert.rejects(resolveAction(client, scope, signal, { kind: "check", input }), AccountChanged);
  const late = resolveAction(client, scope, controller.signal, { kind: "buy", input });
  await Promise.resolve(); // Let the mutation dispatch before aborting the caller.
  controller.abort();
  await assert.rejects(late, { name: "AbortError" });
  assert.equal(calls.length, 4);
});

test("지연된 주문은 같은 문구의 다른 신청과 구분하고 해당 요청 키로만 확정한다", () => {
  const other = { ...order, requestId: "00000000-0000-4000-8000-000000000003" };
  assert.equal(confirmedPurchase([other], input), undefined);
  assert.equal(confirmedPurchase([order], { ...input, message: "다른 문구" }), undefined);
  assert.equal(confirmedPurchase([other, order], input), order);
});
