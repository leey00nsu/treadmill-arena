import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";
import { audienceTitles } from "../src/features/arena-playback/audience-titles";
import { audienceSeatOrder, audienceSeats, seatAudience } from "../src/features/arena-playback/audience";
import { bubblePosition, CheerBoard } from "../src/features/arena-playback/cheer-board";
import { nextCheerChoice, type CheerChoice } from "../src/features/arena-playback/cheer-selection";
import { receiveReaction } from "../src/features/arena-playback/controller";
import { GoldenBoard } from "../src/features/arena-playback/golden-board";
import { createSeatedAudience } from "../src/features/arena-playback/seating";
import { SpectatorMotion } from "../src/features/arena-playback/spectator-motion";
import { createArenaSync } from "../src/features/arena-playback/sync";
import { EffectAudio } from "../src/shared/ui/pixel/effect-audio";

const sync = createArenaSync().receive({
  raceId: "race", roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 1, sequence: 4, status: "RACING", serverTime: new Date(0).toISOString(),
  raceStartsAt: new Date(0).toISOString(), raceEndsAt: new Date(60000).toISOString(),
  bettingOpen: false, bettingEndsAt: new Date(0).toISOString(),
  track: getTrackSettings("STANDARD"), timing: raceTiming(3600, 2),
  entries: ["수박", "러버덕", "미니카", "콜라 캔"].map((name, laneIndex) => ({ name, racerId: name, laneIndex })),
}, 0)!;

const members = Array.from({ length: 40 }, (_, i) => ({
  key: String(i + 1), order: i + 1, avatar: "default", title: null,
}));

function cheer(sequence: number, senderKey = String(sequence), accepted = 0) {
  return { raceId: "race", sequence, racerId: "수박", phrase: "WIN", senderKey, serverTime: new Date(accepted).toISOString() };
}

test("이번 경기 내 베팅을 응원하고 조회가 늦어도 직접 고른 응원 대상을 유지한다", () => {
  const alive = new Set<string>();
  assert.equal(nextCheerChoice(null, "race", "A", undefined, alive), null);
  assert.equal(nextCheerChoice(null, "race", null, "수박", alive), null);
  const initial = nextCheerChoice(null, "race", "A", "수박", alive);
  assert.deepEqual(initial, { raceId: "race", scope: "A", kind: "bet", racerId: "수박" });
  // 관찰 중인 러버덕의 탈락과 재조회는 실제 베팅으로 정한 응원 대상을 바꾸지 않는다.
  const observedOut = new Set(["러버덕"]);
  const refreshing = nextCheerChoice(initial, "race", undefined, undefined, observedOut);
  assert.deepEqual(nextCheerChoice(refreshing, "race", "A", "수박", observedOut), initial);
  assert.deepEqual(nextCheerChoice(initial, "race", "B", "미니카", alive),
    { raceId: "race", scope: "B", kind: "bet", racerId: "미니카" });
  assert.equal(nextCheerChoice(initial, "next", "A", undefined, alive), null);

  const manual: CheerChoice = { raceId: "race", scope: undefined, kind: "manual", racerId: "러버덕" };
  const confirmed = nextCheerChoice(manual, "race", "A", "수박", alive);
  assert.deepEqual(confirmed, { ...manual, scope: "A" });
  const loading = nextCheerChoice(confirmed, "race", undefined, undefined, alive);
  assert.deepEqual(nextCheerChoice(loading, "race", "A", "수박", alive), confirmed);
  assert.equal(nextCheerChoice(confirmed, "race", null, undefined, alive), null);
  assert.equal(nextCheerChoice(confirmed, "race", "B", undefined, alive), null);
  assert.equal(nextCheerChoice(confirmed, "next", "A", undefined, alive), null);
});

test("탈락 후 재조회로 베팅 대상에 복귀하지 않고 새 계정과 새 경기에서는 다시 초기화한다", () => {
  const out = new Set(["러버덕"]);
  assert.equal(nextCheerChoice(null, "race", "A", "러버덕", out), null);
  const manual: CheerChoice = { raceId: "race", scope: "A", kind: "manual", racerId: "러버덕" };
  const lost = nextCheerChoice(manual, "race", "A", "수박", out);
  assert.deepEqual(lost, { raceId: "race", scope: "A", kind: "lost", racerId: null });
  assert.deepEqual(nextCheerChoice(lost, "race", "A", "수박", out), lost);
  assert.deepEqual(nextCheerChoice(lost, "race", "B", "미니카", out),
    { raceId: "race", scope: "B", kind: "bet", racerId: "미니카" });
  const next = nextCheerChoice(lost, "next", "A", "수박", out);
  assert.deepEqual(next, { raceId: "next", scope: "A", kind: "bet", racerId: "수박" });
  assert.equal(nextCheerChoice(next, "next", "A", "수박", new Set(["수박"]))?.kind, "lost");
});

test("전송 지연에 따라 남은 시간만 표시하고 만료·중복·다른 경기에는 환호하지 않는다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  board.setAudience({ members, sequence: 40, selfKey: "1" });
  let sounds = 0;
  for (const [i, elapsed] of [0, 1000, 2499, 2500, 2501].entries()) {
    t.mock.timers.tick(elapsed - Date.now());
    const event = cheer(i + 1);
    if (board.receive(event, sync)) sounds++;
    if (board.receive(event, sync)) sounds++;
    const remaining = [2500, 1500, 1, 0, 0][i];
    assert.deepEqual(board.getSnapshot().map(b => b.until - Date.now()), Array(remaining ? i + 1 : 0).fill(remaining));
  }
  assert.equal(sounds, 3);
  assert.equal(board.receive({ ...cheer(6), raceId: "other" }, sync), false);
  t.mock.timers.tick(59_999 - Date.now());
  assert.ok(board.receive(cheer(7, "7", 59999), sync));
  t.mock.timers.tick(1);
  assert.deepEqual(board.getSnapshot(), []);
  assert.equal(board.receive(cheer(8, "8", 59999), sync), false);
});

test("같은 문구 10건·40건은 각각 두 정점과 중간 착지, 발신자별 입자와 독립 말풍선을 유지한다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  board.setAudience({ members, sequence: 40, selfKey: "40" });
  for (let i = 1; i <= 40; i++) {
    assert.ok(board.receive(cheer(i), sync));
    if (i === 10 || i === 40) {
      assert.deepEqual(board.getSnapshot().map(b => b.senderKey), members.slice(0, i).map(m => m.key));
      assert.deepEqual(members.filter(m => board.motion(m.key, 0)).map(m => m.order),
        Array.from({ length: i }, (_, j) => j + 1));
    }
  }
  for (const [at, lift, burst] of [
    [0, 0, 0], [124, 0, 0], [125, 0.465, 1], [250, 0.62, 2], [375, 0.465, 3],
    [500, 0, 0], [625, 0.465, 1], [750, 0.62, 2], [875, 0.465, 3], [999, 0.465, 3],
  ]) {
    t.mock.timers.tick(at - Date.now());
    for (const { key } of members) {
      const pose = board.motion(key, at)!;
      assert.ok(Math.abs(pose.lift - lift) < 1e-8);
      assert.equal(pose.burst, burst);
    }
  }
  t.mock.timers.tick(1);
  for (const { key } of members) {
    assert.equal(board.motion(key, 1000), undefined);
    assert.equal(board.motion(key, 250), undefined);
  }
  assert.equal(board.receive(cheer(40), sync), false);
  t.mock.timers.tick(1499);
  assert.equal(board.getSnapshot().length, 40);
  t.mock.timers.tick(1);
  assert.deepEqual(board.getSnapshot(), []);
});

test("충돌보다 큰 개인 점프와 입자를 우선하고 동작 줄이기는 진행·신규 응원 모두 말풍선만 남긴다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  const crowd = new SpectatorMotion();
  const frame = { status: "RACING" as const, remaining: -2000, occupied: members, reduced: false,
    sample: { complete: false, eliminations: [] }, impacts: [] };
  board.setAudience({ members, sequence: 40, selfKey: "1" });
  crowd.update({ ...frame, at: 0 });
  assert.ok(board.receive(cheer(1), sync));
  crowd.update({ ...frame, at: 50, impacts: [
    { tick: 120, points: [{ level: "max", point: { x: 0, y: 1, z: 4 } }] },
  ] });
  t.mock.timers.tick(250);
  crowd.update({ ...frame, at: 250 });
  assert.deepEqual(crowd.pose("1", board), { lift: 0.62, pixels: 0, lean: 0, burst: 2 });
  assert.ok(members.slice(1).every(m => !crowd.pose(m.key, board).burst && crowd.pose(m.key, board).lift <= 0.22));
  board.setReduced(true);
  crowd.update({ ...frame, at: 250, reduced: true });
  for (const { key } of members) {
    assert.deepEqual(crowd.pose(key, board), { lift: 0, pixels: 0, lean: 0, burst: 0 });
  }
  assert.ok(board.receive(cheer(2, "2", 250), sync));
  board.setReduced(false);
  crowd.update({ ...frame, at: 750 });
  assert.equal(board.motion("1", 750), undefined);
  assert.equal(board.motion("2", 750), undefined);
  assert.deepEqual(board.getSnapshot().map(b => b.until), [2500, 2750]);
  t.mock.timers.tick(500);
  assert.ok(board.receive(cheer(3, "3", 750), sync));
  assert.equal(board.motion("3", 1000)?.burst, 2);
  crowd.update({ ...frame, at: 1500, impacts: [
    { tick: 210, points: [{ level: "heavy", point: { x: -1.26, y: 1, z: 4 } }] },
  ] });
  assert.equal(crowd.pose("3", board).burst, 2);
  crowd.update({ ...frame, at: 1875 });
  assert.ok(crowd.pose("3", board).lift <= 0.16);
  board.clear();
  assert.equal(board.motion("3", 1000), undefined);
});

test("지연 도착한 응원은 두 번째 점프만 남고 퇴장·자리 재사용 후에는 바로 사라진다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 750 });
  const board = new CheerBoard(Date.now);
  board.setAudience({ members, sequence: 40, selfKey: "2" });
  assert.ok(board.receive(cheer(1), sync));
  assert.deepEqual(board.motion("1", 750), { lift: 0.62, burst: 2 });
  board.setAudience({ members: members.slice(1), sequence: 41, selfKey: "2" });
  assert.equal(board.motion("1", 750), undefined);
  assert.equal(board.motion("2", 750), undefined);
  assert.deepEqual(board.getSnapshot(), []);
});

test("10석 13명 세 창에서 11번 응원은 대기 방향 또는 본인 좌석만 반응하고 교체 후 수명을 유지한다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const initial = members.slice(0, 13);
  const after = initial.slice(1);
  const priority = audienceSeatOrder(audienceSeats([6], [2]));
  const windows = [
    ["2",  [1,4,5,8,9,10,2,3,6,7], [11,4,5,8,9,10,2,3,6,7]],
    ["11", [1,4,5,8,9,11,2,3,6,7], [10,4,5,8,9,11,2,3,6,7]],
    ["13", [1,4,5,8,9,13,2,3,6,7], [10,4,5,8,9,13,2,3,6,7]],
  ] as const;
  const views = windows.map(([selfKey, before, expected]) => {
    const board = new CheerBoard(Date.now);
    const placement = seatAudience(initial, selfKey, priority);
    board.setAudience({ selfKey, members: initial, sequence: 13 });
    assert.deepEqual(placement.seats.map(m => m?.order), before);
    assert.ok(board.receive({ ...cheer(1, "11"), nickname: "관객#01234567" }, sync));
    assert.equal(placement.waiting.get("11"), selfKey === "11" ? undefined : "left");
    assert.deepEqual(placement.seats.filter(m => board.motion(m!.key, 250)?.burst).map(m => m?.key),
      selfKey === "11" ? ["11"] : []);
    assert.ok(board.receive(cheer(2, "1"), sync));
    return { board, selfKey, placement, expected };
  });
  t.mock.timers.tick(1000);
  for (const { board, selfKey, placement, expected } of views) {
    board.setAudience({ selfKey, members: after, sequence: 14 });
    const updated = seatAudience(after, selfKey, priority, placement);
    assert.deepEqual(updated.seats.map(m => m?.order), expected);
    assert.equal(updated.waiting.get("11"), selfKey === "13" ? "left" : undefined);
    assert.equal(board.receive(cheer(3, "1"), sync), false);
    assert.equal(board.receive(cheer(1, "11"), sync), false);
    assert.equal(board.motion(updated.seats[0]!.key, 1000), undefined);
    assert.deepEqual(board.getSnapshot().map(b => [b.senderKey, b.nickname, b.until - Date.now()]), [["11", "관객#01234567", 1500]]);
  }
  t.mock.timers.tick(1500);
  for (const { board } of views) assert.deepEqual(board.getSnapshot(), []);
});

const beast = { id: "title-beast", name: "야수의 심장", kind: "title", grade: "common",
  price: 20, source: "shop", endsAt: null } as const;
const vip = { ...beast, id: "title-vip", name: "VIP 관전자", grade: "legendary", price: 400 } as const;
const titled = [{ ...members[0], title: beast.id }, members[1], { ...members[2], title: vip.id }];

test("두 발신자의 닉네임은 발행 시점에 고정하고 칭호만 현재 장착과 동기화한다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  const catalog = [vip, { ...beast, id: "title-duck", name: "러버덕 집사" }, { ...beast, id: "title-newton", name: "뉴턴의 후예" }];
  let roster = [{ ...members[0], title: "title-duck" }, members[1], { ...members[2], title: "title-vip" }];
  board.setAudience({ members: roster, selfKey: "1", sequence: 3 });
  const shown = () => {
    const live = board.getSnapshot();
    const { seat, bubbles } = audienceTitles(catalog, roster, live, { key: "1", pointerType: "mouse" });
    assert.equal(seat, undefined);
    return live.map(e => [bubbles.get(e.sequence)?.name, e.nickname, e.name, e.phrase, e.until]);
  };
  for (const nickname of [null, {}, "private@example.invalid"]) {
    assert.equal(board.receive({ ...cheer(1), nickname }, sync), false);
  }
  const first = { ...cheer(1), nickname: "코드오랑우탄" };
  assert.equal(board.receive(first, sync), "cheer");
  assert.equal(board.receive({ ...cheer(2), nickname: "가나다라마바사아자차", phrase: "BOO" }, sync), "boo");
  assert.equal(board.receive(cheer(3), sync), "cheer"); // Legacy event without a nickname.
  assert.deepEqual(shown(), [
    ["러버덕 집사", "코드오랑우탄", "수박", "WIN", 2500],
    [undefined, "가나다라마바사아자차", "수박", "BOO", 2500],
    ["VIP 관전자", undefined, "수박", "WIN", 2500],
  ]);
  first.nickname = "빨간사과";
  roster = [{ ...members[0], title: "title-newton" }, members[1], roster[2]];
  board.setAudience({ members: roster, selfKey: "1", sequence: 4 });
  assert.equal(board.receive(first, sync), false);
  t.mock.timers.tick(2499);
  assert.deepEqual(shown()[0], ["뉴턴의 후예", "코드오랑우탄", "수박", "WIN", 2500]);
  t.mock.timers.tick(1);
  assert.deepEqual(board.getSnapshot(), []);
  t.mock.timers.tick(500);
  assert.equal(board.receive({ ...cheer(4, "1", 3000), nickname: first.nickname }, sync), "cheer");
  assert.deepEqual(shown(), [["뉴턴의 후예", "빨간사과", "수박", "WIN", 5500]]);
  board.clear();
});

test("본인도 평시와 터치 후에는 칭호가 없고 발신과 마우스 호버가 겹치면 마지막 조건까지 하나만 남는다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  board.setAudience({ members: titled, selfKey: "1", sequence: 3 });
  function visible(key?: string, pointerType = "mouse") {
    const { seat, bubbles } = audienceTitles([beast, vip], titled, board.getSnapshot(),
      key ? { key, pointerType } : null, key === "2" ? null : "용감한수달#027");
    return { seat, bubbles: [...bubbles] };
  }
  const none = { seat: undefined, bubbles: [] };
  const mine = { key: "1", title: beast, nickname: "용감한수달#027" };
  assert.deepEqual(visible(), none);
  assert.deepEqual(visible("1", "touch"), none);
  assert.deepEqual(visible("2"), none);
  assert.deepEqual(visible("1"), { seat: mine, bubbles: [] });
  assert.equal(board.receive(cheer(11, "1"), sync), "cheer");
  assert.equal(board.receive({ ...cheer(12, "2"), phrase: "BOO" }, sync), "boo");
  const active = [[11, beast]];
  assert.deepEqual(visible("1"), { seat: undefined, bubbles: active });
  assert.deepEqual(visible("2"), { seat: undefined, bubbles: active });
  assert.deepEqual(visible("3"), { seat: { key: "3", title: vip, nickname: "용감한수달#027" }, bubbles: active });
  board.setReduced(true);
  t.mock.timers.tick(2499);
  assert.deepEqual(visible(), { seat: undefined, bubbles: active });
  assert.deepEqual(visible("1"), { seat: undefined, bubbles: active });
  t.mock.timers.tick(1);
  assert.deepEqual(visible("1"), { seat: mine, bubbles: [] });
  assert.deepEqual(visible(), none);
});

test("대기자의 야유 칭호는 현재 장착을 따르고 퇴장·자리 재사용·경기 교체 뒤에는 남지 않는다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  let roster = titled;
  const sender = { key: "3", pointerType: "mouse" };
  const show = () => audienceTitles([beast, vip], roster, board.getSnapshot(), sender);
  board.setAudience({ members: roster, selfKey: "1", sequence: 3 });
  const initial = seatAudience(roster, "1", [0, 1]);
  assert.ok(initial.waiting.has("3"));
  assert.equal(board.receive({ ...cheer(8, "3"), phrase: "BOO" }, sync), "boo");
  assert.deepEqual([...show().bubbles], [[8, vip]]);
  t.mock.timers.tick(1000);
  roster = [titled[0], { ...titled[2], title: beast.id }];
  board.setAudience({ members: roster, selfKey: "1", sequence: 4 });
  const seated = seatAudience(roster, "1", [0, 1], initial);
  assert.equal(seated.seats[1]?.key, "3");
  assert.deepEqual([...show().bubbles], [[8, beast]]);
  assert.equal(board.getSnapshot()[0].until, 2500);
  roster = [titled[0], { ...titled[2], title: null }];
  board.setAudience({ members: roster, selfKey: "1", sequence: 5 });
  assert.deepEqual(show(), { seat: undefined, bubbles: new Map() });
  assert.equal(board.getSnapshot().length, 1);
  roster = [titled[0], { ...members[3], title: vip.id }];
  board.setAudience({ members: roster, selfKey: "1", sequence: 6 });
  assert.equal(seatAudience(roster, "1", [0, 1], seated).seats[1]?.key, "4");
  assert.deepEqual(show(), { seat: undefined, bubbles: new Map() });
  assert.equal(board.receive(cheer(9, "3", 1000), sync), false);
  assert.equal(board.receive(cheer(10, "4", 1000), sync), "cheer");
  assert.deepEqual([...show().bubbles], [[10, vip]]);
  board.clear();
  assert.deepEqual(show(), { seat: undefined, bubbles: new Map() });
});

test("화면 가장자리와 대기 방향에 붙이고 돌아온 좌석의 머리에 꼬리를 맞춘다", () => {
  const point = { x: 0, y: 100, angle: Math.PI, size: 0, edge: "waiting" } as const;
  assert.equal(bubblePosition(point, 320, 200, 160, 32).left, 6);
  assert.equal(bubblePosition({ ...point, x: 320, edge: "behind" }, 320, 200, 160, 32).left, 154);
  assert.equal(bubblePosition({ ...point, x: 160, y: 0, edge: "outside" }, 320, 200, 160, 32).top, 6);
  const visible = bubblePosition({ ...point, x: 264, edge: null }, 320, 200, 160, 32);
  assert.equal(visible.left + visible.tail, 264);
  assert.equal(visible.top, 58);
});

async function reactionFixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 0 });
  t.mock.method(performance, "now", Date.now);
  t.mock.method(Math, "random", () => 0);
  const started: string[] = [];
  const stopped: string[] = [];
  let ended: (() => void) | undefined;
  class Context {
    state = "running";
    async resume() {}
    async close() {}
    createGain() {
      return { gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, disconnect() {} };
    }
    async decodeAudioData(bytes: ArrayBuffer) { return new TextDecoder().decode(bytes); }
    createBufferSource() {
      return {
        buffer: "", onended: undefined, connect() {}, disconnect() {},
        start() { started.push(this.buffer); ended = this.onended; },
        stop() { stopped.push(this.buffer); },
      };
    }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: Context });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "AudioContext", original);
    else Reflect.deleteProperty(globalThis, "AudioContext");
  });
  t.mock.method(globalThis, "fetch", async (path: string) => new Response(path));
  const audio = new EffectAudio(() => {}, "arena");
  audio.toggle();
  await new Promise(resolve => setImmediate(resolve));
  const board = new CheerBoard(Date.now);
  board.setAudience({ members, sequence: 40, selfKey: "1" });
  t.after(() => {
    board.clear();
    audio.dispose();
  });
  function receive(sequence: number, phrase: string) {
    const event = { ...cheer(sequence, String(sequence), Date.now()), phrase };
    const kind = board.receive(event, sync);
    assert.ok(kind);
    audio.crowd(kind, sequence);
    assert.equal(board.receive(event, sync), false);
  }
  return { audio, board, receive, started, stopped, end: () => ended!() };
}

for (const delay of [149, 150, 151]) {
  test(`첫 응원 뒤 ${delay}ms 응원과 재생 중 야유는 말풍선 세 개에 소리 하나만 남긴다`, async t => {
    const { board, receive, started, end } = await reactionFixture(t);
    receive(1, "WIN");
    t.mock.timers.tick(delay);
    assert.equal(started.length, delay < 150 ? 0 : 1);
    receive(2, "PUSH");
    t.mock.timers.tick(200 - delay);
    receive(3, "GO_HOME");
    assert.deepEqual(board.getSnapshot().map(b => [b.senderKey, b.phrase, b.until]),
      [["1", "WIN", 2500], ["2", "PUSH", delay + 2500], ["3", "GO_HOME", 2700]]);
    assert.deepEqual(started, ["/pixel/audio/crowd-short.mp3"]);
    t.mock.timers.tick(1950);
    end();
    t.mock.timers.tick(3000);
    assert.deepEqual(board.getSnapshot(), []);
    assert.equal(started.length, 1);
  });
}

for (const [delay, clip] of [[149, "jeer"], [150, "short"], [151, "short"]] as const) {
  test(`응원 뒤 50ms와 ${delay}ms에 야유가 오면 ${clip}만 한 번 재생한다`, async t => {
    const { board, receive, started, end } = await reactionFixture(t);
    receive(1, "WIN");
    t.mock.timers.tick(50);
    receive(2, "BOO");
    t.mock.timers.tick(delay - 50);
    assert.equal(started.length, delay < 150 ? 0 : 1);
    receive(3, "GO_HOME");
    t.mock.timers.tick(200 - delay);
    assert.deepEqual(board.getSnapshot().map(b => b.phrase), ["WIN", "BOO", "GO_HOME"]);
    assert.deepEqual(started, [`/pixel/audio/crowd-${clip}.mp3`]);
    end();
    t.mock.timers.tick(3000);
    assert.equal(started.length, 1);
  });
}

for (const [phrases, clip] of [
  [["WIN", "BOO"], "short"],
  [["BOO", "WIN"], "jeer"],
  [["SLIP", "WIN", "ALL_IN"], "short"],
  [["HOLD_ON", "TIRED", "GO_HOME"], "jeer"],
] as const) {
  test(`같은 레이서의 ${phrases.join(" · ")}는 다수 또는 먼저 도착한 종류만 재생한다`, async t => {
    const { board, receive, started, end } = await reactionFixture(t);
    phrases.forEach((phrase, i) => {
      if (i) t.mock.timers.tick(70);
      receive(i + 1, phrase);
    });
    t.mock.timers.tick(150 - Date.now());
    assert.deepEqual(started, [`/pixel/audio/crowd-${clip}.mp3`]);
    assert.deepEqual(board.getSnapshot().map(b => [b.senderKey, b.name, b.phrase]),
      phrases.map((phrase, i) => [String(i + 1), "수박", phrase]));
    const sender = String(phrases.findIndex(p => ["BOO", "SLIP", "TIRED"].includes(p)) + 1);
    assert.equal(board.motion(sender, (Number(sender) - 1) * 70 + 250)?.lift, 0.62);
    board.setReduced(true);
    assert.equal(board.motion(sender, 750), undefined);
    assert.equal(board.getSnapshot().length, phrases.length);
    end();
    t.mock.timers.tick(3000);
    assert.equal(started.length, 1);
  });
}

test("150ms 안의 관중 환호는 한 번만 재생하고 무음은 대기와 재생을 즉시 취소한다", async t => {
  const { audio, started, stopped, end } = await reactionFixture(t);
  audio.crowd("cheer");
  t.mock.timers.tick(149);
  assert.deepEqual(started, []);
  t.mock.timers.tick(1);
  assert.deepEqual(started, ["/pixel/audio/crowd-short.mp3"]);
  audio.crowd("cheer");
  end();
  t.mock.timers.tick(150);
  assert.equal(started.length, 1);
  audio.crowd("cheer");
  t.mock.timers.tick(149);
  audio.crowd("cheer");
  audio.crowd("cheer");
  t.mock.timers.tick(1);
  assert.deepEqual(started, ["/pixel/audio/crowd-short.mp3", "/pixel/audio/crowd-swell.mp3"]);
  audio.toggle();
  assert.deepEqual(stopped, ["/pixel/audio/crowd-swell.mp3"]);
  audio.toggle();
  audio.crowd("cheer");
  audio.setVolume(0);
  audio.toggle();
  t.mock.timers.tick(150);
  assert.equal(started.length, 2);
  audio.play("winner");
  assert.deepEqual(started.slice(2), ["/pixel/audio/winner.wav", "/pixel/audio/crowd-roar.mp3"]);
  audio.crowd("cheer");
  t.mock.timers.tick(150);
  assert.equal(started.length, 4);
  audio.dispose();
});

test("시각이 앞당겨지면 기존 응원을 만료시키고 뒤로 보정해도 연장하지 않는다", () => {
  let now = 0;
  const board = new CheerBoard(() => now);
  board.setAudience({ members, sequence: 40, selfKey: "1" });
  assert.ok(board.receive(cheer(1), sync));
  now = 2180;
  board.reconcile({ ...sync, offsetMs: -200 });
  assert.equal(board.getSnapshot()[0].until, 2500);
  board.reconcile({ ...sync, offsetMs: 400 });
  assert.equal(board.motion("1", now), undefined);
  assert.equal(board.getSnapshot().length, 0);
  assert.equal(board.receive(cheer(1), sync), false);
});

test("탑뷰에서 측면 여백보다 넓은 대기자 응원은 벨트 위아래 여백으로 보낸다", () => {
  const point = { x: 0, y: 110, angle: Math.PI, size: 0, edge: "waiting" } as const;
  assert.equal(bubblePosition(point, 288, 304, 160, 32, 69).top, 6);
  assert.equal(bubblePosition({ ...point, y: 200 }, 288, 304, 160, 32, 69).top, 266);
  assert.equal(bubblePosition(point, 942, 445, 160, 32, 130).top, 94);
});

for (const depart of [80, 200]) {
  test(`야유 발신자가 ${depart}ms에 퇴장하면 다른 응원이 야유를 유지하지 않는다`, async t => {
    const { audio, board, receive, started, stopped } = await reactionFixture(t);
    const unsubscribe = board.subscribe(() => audio.retainCrowd(new Set(board.getSnapshot().map(b => b.sequence))));
    t.after(unsubscribe);
    receive(1, "BOO");
    t.mock.timers.tick(50);
    receive(2, "WIN");
    t.mock.timers.tick(depart - 50);
    board.setAudience({ members: members.filter(m => m.key !== "1"), sequence: 41, selfKey: "2" });
    t.mock.timers.tick(200);
    assert.deepEqual(board.getSnapshot().map(b => b.phrase), ["WIN"]);
    assert.deepEqual(started, [depart < 150 ? "/pixel/audio/crowd-short.mp3" : "/pixel/audio/crowd-jeer.mp3"]);
    assert.deepEqual(stopped, depart < 150 ? [] : started);
  });
}

test("미장착자도 이름만 표시하고 응원·야유 만료 후 최신 장착과 호버 이름으로 복귀한다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const board = new CheerBoard(Date.now);
  const pointer = { key: "2", pointerType: "mouse" };
  const updated = [titled[0], { ...members[1], title: vip.id }, titled[2]];
  const nickname = "용감한수달#027";
  const show = (roster = titled) => audienceTitles([beast, vip], roster, board.getSnapshot(), pointer, nickname);
  board.setAudience({ members: titled, selfKey: "2", sequence: 3 });
  assert.equal(audienceTitles([beast], titled, [], { key: "1", pointerType: "mouse" }, null).seat, undefined);
  assert.deepEqual(show().seat, { key: "2", nickname, title: undefined });
  assert.equal(board.receive({ ...cheer(1, "2"), phrase: "BOO", nickname: "졸린민들레#508" }, sync), "boo");
  assert.equal(board.receive({ ...cheer(2, "1"), nickname: "관객#00000001" }, sync), "cheer");
  assert.equal(show().seat, undefined);
  board.setAudience({ members: updated, selfKey: "2", sequence: 4 });
  t.mock.timers.tick(2499);
  assert.deepEqual(show(updated), { seat: undefined, bubbles: new Map<number, typeof beast | typeof vip>([[2, beast], [1, vip]]) });
  assert.deepEqual(board.getSnapshot().map(e => e.nickname), ["졸린민들레#508", "관객#00000001"]);
  t.mock.timers.tick(1);
  assert.deepEqual(show(updated).seat, { key: "2", nickname, title: vip });
  assert.equal(show(updated.filter(m => m.key !== "2")).seat, undefined);
});

test("황금 방송 수신 시 대기 좌우·미상 중앙을 고정하고 퇴장·착석·시점 변경 후에도 순서를 지킨다", () => {
  const audience = createSeatedAudience();
  const roster = Array.from({ length: 71 }, (_, i) => ({ ...members[0], key: String(i + 1), order: i + 1 }));
  assert.ok(audience.receiveSelf({ key: "1", proof: "proof" }));
  assert.ok(audience.receive({ type: "snapshot", sequence: 1, members: roster }));
  const free = new CheerBoard();
  const board = new GoldenBoard();
  board.setAudience(audience);
  board.sync(sync.snapshot);
  const senders = ["1", "2", "3", "missing", "70", "71", "4", "6", "7"];
  senders.forEach((sender, i) => {
    const event = { ...cheer(i + 1, sender), avatar: "default", title: null, nickname: "황금관객",
      golden: true, publicId: String(i + 1).repeat(64) };
    assert.equal(receiveReaction(event, sync, 0, free, board), false);
  });
  assert.deepEqual(free.getSnapshot(), []);
  const frame = { width: 390, height: 300, blocked: [], measure: () => ({ width: 245, height: 76 }),
    projectSeat: (key: string) => audience.getPlacement()?.seats.some(m => m?.key === key)
      ? { x: 60, y: 120, size: 20, angle: 0, edge: null } : undefined };
  const first = board.draw({ ...frame, at: 0 });
  assert.deepEqual(first.visible.map(v => v.item.senderKey), ["1", "2", "3"]);
  assert.deepEqual([...audience.getPlacement()!.waiting], [["70", "right"], ["71", "left"]]);
  assert.ok(audience.receive({ type: "leave", sequence: 2, key: "5" }));
  assert.equal(audience.getSection("70"), "front");
  assert.ok(audience.receive({ type: "leave", sequence: 3, key: "71" }));
  const moved = board.draw({ ...frame, at: 2000, projectSeat: () =>
    ({ x: 390, y: 60, size: 0, angle: 0, edge: "outside" }) });
  assert.deepEqual(moved.started, []);
  assert.deepEqual(moved.visible.map(v => v.remainingMs), [2000, 2000, 2000]);
  const next = board.draw({ ...frame, at: 4000 });
  assert.deepEqual(next.visible.map(v => [v.item.senderKey, v.item.section, v.pointer.edge]), [
    ["missing", "front", "waiting"], ["70", "right", null], ["71", "left", "waiting"],
  ]);
  assert.deepEqual(next.visible.map(v => v.remainingMs), [4000, 4000, 4000]);
  assert.deepEqual(board.draw({ ...frame, at: 8000 }).visible.map(v => v.item.senderKey), ["4", "6", "7"]);
  assert.deepEqual(board.draw({ ...frame, at: 12000 }).visible, []);
});

test("황금 SSE는 무료 투표와 분리하고 본인 만료 뒤 같은 요청과 다른 창을 구별한다", async t => {
  const { audio, started, end, board: free } = await reactionFixture(t);
  const board = new GoldenBoard();
  board.sync(sync.snapshot);
  const appearance = { avatar: "default", title: null, nickname: "황금관객" };
  const event = { ...cheer(1), ...appearance, golden: true, phrase: "WIN", publicId: "1".repeat(64) } as const;
  const draw = () => {
    const frame = board.draw({ at: Date.now(), width: 288, height: 220, blocked: [],
      projectSeat: () => undefined, measure: () => ({ width: 286, height: 112 }) });
    audio.mixer!.goldenCrowd(frame.started, frame.visible.map(v => v.item.id));
    return frame;
  };
  assert.ok(board.optimistic({ publicId: event.publicId, senderKey: "1", request: {
    raceId: "race", racerId: "수박", phrase: "WIN", proof: "proof", requestId: "id",
    expectedPrice: 10, scope: "user", golden: true,
  } }, appearance));
  assert.equal(draw().started.length, 1);
  end();
  assert.equal(receiveReaction(event, sync, 0, free, board), false);
  assert.deepEqual(draw().started, []);
  t.mock.timers.tick(3000);
  assert.equal(receiveReaction(cheer(2, "1", 3000), sync, 0, free, board), "cheer");
  assert.equal(draw().visible[0].remainingMs, 1000);
  t.mock.timers.tick(1000);
  assert.deepEqual(draw().visible, []);
  assert.equal(receiveReaction(event, sync, 0, free, board), false);
  assert.deepEqual(draw().started, []);
  assert.deepEqual(draw().visible, []);
  assert.deepEqual(started, ["/pixel/audio/crowd-golden-fanfare.mp3"]);
  const other = { ...event, senderKey: "2", sequence: 3, publicId: "2".repeat(64) };
  assert.equal(receiveReaction(other, sync, 0, free, board), false);
  assert.equal(draw().started.length, 1);
  assert.equal(receiveReaction(other, sync, 0, free, board), false);
  assert.deepEqual(draw().started, []);
  assert.deepEqual(draw().visible.map(v => v.item.senderKey), ["2"]);
  assert.deepEqual(free.getSnapshot().map(v => v.sequence), [2]);
  assert.deepEqual(started, ["/pixel/audio/crowd-golden-fanfare.mp3", "/pixel/audio/crowd-golden-airhorn.mp3"]);
});

test("우승 환호는 재생 중인 황금 효과음을 멈추고 뒤따르는 황금 응원에 끊기지 않는다", async t => {
  const { audio, started, stopped, end } = await reactionFixture(t);
  audio.mixer!.goldenCrowd(["a"], ["a"]);
  audio.play("winner");
  audio.mixer!.goldenCrowd(["b"], ["a", "b"]);
  assert.deepEqual(started, ["/pixel/audio/crowd-golden-fanfare.mp3", "/pixel/audio/winner.wav", "/pixel/audio/crowd-swell.mp3"]);
  assert.deepEqual(stopped, ["/pixel/audio/crowd-golden-fanfare.mp3"]);
  end();
  audio.mixer!.goldenCrowd(["c"], ["c"]);
  assert.equal(started[3], "/pixel/audio/crowd-golden-airhorn.mp3");
});

test("작은 응원과 야유는 방향 표시에서 좌석으로 돌아올 때 새 폭에 맞춰 화살표와 꼬리를 배치한다", () => {
  for (const [width, height, w, h] of [[320, 224, 128, 31], [390, 280, 134, 37], [1440, 440, 168, 46]]) {
    for (const x of [0, width]) {
      const point = { x, y: 100, angle: x ? 0 : Math.PI, size: 0, edge: "outside" } as const;
      const edgeWidth = 143;
      for (const mode of ["front", "top"] as const) {
        const edge = bubblePosition(point, width, height, edgeWidth, 31, mode === "top" ? 70 : undefined, undefined, mode);
        assert.equal(edge.left, x ? width - edgeWidth - 6 : 6);
        assert.ok(edge.top >= 4 && edge.top + 31 <= height - 4);
      }
      const seat = { ...point, x: x ? width - 30 : 30, size: 18, edge: null };
      const visible = bubblePosition(seat, width, height, w, h);
      assert.equal(visible.left + visible.tail, seat.x);
      assert.equal(visible.top + h, seat.y - 10);
      assert.ok(visible.left >= 4 && visible.left + w <= width - 4);
    }
  }
});
