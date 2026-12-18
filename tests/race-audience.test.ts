import { createQueryClient } from "../src/shared/lib/query/client";
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { seatOutfit } from "../src/features/arena-playback/audience-avatar";
import { seatLabelPosition, watchSeatName } from "../src/features/arena-playback/audience-titles";
import { createSeatedAudience, seats as arenaSeats } from "../src/features/arena-playback/seating";
import { audienceSeatOrder, audienceSeats, seatAudience } from "../src/features/arena-playback/audience";

const members = Array.from({ length: 13 }, (_, i) => ({
  key: String(i + 1), order: i + 1, avatar: "default", title: null,
}));

test("관중석은 확인된 게스트만 익명으로 표시하고 계정의 기본 헬멧과 장착 외형을 유지한다", () => {
  const catalog = [
    { id: "default", name: "기본 헬멧", kind: "avatar", source: "free", grade: "basic" },
    { id: "avatar-cap", name: "모자 쓴 관전자", kind: "avatar", source: "free", grade: "basic" },
  ] as const;
  const cap = { ...members[1], avatar: "avatar-cap" };
  const guest = { ...members[2], avatar: "anonymous" };
  const audience = createSeatedAudience();
  assert.ok(audience.receivePending({ proof: "pending" }));
  assert.ok(audience.receive({ type: "snapshot", sequence: 2, members: [members[0], cap] }));
  assert.equal(audience.getSnapshot()?.selfKey, undefined);
  assert.equal(audience.getPlacement()?.seats.filter(Boolean).length, 2);
  assert.ok(audience.receiveSelf({ key: guest.key, proof: "pending" }));
  assert.ok(audience.receive({ type: "snapshot", sequence: 3, members: [members[0], cap, guest] }));
  const looks = audience.getPlacement()!.seats.flatMap(m => m ? [seatOutfit(catalog, m)] : []);
  assert.equal(looks.length, 3);
  assert.equal(looks[0].avatar, catalog[0]);
  assert.equal(looks[1].avatar, catalog[1]);
  assert.equal(looks[2].avatar.name, "익명 관중");
  assert.equal(looks[2].title, undefined);
  assert.ok(!("id" in looks[2].avatar));
  assert.equal(seatOutfit(catalog, { ...members[1], avatar: "unknown" }).avatar, catalog[0]);
});

test("좌석 좌표는 정면 중앙부터 양옆으로, 측면은 전광판 쪽부터 나열한다", () => {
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

test("실제 관중석은 3명·8명을 분산하고 69석이 차면 70번째 본인만 마지막 자리를 보장한다", () => {
  const roster = Array.from({ length: 70 }, (_, i) => ({ ...members[0], key: String(i + 1), order: i + 1 }));
  for (const [count, front, side] of [[3, 1, 1], [8, 4, 2], [69, 33, 18], [70, 33, 18]]) {
    const audience = createSeatedAudience();
    assert.ok(audience.receiveSelf({ key: String(count), proof: "proof" }));
    assert.ok(audience.receive({ type: "snapshot", sequence: 1, members: roster.slice(0, count) }));
    const { seats, waiting } = audience.getPlacement()!;
    const occupied = seats.flatMap((member, i) => member ? [arenaSeats[i].section] : []);
    assert.equal(occupied.filter(section => section === "front").length, front);
    for (const sideName of ["left", "right"]) assert.equal(occupied.filter(section => section === sideName).length, side);
    assert.deepEqual(roster.slice(0, Math.min(count, 8)).map(m => audience.getSection(m.key)),
      ["front", "left", "right", "front", "front", "left", "right", "front"].slice(0, count));
    assert.deepEqual(seats.filter(Boolean).map(m => m!.order).sort((a, b) => a - b),
      [...roster.slice(0, Math.min(count - 1, 68)).map(m => m.order), count]);
    assert.deepEqual([...waiting], count === 70 ? [["69", "left"]] : []);
  }
});

test("퇴장으로 생긴 여러 빈자리 중 배정 순서가 빠른 자리부터 재입장자를 앉힌다", () => {
  const audience = createSeatedAudience();
  assert.ok(audience.receiveSelf({ key: "1", proof: "proof" }));
  assert.ok(audience.receive({ type: "snapshot", sequence: 1, members: members.slice(0, 8) }));
  const original = audience.getPlacement()!.seats;
  for (const [sequence, key] of [[2, "4"], [3, "2"]] as const) {
    assert.ok(audience.receive({ type: "leave", sequence, key }));
  }
  assert.ok(audience.receive({ type: "join", sequence: 4, member: members[8] }));
  assert.equal(audience.getPlacement()!.seats[1], null);
  assert.equal(audience.getPlacement()!.seats[33]?.key, "9");
  assert.ok(audience.receive({ type: "join", sequence: 5, member: members[9] }));
  assert.deepEqual(audience.getPlacement()!.seats, original.map(m =>
    m?.key === "2" ? members[8] : m?.key === "4" ? members[9] : m));
});

test("10석 13명의 세 창은 본인을 보장하고 1번 퇴장 후 그 자리만 채운다", () => {
  const priority = audienceSeatOrder(audienceSeats([6], [2]));
  assert.deepEqual(priority, [0, 6, 7, 1, 2, 8, 9, 3, 4, 5]);
  const cases = [
    { self: "2", before: "1 4 5 8 9 10 2 3 6 7", after: "11 4 5 8 9 10 2 3 6 7", waiting: ["11", "12", "13"] },
    { self: "11", before: "1 4 5 8 9 11 2 3 6 7", after: "10 4 5 8 9 11 2 3 6 7", waiting: ["10", "12", "13"] },
    { self: "13", before: "1 4 5 8 9 13 2 3 6 7", after: "10 4 5 8 9 13 2 3 6 7", waiting: ["10", "11", "12"] },
  ];
  const views = cases.map(({ self }) => seatAudience(members, self, priority));
  for (const [i, { self, before, after, waiting }] of cases.entries()) {
    const view = views[i];
    assert.deepEqual(view.seats.map(m => m?.key), before.split(" "));
    assert.equal(view.seats.length + view.waiting.size, 13);
    assert.deepEqual([...view.waiting.keys()], waiting);
    assert.equal(view.waiting.get("11"), self === "11" ? undefined : "left");
    assert.equal(view.waiting.get("12"), "right");
    const next = seatAudience(members.slice(1), self, priority, view);
    assert.deepEqual(next.seats.map(m => m?.key), after.split(" "));
    assert.equal(next.seats.length + next.waiting.size, 12);
    assert.deepEqual([...next.waiting.keys()], waiting.slice(1));
    assert.deepEqual(next.seats.slice(1), view.seats.slice(1));
    const equipped = members.slice(1).map(m => m.key === self ? { ...m, avatar: "avatar-cap" } : m);
    const updated = seatAudience(equipped, self, priority, next);
    assert.deepEqual(updated.seats.map(m => m?.key), after.split(" "));
    assert.equal(updated.seats.find(m => m?.key === self)?.avatar, "avatar-cap");
  }
});

test("한 자리도 본인을 우선하고 퇴장 후 빈칸은 다음 입장자가 채운다", () => {
  const one = seatAudience(members, "13", [0]);
  assert.deepEqual(one.seats, [members[12]]);
  assert.equal(one.waiting.size, 12);
  assert.deepEqual(seatAudience([], "13", [0], one), { seats: [null], waiting: new Map() });
  const full = seatAudience(members.slice(0, 3), "2", [0, 1, 2]);
  const sparse = seatAudience(members.slice(1, 3), "2", [0, 1, 2], full);
  assert.deepEqual(sparse.seats.map(m => m?.key), [undefined, "2", "3"]);
  assert.deepEqual(seatAudience(members.slice(1, 4), "2", [0, 1, 2], sparse).seats.map(m => m?.key), ["4", "2", "3"]);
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
  const client = createQueryClient();
  const start = (key: string) => watchSeatName(client, key, nickname => shown.push(nickname));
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
  const stop = watchSeatName(createQueryClient(), "A", name => shown.push(name));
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

test("69석 중복 창과 대기자 두 명은 마지막 퇴장 때만 한 자리씩 승계한다", () => {
  const roster = Array.from({ length: 71 }, (_, i) => ({ ...members[0], key: String(i + 1), order: i + 1 }));
  // In geometry order: 33 front seats, then 18 left/right pairs. The last two seats are both on the sides.
  const expected = [
    1, 4, 5, 8, 9, 12, 13, 16, 17, 20, 21, 24, 25, 28, 29, 32, 33, 36, 37, 40, 41, 44, 45, 48, 49, 52, 53, 56, 57, 60, 61, 64, 65,
    2, 3, 6, 7, 10, 11, 14, 15, 18, 19, 22, 23, 26, 27, 30, 31, 34, 35, 38, 39, 42, 43,
    46, 47, 50, 51, 54, 55, 58, 59, 62, 63, 66, 67, 68, 69,
  ];
  const tabs = [1, 1, 2, 3, 70, 70, 71].map((id, index) => {
    const tab = createSeatedAudience();
    const proof = "tab-" + index;
    assert.ok(tab.receivePending({ proof }));
    const snapshot = { type: "snapshot", sequence: 71, members: roster };
    assert.ok(tab.receive(snapshot));
    assert.deepEqual(tab.getPlacement()!.seats.map(m => m?.order), expected);
    assert.equal(tab.getCheerProof(), undefined);
    assert.ok(tab.receiveSelf({ key: String(id), proof }));
    assert.ok(tab.receive(snapshot));
    assert.equal(tab.getCheerProof(), proof);
    return tab;
  });
  const observer = tabs[3];
  const overflowSeat = tabs[6].getSelfSeat();
  assert.equal(overflowSeat, arenaSeats[68]);
  const check = (waiting: string[]) => {
    assert.deepEqual(observer.getPlacement()!.seats.map(m => m?.order), expected);
    assert.equal(tabs[6].getSelfSeat(), overflowSeat);
    assert.deepEqual([...observer.getPlacement()!.waiting.keys()], waiting);
    for (const tab of tabs) {
      const state = tab.getSnapshot();
      if (!state) continue;
      const seated = tab.getPlacement()!.seats.map(m => m?.key);
      assert.equal(new Set(seated).size, 69);
      assert.equal(seated.filter(key => key === state.selfKey).length, 1);
    }
  };
  check(["70", "71"]);
  tabs[0].clear();
  check(["70", "71"]);
  for (const id of [1, 2]) {
    tabs[id].clear();
    for (const tab of tabs.slice(id + 1)) {
      assert.ok(tab.receive({ type: "leave", sequence: 71 + id, key: String(id) }));
    }
    expected[id === 1 ? 0 : 33] = 69 + id;
    check(id === 1 ? ["71"] : []);
  }
  const returning = { ...roster[0], key: "new", order: 72 };
  for (const tab of tabs.slice(3)) assert.ok(tab.receive({ type: "join", sequence: 74, member: returning }));
  assert.ok(tabs[0].receiveSelf({ key: "new", proof: "new-tab" }));
  assert.ok(tabs[0].receive({ type: "snapshot", sequence: 74, members: [...roster.slice(2), returning] }));
  check(["new"]);
  assert.deepEqual([...tabs[0].getPlacement()!.waiting.keys()], ["71"]);
});

test("내 시점은 현재 명단의 본인 키만 사용하고 확인 중·회수·재접속 때 이전 자리를 버린다", () => {
  const store = createSeatedAudience();
  const snapshot = { type: "snapshot", sequence: 1, members };
  assert.ok(store.receivePending({ proof: "pending" }));
  assert.ok(store.receive(snapshot));
  assert.equal(store.getSelfSeat(), undefined);
  assert.ok(store.receiveSelf({ key: "2", proof: "pending" }));
  assert.equal(store.getSelfSeat(), undefined);
  assert.ok(store.receive(snapshot));
  assert.equal(store.getSelfSeat(), arenaSeats[33]);
  assert.ok(store.receiveTransition({ key: null }));
  assert.equal(store.getSelfSeat(), undefined);
  assert.ok(store.receive(snapshot));
  assert.equal(store.getSelfSeat(), undefined);
  assert.ok(store.receiveTransition({ key: "3" }));
  assert.equal(store.getSelfSeat(), undefined);
  assert.ok(store.receive(snapshot));
  assert.equal(store.getSelfSeat(), arenaSeats[34]);
  store.clear();
  assert.equal(store.getSelfSeat(), undefined);
  assert.ok(store.receiveSelf({ key: "new", proof: "rejoined" }));
  assert.equal(store.receive(snapshot), false);
  assert.equal(store.getSelfSeat(), undefined);
  const full = Array.from({ length: 70 }, (_, i) => ({ ...members[0], order: i + 1, key: String(i + 1) }));
  assert.ok(store.receive({ ...snapshot, members: [...full, { ...members[0], order: 71, key: "new" }] }));
  assert.equal(store.getSelfSeat(), arenaSeats[68]);
  assert.equal(store.getPlacement()?.seats[68]?.key, "new");
});
