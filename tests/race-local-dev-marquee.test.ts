import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { sampleClock } from "../src/entities/marquee/clock";
import { MarqueeBoard } from "../src/features/arena-playback/marquee-board";
import { planMarquee, sendMarquee, type MarqueeCommand } from "../src/features/local-dev-tools/marquee";
import { readCommand } from "../src/shared/local-dev/access";
import { marqueePhrases, type ReviewMode } from "../src/shared/local-dev/marquee";
import { marqueeInputError } from "../src/shared/marquee-input";

const command: Extract<MarqueeCommand, { op: "submit" }> = {
  action: "marquee", op: "submit", requestId: randomUUID(), count: 10, intervalMs: 0, phrase: "cycle", review: "approve",
};
const viewers = Array.from({ length: 12 }, (_, i) => ({ userId: "user-" + i, key: "seat-" + i }));
const active = new Map(viewers.map(v => [v.userId, v.key]));

test("전광판은 준비 문구 번호와 명시적 검수 모드, 취소는 주문 ID만 받는다", async () => {
  const cancel = { action: "marquee", op: "cancel", requestId: randomUUID(), orderId: randomUUID() };
  const read = (value: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value),
  }));
  for (const value of [cancel, command, { ...command, review: "paid", phrase: 0, count: 200, intervalMs: 250 },
    { ...command, review: "reject" }, { ...command, review: "delay" }, { ...command, review: "error" }]) {
    assert.deepEqual(await read(value), value);
  }
  for (const patch of [{ review: undefined }, { review: true }, { review: "toString" }, { review: "real" },
    { phrase: -1 }, { phrase: marqueePhrases.length }, { phrase: 1.5 }, { phrase: "직접 입력" },
    { intervalMs: 249 }, { intervalMs: 10001 }, { count: 0 }, { count: 201 }, { userId: "user-1" },
    { expectedPrice: 1 }, { message: "수박" }]) assert.equal(await read({ ...command, ...patch }), undefined);
  assert.equal(await read({ ...cancel, orderId: "x" }), undefined);
  assert.equal(await read({ ...cancel, userId: "user-1" }), undefined);
});

test("즉시 신청은 계정마다 30P로 준비한 10문구를 순서대로 한 번씩 제출한다", async () => {
  const batch = planMarquee(command, viewers, 0);
  const seen: string[] = [];
  const done = await sendMarquee(batch, active, () => 0, async ({ userId, request }, review) => {
    assert.equal(review, "approve");
    assert.equal(userId, viewers[seen.length].userId);
    assert.equal(request.expectedPrice, 30);
    assert.equal(request.requestId, command.requestId);
    assert.equal(marqueeInputError(request.message), undefined);
    seen.push(request.message);
    return "accepted";
  });
  assert.deepEqual(seen, marqueePhrases);
  assert.equal(done.result.accepted, 10);
  assert.equal(done.remaining.length, 0);
  await sendMarquee(done, active, () => 1, async () => assert.fail());
});

test("모의 검수 네 모드는 공급자 호출이 없고 승인만 구매한다. 지연 3초 동안에도 결제하지 않는다", async () => {
  const calls: string[] = [];
  let purchases = 0;
  async function run(review: ReviewMode) {
    const batch = planMarquee({ ...command, review, count: 1, phrase: 3 }, viewers, 100);
    if (review === "delay") {
      const waiting = await sendMarquee(batch, active, () => 3099, async () => assert.fail());
      assert.equal(waiting.remaining.length, 1);
      assert.equal(waiting.result.delayed, 0);
    }
    return (await sendMarquee(batch, active, () => 3100, async ({ request }, mode) => {
      if (mode === "paid") calls.push(request.message);
      purchases++;
      return "accepted";
    })).result;
  }
  assert.equal((await run("approve")).accepted, 1);
  assert.equal((await run("reject")).rejected, 1);
  assert.equal((await run("error")).failed, 1);
  assert.equal((await run("delay")).delayed, 1);
  assert.equal(purchases, 1);
  assert.deepEqual(calls, []);
  assert.equal((await run("paid")).accepted, 1);
  assert.deepEqual(calls, [marqueePhrases[3]]);
});

test("순차 신청은 인원 부족과 세션 교체를 구분하고 간격 전에 결제하거나 대상을 바꾸지 않는다", async () => {
  const batch = planMarquee({ ...command, intervalMs: 500, count: 5 }, viewers.slice(0, 3), 10);
  assert.equal(batch.result.shortage, 2);
  const first = await sendMarquee(batch, active, () => 10, async () => "poor");
  assert.equal(first.result.poor, 1);
  const next = new Map(active).set("user-1", "new-seat");
  const waiting = await sendMarquee(first, next, () => 509, async () => assert.fail());
  assert.equal(waiting.result.departed, 1);
  const done = await sendMarquee(waiting, next, () => 510, async item => {
    assert.equal(item.userId, "user-2");
    assert.equal(item.request.message, marqueePhrases[2]);
    return "accepted";
  });
  assert.equal(done.remaining.length, 0);
  assert.equal(done.result.accepted, 1);
});

test("게임 시간 65초 이동은 송출 경과로만 계산하고 실제 중단과 구분한다", () => {
  const state = { observedAt: new Date(80_000), checkpointAt: new Date(80_000), workers: { runner: 1000 } };
  const pulse = { workerId: "runner" };
  const frozen = sampleClock(state, new Date(80_000), pulse, 3500);
  assert.deepEqual([frozen.elapsed, frozen.workers.runner], [0, 3500]);
  const next = { ...state, workers: frozen.workers };
  const jump = sampleClock(next, new Date(145_000), pulse, 3600);
  assert.deepEqual([jump.elapsed, jump.paused, jump.changed], [65_000, false, false]);
  const interrupted = sampleClock(next, new Date(145_000), undefined, 6501);
  assert.deepEqual([interrupted.elapsed, interrupted.paused], [0, true]);
});

test("정지 중 같은 전광판 프레임으로 재접속하고 건너뛴 시작음은 울리지 않는다", () => {
  const board = new MarqueeBoard();
  const clock = { version: 1, rate: 0, raceMs: 80_000 };
  board.receive({ revision: 1, serverTimeMs: 80_000, paused: false, active: null, clock }, 0);
  const active = { nickname: "관객", title: null, message: marqueePhrases[0], startedAtMs: 80_000,
    endsAtMs: 110_000, remainingMs: 30_000 };
  board.receive({ revision: 2, serverTimeMs: 80_000, paused: false, active, clock }, 100);
  assert.ok(board.consumeStart(board.current(80_000, 100, clock), true));
  assert.equal(board.current(80_000, 50_000, clock), active);
  const paused = { version: 2, rate: 0, raceMs: 145_000 };
  const third = { revision: 4, serverTimeMs: 145_000, paused: false, clock: paused,
    active: { ...active, message: marqueePhrases[2], startedAtMs: 140_000, endsAtMs: 170_000, remainingMs: 25_000 } };
  for (const at of [50_001, 60_000]) {
    board.receive(third, at);
    const ad = board.current(145_000, at, paused);
    assert.equal(ad?.remainingMs, 25_000);
    assert.equal(board.consumeStart(ad, true), false);
    if (at === 50_001) board.clear();
  }
  const double = { ...paused, rate: 2, version: 3 };
  board.receive({ ...third, clock: double }, 60_000);
  assert.equal(board.current(145_000, 72_499)?.message, marqueePhrases[2]);
  assert.equal(board.current(145_000, 72_500), null);
});
