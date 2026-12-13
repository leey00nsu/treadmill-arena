import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { seatLabelPosition, watchSeatName } from "../src/features/arena-playback/audience-titles";
import { audienceSeats, seatAudience } from "../src/features/arena-playback/audience";

const members = Array.from({ length: 13 }, (_, i) => ({
  key: String(i + 1), order: i + 1, avatar: "default", title: null,
}));

test("정면 중앙에서 양옆으로 채운 뒤 측면을 교대로 배치한다", () => {
  const seats = audienceSeats([5, 4], [2, 1]);
  assert.deepEqual(seats.slice(0, 9).map(s => [s.section, s.row, s.column]), [
    ["front", 0, 2], ["front", 0, 1], ["front", 0, 3], ["front", 0, 0], ["front", 0, 4],
    ["front", 1, 2], ["front", 1, 1], ["front", 1, 3], ["front", 1, 0],
  ]);
  assert.deepEqual(seats.slice(9), [
    { section: "left", row: 0, column: 0 }, { section: "right", row: 0, column: 0 },
    { section: "left", row: 0, column: 1 }, { section: "right", row: 0, column: 1 },
    { section: "left", row: 1, column: 0 }, { section: "right", row: 1, column: 0 },
  ]);
});

test("10석 13명의 세 창은 본인을 보장하고 1번 퇴장 후 그 자리만 채운다", () => {
  const capacity = audienceSeats([6], [2]).length;
  assert.equal(capacity, 10);
  const cases = [
    { self: "2", before: "1 2 3 4 5 6 7 8 9 10", after: "11 2 3 4 5 6 7 8 9 10", waiting: ["11", "12", "13"] },
    { self: "11", before: "1 2 3 4 5 6 7 8 9 11", after: "10 2 3 4 5 6 7 8 9 11", waiting: ["10", "12", "13"] },
    { self: "13", before: "1 2 3 4 5 6 7 8 9 13", after: "10 2 3 4 5 6 7 8 9 13", waiting: ["10", "11", "12"] },
  ];
  const views = cases.map(({ self }) => seatAudience(members, self, capacity));
  for (const [i, { self, before, after, waiting }] of cases.entries()) {
    const view = views[i];
    assert.deepEqual(view.seats.map(m => m?.key), before.split(" "));
    assert.equal(view.seats.length + view.waiting.size, 13);
    assert.deepEqual([...view.waiting.keys()], waiting);
    assert.equal(view.waiting.get("11"), self === "11" ? undefined : "left");
    assert.equal(view.waiting.get("12"), "right");
    const next = seatAudience(members.slice(1), self, capacity, view);
    assert.deepEqual(next.seats.map(m => m?.key), after.split(" "));
    assert.equal(next.seats.length + next.waiting.size, 12);
    assert.deepEqual([...next.waiting.keys()], waiting.slice(1));
    assert.deepEqual(next.seats.slice(1), view.seats.slice(1));
    const equipped = members.slice(1).map(m => m.key === self ? { ...m, avatar: "avatar-cap" } : m);
    const updated = seatAudience(equipped, self, capacity, next);
    assert.deepEqual(updated.seats.map(m => m?.key), after.split(" "));
    assert.equal(updated.seats.find(m => m?.key === self)?.avatar, "avatar-cap");
  }
});

test("한 자리도 본인을 우선하고 퇴장 후 빈칸은 다음 입장자가 채운다", () => {
  const one = seatAudience(members, "13", 1);
  assert.deepEqual(one.seats, [members[12]]);
  assert.equal(one.waiting.size, 12);
  assert.deepEqual(seatAudience([], "13", 1, one), { seats: [null], waiting: new Map() });
  const full = seatAudience(members.slice(0, 3), "2", 3);
  const sparse = seatAudience(members.slice(1, 3), "2", 3, full);
  assert.deepEqual(sparse.seats.map(m => m?.key), [undefined, "2", "3"]);
  assert.deepEqual(seatAudience(members.slice(1, 4), "2", 3, sparse).seats.map(m => m?.key), ["4", "2", "3"]);
});

test("마우스 이동과 퇴장 후 지연된 응답을 버리고 같은 좌석 재진입 때 새 이름을 확인한다", async t => {
  const calls: { path: string; signal: AbortSignal; resolve: (response: Response) => void }[] = [];
  t.mock.method(globalThis, "fetch", (path: string, init: RequestInit) => {
    assert.equal(init.credentials, "omit");
    assert.equal(init.cache, "no-store");
    const { promise, resolve } = Promise.withResolvers<Response>();
    calls.push({ path, signal: init.signal!, resolve });
    return promise;
  });
  const shown: (string | null)[] = [];
  const start = (key: string) => watchSeatName(key, nickname => shown.push(nickname));
  const leave = start("A");
  leave();
  const next = start("B");
  assert.ok(calls[0].signal.aborted);
  calls[1].resolve(Response.json({ nickname: "졸린민들레#508" }));
  await setImmediate();
  calls[0].resolve(Response.json({ nickname: "코드오랑우탄" }));
  await setImmediate();
  assert.deepEqual(shown, ["졸린민들레#508"]);
  next();
  const again = start("A");
  calls[2].resolve(Response.json({ nickname: "빨간사과" }));
  await setImmediate();
  again();
  const gone = start("A");
  gone();
  calls[3].resolve(Response.json({ nickname: "떠난이름" }));
  await setImmediate();
  assert.deepEqual(shown, ["졸린민들레#508", "빨간사과"]);
  assert.deepEqual(calls.map(c => c.path), ["A", "B", "A", "A"].map(k => "/api/races/audience?key=" + k));
});

test("호버 중 만료·게스트·조회 실패는 이름을 숨기고 응답 없는 좌석도 떠나면 취소한다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const responses = [
    Response.json({ nickname: "관객#01234567" }), new Response(null, { status: 204 }),
    Response.json({ nickname: "private@example.invalid" }), new Response(null, { status: 503 }),
  ];
  let pending: AbortSignal | undefined;
  t.mock.method(globalThis, "fetch", async (_path: string, init: RequestInit) => {
    if (responses.length) return responses.shift();
    pending = init.signal!;
    return new Promise(() => {});
  });
  const shown: (string | null)[] = [];
  const stop = watchSeatName("A", name => shown.push(name));
  for (let i = 0; i < 4; i++) {
    await setImmediate();
    t.mock.timers.tick(4000);
  }
  stop();
  assert.ok(pending?.aborted);
  assert.deepEqual(shown, ["관객#01234567", null, null, null]);
});

test("이름표는 실측 폭으로 양 가장자리 안쪽에 맞추고 위가 좁으면 아래에 둔다", () => {
  assert.deepEqual(seatLabelPosition(12, 70, 94, 288, 220, 192, 22), { left: 4, right: 196, top: 43, bottom: 65 });
  assert.deepEqual(seatLabelPosition(276, 12, 44, 288, 220, 192, 22), { left: 92, right: 284, top: 49, bottom: 71 });
  assert.deepEqual(seatLabelPosition(135, 80, 104, 288, 220, 332, 22), { left: 4, right: 284, top: 53, bottom: 75 });
});
