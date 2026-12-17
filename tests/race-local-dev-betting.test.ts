import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { bettingOpen, controlReservation, distribute, selectBettors, stakeFor } from "../src/features/local-dev-tools/betting";
import { readCommand } from "../src/shared/local-dev/access";
import type { BetOrder } from "../src/shared/local-dev/betting";

const order: BetOrder & { requestId: string } = {
  requestId: randomUUID(), action: "bet", op: "now", raceId: randomUUID(), count: 5,
  stake: 5, distribution: { mode: "random" },
};
const pool = ["a", "b", "c"].map(userId => ({ userId, sessionId: userId, points: 10, entered: false }));

test("베팅은 현재 경기 키와 인원·금액·분포를 검사하고 계정 지정을 거절한다", async () => {
  const read = (body: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  for (const input of [order, { ...order, op: "next", stake: "all", distribution: { mode: "direct", counts: [3, 0, 2] } },
    { ...order, stake: "random", distribution: { mode: "focus", lane: 2, percent: 60 } },
    { action: "bet", op: "pause", reservationId: order.requestId, requestId: randomUUID() }]) {
    assert.deepEqual(await read(input), input);
  }
  for (const patch of [{ count: 201 }, { count: 0 }, { userId: "a" }, { stake: 2 }, { op: "resume" }, { raceId: "" },
    ...[{ mode: "single", lane: 0 }, { mode: "exclude", lane: 11 }, { mode: "focus", lane: 2, percent: 100 },
      { mode: "direct", counts: [4] }, { mode: "direct", counts: [6, -1] }, { mode: "random", lane: 1 }]
      .map(distribution => ({ distribution }))]) {
    assert.equal(await read({ ...order, ...patch }), undefined);
  }
});

test("고정·전액·잔액 이내 랜덤과 지정·집중·제외·직접 인원 분포", () => {
  const high = (n: number) => n - 1;
  assert.deepEqual(stakeFor(10, 75, high), { allIn: false, amount: 10 });
  assert.deepEqual(stakeFor("all", 75, high), { allIn: true, amount: 75 });
  assert.equal(stakeFor("random", 8, high).amount, 5);
  assert.equal(stakeFor("random", 2, high).amount, 1);
  assert.deepEqual(distribute({ mode: "random" }, 2, 8, high), [8, 8]);
  assert.deepEqual(distribute({ mode: "single", lane: 2 }, 2, 8, high), [2, 2]);
  assert.deepEqual(distribute({ mode: "direct", counts: [1, 0, 2] }, 3, 8, high), [1, 3, 3]);
  const focus = distribute({ mode: "focus", lane: 3, percent: 70 }, 20, 8, high);
  assert.equal(focus.filter(lane => lane === 3).length, 14);
  assert.deepEqual(distribute({ mode: "exclude", lane: 8 }, 2, 8, high), [7, 7]);
  assert.deepEqual(distribute({ mode: "exclude", lane: 1 }, 2, 8, () => 0), [2, 2]);
});

test("부족·이미 참여·잔액 부족은 계정 추가 없이 보고하며 차기 경기에는 이전 참여자를 허용한다", () => {
  assert.equal(selectBettors(pool, order).shortage, 2);
  const mixed = [{ ...pool[0], entered: true }, { ...pool[1], points: 4 }, pool[2]];
  assert.deepEqual(selectBettors(mixed, order), {
    targets: [{ userId: "c", sessionId: "c" }], shortage: 4, duplicate: 1, poor: 1,
  });
  assert.equal(selectBettors(mixed, { ...order, count: 1 }).duplicate, 0);
  assert.equal(selectBettors(mixed, { ...order, op: "next" }).targets.length, 2);
  assert.equal(pool.length, 3);
});

test("일시정지와 재개는 예약 키·대상을 보존하고 중지 후에는 재개할 수 없다", () => {
  const current = { order, paused: false, targets: selectBettors(pool, order).targets };
  const pause = { action: "bet", op: "pause", reservationId: order.requestId, requestId: randomUUID() } as const;
  const paused = controlReservation(current, pause);
  assert.deepEqual(paused, { ...current, paused: true });
  assert.throws(() => controlReservation(paused, pause));
  assert.throws(() => controlReservation(paused, { ...pause, op: "stop", reservationId: randomUUID() }));
  assert.deepEqual(controlReservation(paused, { ...pause, op: "resume" }), current);
  const stopped = controlReservation(paused, { ...pause, op: "stop" });
  assert.equal(stopped, undefined);
  assert.throws(() => controlReservation(stopped, { ...pause, op: "resume" }));
});

test("현재 경기와 예약은 마감 직전만 허용하고 정각과 종료 후에는 접수하지 않는다", () => {
  const race = { status: "BETTING", bettingEndsAt: new Date(1000) };
  assert.equal(bettingOpen(race, new Date(999)), true);
  assert.equal(bettingOpen(race, new Date(1000)), false);
  assert.equal(bettingOpen(race, new Date(1001)), false);
  assert.equal(bettingOpen({ ...race, status: "LOCKED" }, new Date(999)), false);
});
