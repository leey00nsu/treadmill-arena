import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { Scene, Vector3 } from "three";
import { createCameras } from "../src/features/arena-playback/camera";
import { MarqueeBoard } from "../src/features/arena-playback/marquee-board";
import { spectatorCenter } from "../src/features/arena-playback/spectators";
import { seats } from "../src/features/arena-playback/seating";
import { createStadium, signBounds } from "../src/features/arena-playback/stadium";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import type { MarqueeEvent } from "../src/shared/marquee";
import { getTrackSettings } from "../src/shared/replay/track";

const display = {
  nickname: "가나다라마바사아자차", title: "오늘도승리하는관전자",
  message: "가나다라마바사아자차카타파하우리모두승리",
};

function live(revision: number, now: number, left: number): MarqueeEvent {
  return { revision, serverTimeMs: now, paused: false, active: { ...display, remainingMs: left, endsAtMs: now + left } };
}

test("경기와 독립된 최초 상태, 중간 입장, 종료 경계, 지연 프레임, 중단 복구와 연속 광고", () => {
  const board = new MarqueeBoard();
  assert.equal(board.current(500, 10), null);
  board.receive(live(6, 999, 10_001), 99);
  assert.equal(board.current(999, 99), null);
  board.receive(live(7, 1000, 6000), 100);
  assert.equal(board.current(1001, 101)?.message, display.message);
  board.receive({ ...live(8, 1100, 6000), paused: true, active: { ...display, remainingMs: 6000, endsAtMs: null } }, 200);
  board.receive(live(7, 1200, 6000), 210);
  assert.equal(board.current(1200, 210), null);
  board.receive(live(9, 20_000, 6000), 500);
  board.receive({ ...live(77, 20_001, 20_000), active: {} }, 501);
  board.receive({ ...live(9, 19_999, 19_000), active: null }, 502);
  assert.equal(board.current(25_999, 6499)?.nickname, display.nickname);
  assert.equal(board.current(26_000, 6500), null);
  assert.equal(board.current(25_999, 6501), null);
  board.receive(live(10, 26_000, 10_000), 6501);
  assert.equal(board.current(26_000, 6501)?.message, display.message);
  board.clear();
  assert.equal(board.current(26_001, 6502), null);
  board.receive(live(9, 26_002, 9998), 6503);
  assert.equal(board.current(26_002, 6503), null);
  board.receive(live(10, 28_000, 8000), 8501);
  assert.ok(board.current(28_000, 16_500));
  assert.equal(board.current(28_000, 16_501), null);
  board.receive(live(11, 36_000, 10_000), 16_502);
  assert.equal(board.current(46_001, 16_502), null);
});

test("연속 광고 100ms 전달 지연에는 기본 문구가 끼지 않고 오래된 화면은 만료된다", () => {
  const board = new MarqueeBoard();
  board.receive({ ...live(1, 0, 10_000), hasNext: true }, 0);
  for (const at of [9999, 10_000, 10_099]) assert.equal(board.current(at, at)?.message, display.message);
  const second = live(2, 10_000, 10_000);
  second.active!.message = "다음 광고";
  board.receive(second, 10_100);
  assert.equal(board.current(10_100, 10_100)?.message, "다음 광고");
  assert.equal(board.current(20_000, 20_000), null);
  board.receive({ ...live(3, 20_000, 10_000), hasNext: true }, 20_000);
  assert.equal(board.current(30_500, 30_500), null);
});

function broadcast(revision: number, now: number, start: number, left = 10_000): MarqueeEvent {
  return { ...live(revision, now, left), active: { ...display, startedAtMs: start, remainingMs: left, endsAtMs: now + left } };
}

const empty: MarqueeEvent = { revision: 0, serverTimeMs: 0, active: null, paused: false };

test("빈 간판 이후 같은 문구의 주문마다 첫 표시 한 번만 울리고 대기열 갱신과 시점 전환은 조용하다", () => {
  const board = new MarqueeBoard();
  let starts = 0;
  function draw(at: number) {
    const ad = board.current(at, at);
    if (board.consumeStart(ad, true)) starts++;
    return starts;
  }
  board.receive(empty, 0);
  assert.equal(draw(0), 0);
  const a = broadcast(1, 100, 100);
  board.receive(a, 100);
  board.receive(a, 100);
  const first = board.current(100, 100);
  assert.equal(first?.message, display.message);
  assert.equal(board.current(101, 101), first);
  board.receive(broadcast(2, 200, 100, 9900), 200);
  assert.equal(draw(200), 1);
  board.receive(broadcast(3, 300, 100, 9800), 300);
  assert.equal(draw(300), 1);
  board.receive(broadcast(4, 10_100, 10_100), 10_100);
  assert.equal(board.current(10_100, 10_100)?.message, first?.message);
  assert.equal(draw(10_100), 2);
  assert.equal(draw(10_101), 2);
  assert.equal(draw(20_100), 2);
});

test("정상 연결에서 첫 표시가 999·1000·1001ms 늦어져도 새 광고는 한 번 울린다", () => {
  for (const delay of [999, 1000, 1001]) {
    const board = new MarqueeBoard();
    board.receive(empty, 0);
    board.receive(broadcast(1, 100, 100), 100);
    const ad = board.current(100 + delay, 100 + delay);
    assert.equal(board.consumeStart(ad, true), true);
    assert.equal(board.consumeStart(ad, true), false);
  }
});

test("중간 입장·재접속·중단·복구는 미표시 신호도 버리고 다음 새 주문만 울린다", () => {
  const board = new MarqueeBoard();
  board.receive(broadcast(1, 1000, 100, 9100), 1000);
  assert.equal(board.consumeStart(board.current(1000, 1000), true), false);
  board.receive(broadcast(2, 10_100, 10_100), 10_100);
  const pending = board.current(10_100, 10_100);
  board.clear();
  assert.equal(board.consumeStart(pending, true), false);
  board.receive(broadcast(3, 21_000, 20_100, 9100), 21_000);
  assert.equal(board.consumeStart(board.current(21_000, 21_000), true), false);
  board.receive(broadcast(4, 30_100, 30_100), 30_100);
  const paused = broadcast(5, 30_200, 30_100, 9900);
  board.receive({ ...paused, paused: true, active: { ...paused.active!, endsAtMs: null } }, 30_200);
  assert.equal(board.current(30_200, 30_200), null);
  board.receive(broadcast(6, 32_000, 30_100, 9900), 32_000);
  assert.equal(board.consumeStart(board.current(32_000, 32_000), true), false);
  board.receive(broadcast(7, 41_900, 41_900), 41_900);
  assert.equal(board.consumeStart(board.current(41_900, 41_900), true), true);
});

test("시작 시각 누락·오류는 화면만 유지하고 숨김·만료·유예 중 놓친 소리는 재생하지 않는다", () => {
  for (const event of [live(1, 100, 10_000), ...[-1, 0.5, 101, NaN].map(start => broadcast(1, 100, start))]) {
    const board = new MarqueeBoard();
    board.receive(empty, 0);
    board.receive(event, 100);
    const ad = board.current(100, 100);
    assert.equal(ad?.message, display.message);
    assert.equal(board.consumeStart(ad, true), false);
    board.receive(broadcast(2, 200, 100, 9900), 200);
    assert.equal(board.consumeStart(board.current(200, 200), true), false);
  }
  for (const [received, drawn] of [[false, true], [true, false]]) {
    const board = new MarqueeBoard();
    board.receive(empty, 0);
    board.receive(broadcast(1, 100, 100), 100, received);
    assert.equal(board.consumeStart(board.current(100, 100), drawn), false);
    assert.equal(board.consumeStart(board.current(101, 101), true), false);
  }
  for (const hasNext of [false, true]) {
    const board = new MarqueeBoard();
    board.receive(empty, 0);
    board.receive({ ...broadcast(1, 100, 100), hasNext }, 100);
    const ad = board.current(10_100, 10_100);
    assert.equal(!!ad, hasNext);
    assert.equal(board.consumeStart(ad, true), false);
  }
});

test("공개 SSE는 최초·재접속과 버전 변경만 전송하고 개인 필드를 제외한다", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let event: MarqueeEvent = { revision: 0, active: null, serverTimeMs: 0, paused: false };
  const feed = createRaceFeed(async () => ({ serverTime: new Date(), race: null }), () => 0,
    undefined, undefined, async () => ({
      ...event, waiting: event.revision === 1 ? 2 : 0, userId: "secret", points: 9000, items: ["secret"],
      active: event.active && { ...event.active, id: "secret", userId: "secret", requestId: "secret" },
    }));
  async function open() {
    const reader = (await feed.events(new Request("http://localhost/api/races/events"))).body!.getReader();
    t.after(() => reader.cancel());
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.match(first, /event: race/);
    assert.match(first, /event: metrics/);
    return reader;
  }
  async function read(reader: Awaited<ReturnType<typeof open>>) {
    const frame = new TextDecoder().decode((await reader.read()).value);
    assert.match(frame, /^event: marquee\ndata: /);
    return JSON.parse(frame.split("data: ")[1]);
  }
  async function tick(next: MarqueeEvent) {
    event = next;
    t.mock.timers.tick(200);
    await setImmediate();
  }
  const first = await open();
  assert.deepEqual(await read(first), event);
  await tick(broadcast(1, 1000, 1000));
  assert.deepEqual(await read(first), { ...event, hasNext: true });
  await tick(broadcast(1, 2000, 1000, 9000));
  await tick({ ...event, revision: 0, active: null });
  await tick({ ...event, revision: 2, paused: true, active: { ...display, startedAtMs: 1000, remainingMs: 9000, endsAtMs: null } });
  assert.deepEqual(await read(first), event);
  await tick(broadcast(3, 5000, 1000, 9000));
  assert.deepEqual(await read(first), event);
  await first.cancel();
  event = broadcast(3, 10_000, 1000, 4000);
  const second = await open();
  assert.deepEqual(await read(second), event);
  await tick({ revision: 4, active: null, serverTimeMs: 14_000, paused: false });
  assert.deepEqual(await read(second), event);
});

test("정지 경기장의 기본·활성·종료·재접속·중단은 같은 전광판과 정면 구도를 유지한다", t => {
  const lines: [string, number, number, number][] = [];
  const ctx = {
    fillRect(x: number, y: number, w: number, h: number) {
      if (!x && !y && w === 1280 && h === 240) lines.length = 0;
    },
    strokeRect() {}, createLinearGradient: () => ({ addColorStop() {} }),
    fillText(...args: [string, number, number, number]) { lines.push(args); },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true,
    value: { createElement: () => ({ getContext: () => ctx }) } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  const track = getTrackSettings("STANDARD");
  const update = createStadium(new Scene(), track);
  const cameras = createCameras(track);
  const idle = [["Treadmill Arena", 640, 120, 1192]];
  const active = [[`[${display.title}] ${display.nickname}`, 640, 62, 1192], [display.message, 640, 164, 1192]];
  assert.deepEqual(lines, idle);
  assert.equal(display.message.length, 20);
  for (const [w, h] of [[288, 226], [288, 340], [358, 337], [940, 480], [942, 475], [328, 332]]) {
    cameras.resize(w / h, h);
    const board = new MarqueeBoard();
    const camera = cameras.overview([], 0);
    const sign = update(0, 0, 0, 0, null, camera);
    const map = sign.material.map!;
    const scale = sign.scale.toArray();
    const fov = camera.fov;
    const { width, height } = sign.geometry.parameters;
    assert.equal(height * scale[1], 2.85);
    const bounds = signBounds(camera, scale[0], w, h);
    assert.ok(bounds.top > 0 && bounds.left > 0 && bounds.right < w);
    for (const seat of seats.filter(s => s.section === "front" && s.row === 2)) {
      const peak = { lift: 0.62, pixels: 0, lean: 0, burst: 2 };
      const head = spectatorCenter(camera, h, seat, peak, new Vector3(), false, bounds)
        .applyMatrix4(camera.matrixWorldInverse);
      head.y += seat.size / 2;
      assert.ok((1 - head.applyMatrix4(camera.projectionMatrix).y) * h / 2 > bounds.bottom);
    }
    for (const y of [11.035, 8.185]) {
      const p = new Vector3(width * scale[0] / 2, y, sign.position.z).project(camera);
      assert.ok(Math.abs(p.y) < 1 && Math.abs(p.x) < 1);
      assert.ok(Math.abs(p.x) * w > Math.min(210, h * 0.78));
    }
    function frame(at: number, expected: (string | number)[][]) {
      const view = cameras.overview([], at);
      assert.equal(update(0, 0, 0, 0, board.current(at, at), view), sign);
      assert.equal(view.fov, fov);
      assert.deepEqual(sign.position.toArray(), [0, 9.61, 11.6]);
      assert.deepEqual(sign.scale.toArray(), scale);
      assert.equal(sign.material.map, map);
      const canvas = map.image as HTMLCanvasElement;
      assert.deepEqual([canvas.width, canvas.height], [1280, 240]);
      assert.deepEqual(lines, expected);
    }
    frame(0, idle);
    board.receive(live(1, 1, 10_000), 1);
    frame(1, active);
    frame(10_000, active);
    frame(10_001, idle);
    board.receive(live(2, 11_000, 10_000), 11_000);
    frame(11_000, active);
    board.clear();
    frame(12_000, idle);
    board.receive(live(2, 13_000, 8000), 13_000);
    frame(13_000, active);
    board.receive({ revision: 3, paused: true, serverTimeMs: 14_000,
      active: { ...display, remainingMs: 7000, endsAtMs: null } }, 14_000);
    frame(14_000, idle);
    const resumed = live(4, 15_000, 7000);
    const message = " ㅋㅋ화 이 ㅗ팅 ";
    board.receive({ ...resumed, active: { ...resumed.active!, title: null, message } }, 15_000);
    frame(15_000, [[display.nickname, 640, 62, 1192], [message, 640, 164, 1192]]);
    frame(22_000, idle);
  }
});
