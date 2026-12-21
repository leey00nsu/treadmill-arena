import assert from "node:assert/strict";
import { test } from "node:test";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";
import { setImmediate } from "node:timers/promises";
import { createCheerReceiver, type CheerDecision } from "../src/features/race-lifecycle/cheers";
import { goldenLayout } from "../src/features/arena-playback/golden-layout";
import { GoldenBoard } from "../src/features/arena-playback/golden-board";
import { GoldenSender, type GoldenAttempt } from "../src/features/arena-playback/golden-send";
import type { Rect } from "../src/features/arena-playback/labels";
import { createSeatedAudience } from "../src/features/arena-playback/seating";
import { createArenaSync } from "../src/features/arena-playback/sync";
import { goldenCheerId, goldenMessage, type GoldenCheerEvent } from "../src/shared/cheers";

const iso = (ms: number) => new Date(ms).toISOString();

function race(status: "RACING" | "RESULT" = "RACING", raceId = "race") {
  return createArenaSync().receive({
    raceId, roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 1, status, sequence: status === "RESULT" ? 5 : 4,
    serverTime: iso(status === "RESULT" ? 60_000 : 0),
    raceStartsAt: iso(0), raceEndsAt: iso(60_000), bettingEndsAt: iso(0), bettingOpen: false,
    track: getTrackSettings("STANDARD"), timing: raceTiming(3600, 2),
    entries: [{ name: "수박", racerId: "melon", laneIndex: 0 }],
    ...(status === "RESULT" && { winnerRacerId: "melon", rankings: [{ racerId: "melon", rank: 1 }] }),
  }, 0)!.snapshot;
}

const appearance = { nickname: "관객A", title: "title-golden-voice", avatar: "default" };
const local: GoldenAttempt = {
  publicId: "f".repeat(64), senderKey: "self",
  request: {
    requestId: "eeeeeeee-1111-4222-8333-dddddddddddd", scope: "a", proof: "seat",
    raceId: "race", racerId: "melon", phrase: "WIN", expectedPrice: 10, golden: true,
  },
};

function cheer(sequence: number, at = 0): GoldenCheerEvent {
  return {
    ...appearance, raceId: "race", racerId: "melon", sequence, golden: true, phrase: "WIN",
    senderKey: String(sequence), serverTime: iso(at), publicId: String(sequence).padStart(64, "0"),
  };
}

function setup(count = 0) {
  const board = new GoldenBoard();
  const audience = createSeatedAudience();
  const members = Array.from({ length: 8 }, (_, i) => ({
    key: i === 6 ? "self" : String(i + 1), order: i + 1, avatar: "default", title: null,
  }));
  assert.ok(audience.receiveSelf({ key: "self", proof: "seat" }));
  assert.ok(audience.receive({ type: "snapshot", sequence: 1, members }));
  board.setAudience(audience);
  board.sync(race());
  const sender = new GoldenSender();
  sender.sync("a", "race");
  for (let i = 1; i <= count; i++) assert.ok(board.receive(cheer(i), 0));
  return { board, sender };
}

function frame(at: number, mobile = false) {
  const width = mobile ? 320 : 1000;
  return {
    at, width, height: mobile ? 200 : 440, blocked: [] as Rect[],
    projectSeat: (key: string) => ({ x: width / 2 + (Number(key) || 0), y: 112, size: 20, angle: 0, edge: null }),
    measure: () => ({ width: 206, height: 72 }),
  };
}

type Draw = ReturnType<GoldenBoard["draw"]>;
function keys(draw: Draw) {
  return draw.visible.map(v => v.item.senderKey);
}

function clearOfObstacles(draw: Draw, { width, height, blocked }: Pick<ReturnType<typeof frame>, "width" | "height" | "blocked">) {
  const used = [...blocked];
  for (const { rect } of draw.visible) {
    assert.ok(rect.left >= 0 && rect.top >= 0 && rect.right <= width && rect.bottom <= height);
    for (const other of used) {
      assert.ok(rect.left >= other.right || rect.right <= other.left || rect.top >= other.bottom || rect.bottom <= other.top);
    }
    used.push(rect);
  }
}

for (const width of [1000, 390, 320]) {
  test(width + "px에서 중앙 ABC·좌 D·우 E는 공간이 충분하면 ADE → B → C 순서로 표시한다", () => {
    const { board } = setup();
    for (const key of [1, 4, 5, 2, 3]) assert.ok(board.receive(cheer(key), 0));
    const view = (at: number) => ({ ...frame(at, width <= 390), width, height: width === 1000 ? 440 : 216 });
    let at = 0;
    for (const batch of [["1", "2", "3"], ["4"], ["5"]]) {
      const measured: string[] = [];
      const screen = view(at);
      const first = board.draw({ ...screen, measure: id => {
        measured.push(id.split(":")[1]);
        return screen.measure();
      } });
      assert.deepEqual(measured, batch);
      clearOfObstacles(first, screen);
      assert.deepEqual(keys(first), batch);
      assert.equal(first.started.length, batch.length);
      assert.ok(first.visible.every(v => v.remainingMs === 4000));
      const last = board.draw(view(at + 3999));
      assert.deepEqual(keys(last), batch);
      assert.ok(last.visible.every(v => v.remainingMs === 1));
      assert.deepEqual(last.started, []);
      at += 4000;
    }
    assert.deepEqual(board.draw(view(at)).visible, []);
    assert.deepEqual(board.getSnapshot(), []);
  });
}

test("같은 우측 구역을 본인이 선점해도 중앙·좌측은 계속 표시하고 우측만 소리 없이 복원한다", () => {
  const { board } = setup(4);
  const first = board.draw(frame(0));
  assert.deepEqual(keys(first), ["1", "2", "3"]);
  assert.ok(board.optimistic(local, appearance));
  const own = board.draw(frame(1000));
  assert.deepEqual(keys(own), ["self", "1", "2"]);
  assert.deepEqual(own.visible.map(v => v.item.section), ["right", "front", "left"]);
  assert.deepEqual(own.visible.map(v => v.remainingMs), [4000, 3000, 3000]);
  assert.deepEqual(own.stopped, [first.visible[2].item.id]);
  assert.deepEqual(own.started, [own.visible[0].item.id]);
  clearOfObstacles(own, frame(1000));
  const next = board.draw(frame(4000));
  assert.deepEqual(keys(next), ["self", "4"]);
  assert.deepEqual(next.started, [next.visible[1].item.id]);
  const restored = board.draw(frame(5000));
  assert.deepEqual(keys(restored), ["3", "4"]);
  assert.deepEqual(restored.visible.map(v => v.remainingMs), [3000, 3000]);
  assert.deepEqual(restored.started, []);
  assert.deepEqual(board.draw(frame(7999)).visible.map(v => v.remainingMs), [1, 1]);
  assert.deepEqual(keys(board.draw(frame(8000))), []);
});

test("측정 전 또는 너무 큰 선두는 다른 구역을 막지 않고 먼저 보인 응원이 좁은 화면에 남는다", () => {
  const { board } = setup(3);
  const screen = frame(0, true);
  const first = board.draw({ ...screen, measure: id => id.endsWith(":1") ? undefined : screen.measure() });
  assert.deepEqual(keys(first), ["2", "3"]);
  const tight = { ...screen, at: 500, height: 72 };
  const one = board.draw(tight);
  assert.deepEqual(keys(one), ["2"]);
  assert.deepEqual(one.stopped, [first.visible[1].item.id]);
  const both = board.draw({ ...screen, at: 1000, measure: id =>
    id.endsWith(":1") ? { width: 321, height: 72 } : screen.measure() });
  assert.deepEqual(keys(both), ["2", "3"]);
  assert.deepEqual(both.visible.map(v => v.remainingMs), [3000, 3500]);
  assert.deepEqual(both.started, []);
  const all = board.draw({ ...screen, at: 1500, height: 216 });
  assert.deepEqual(keys(all), ["2", "3", "1"]);
  assert.deepEqual(all.started, [all.visible[2].item.id]);
  assert.deepEqual(all.visible.map(v => v.remainingMs), [2500, 3000, 4000]);
});

test("긴 문구와 짧은 문구가 경쟁할 때 함께 들어가는 두 구역은 먼저 진행한다", () => {
  const { board } = setup(3);
  const small = { ...frame(0, true), height: 144, measure: (id: string) =>
    ({ width: 206, height: id.endsWith(":1") ? 115 : 72 }) };
  const both = board.draw(small);
  assert.deepEqual(keys(both), ["2", "3"]);
  clearOfObstacles(both, small);
  const last = board.draw({ ...small, at: 4000 });
  assert.deepEqual(keys(last), ["1"]);
  assert.equal(last.visible[0].remainingMs, 4000);

  // With a previously started head, shrinking the same screen must instead
  // pause the newer two, preserving their remaining time and start history.
  const active = setup(3).board;
  const wide = { ...small, height: 259 };
  assert.deepEqual(keys(active.draw(wide)), ["1", "2", "3"]);
  const narrowed = active.draw({ ...small, at: 500 });
  assert.deepEqual(keys(narrowed), ["1"]);
  assert.equal(narrowed.visible[0].remainingMs, 3500);
  const resumed = active.draw({ ...wide, at: 1500 });
  assert.deepEqual(resumed.visible.map(v => v.remainingMs), [2500, 3500, 3500]);
  assert.deepEqual(resumed.started, []);
});

test("모바일 본인 선점 뒤 최근 타인은 새 대기보다 먼저 남은 3초만 복원한다", () => {
  const { board } = setup(3);
  const before = board.draw(frame(0, true));
  assert.ok(board.optimistic(local, appearance));
  const own = board.draw(frame(1000, true));
  assert.deepEqual(keys(own), ["self", "1"]);
  assert.deepEqual(own.stopped, [before.visible[1].item.id]);
  assert.deepEqual(own.started, [own.visible[0].item.id]);
  assert.equal(own.visible[0].rect.bottom, 104);
  assert.deepEqual(own.visible[0].pointer.to, { x: 160, y: 112 });
  clearOfObstacles(own, frame(1000, true));
  const resumed = board.draw(frame(4000, true));
  assert.deepEqual(keys(resumed), ["self", "2"]);
  assert.deepEqual(resumed.visible.map(v => v.remainingMs), [1000, 3000]);
  assert.deepEqual(resumed.started, []);
  const later = board.draw(frame(5000, true));
  assert.deepEqual(keys(later), ["2", "3"]);
  assert.deepEqual(later.started, [later.visible[1].item.id]);
  assert.deepEqual(keys(board.draw(frame(6999, true))), ["2", "3"]);
  assert.deepEqual(keys(board.draw(frame(7000, true))), ["3"]);
});

test("시점과 화면 폭 변경, HUD 혼잡, 좌석 유실과 측정 대기는 표시 시간과 음향을 보존한다", () => {
  const { board } = setup(4);
  assert.deepEqual(board.draw({ ...frame(0), measure: () => undefined }).started, []);
  const first = board.draw(frame(9000));
  assert.equal(first.visible[0].remainingMs, 4000);
  assert.deepEqual(keys(first), ["1", "2", "3"]);
  const narrow = { ...frame(9500, true), projectSeat: () => undefined,
    blocked: [{ left: 0, top: 80, right: 320, bottom: 200 }] };
  const one = board.draw(narrow);
  assert.deepEqual(keys(one), ["1"]);
  clearOfObstacles(one, narrow);
  assert.equal(one.visible[0].rect.top, 0);
  assert.equal(one.visible[0].pointer.edge, "waiting");
  assert.equal(one.stopped.length, 2);
  assert.deepEqual(one.started, []);
  board.pause(10_000);
  const again = board.draw({ ...frame(25_000), projectSeat: () => ({
    x: 1000, y: 200, size: 0, angle: 0.3, edge: "behind",
  }) });
  clearOfObstacles(again, frame(25_000));
  assert.equal(again.visible[0].rect.right, 1000);
  assert.equal(again.visible[0].pointer.angle, 0.3);
  assert.deepEqual(again.visible.map(v => v.remainingMs), [3000, 3500, 3500]);
  assert.deepEqual(again.started, []);
});

test("남은 두 칸에 들어가도록 재배치하고, 좌석 없는 본인도 가려지지 않는다", () => {
  const { board } = setup(2);
  const view = { ...frame(0, true), height: 144, projectSeat: () => undefined };
  assert.ok(board.optimistic(local, appearance));
  const active = board.draw(view);
  assert.deepEqual(keys(active), ["self", "1"]);
  assert.equal(active.visible[0].pointer.edge, "waiting");
  clearOfObstacles(active, view);
  const tight = { ...view, at: 50, projectSeat: () => ({ x: 160, y: 108, angle: 0, edge: null, size: 20 }) };
  const shifted = board.draw(tight);
  assert.deepEqual(keys(shifted), ["self", "1"]);
  clearOfObstacles(shifted, tight);
  assert.deepEqual(shifted.started, []);
});

test("종료 직전 승인과 미확정 전송은 RESULT에서 이어지고 새 경기에서 표시·대기·음향을 버린다", () => {
  const { board, sender } = setup();
  const attempt = sender.begin(local, 30, race(), 59_500)!;
  board.optimistic(attempt, appearance);
  board.draw(frame(59_500));
  board.sync(race("RESULT"));
  sender.sync("a", "race");
  assert.ok(board.receive(cheer(1, 59_999), 0));
  assert.equal(board.receive(cheer(2, 60_000), 0), false);
  const result = { ...frame(60_000, true), projectSeat: () => undefined, blocked: [
    { left: 0, top: 0, right: 320, bottom: 36 }, { left: 0, top: 118, right: 320, bottom: 200 },
  ] };
  const now = board.draw(result);
  clearOfObstacles(now, result);
  assert.deepEqual(keys(now), ["self"]);
  assert.equal(now.visible[0].remainingMs, 3500);
  assert.deepEqual(now.started, []);
  assert.equal(sender.response(attempt, 200, { accepted: true, retryAtMs: 62_500 })?.refresh, true);
  assert.equal(board.optimistic(local, appearance), false);
  assert.equal(setup().sender.begin(local, 30, race("RESULT"), 59_500), undefined);
  assert.equal(board.draw({ ...result, at: 63_499 }).visible[0].remainingMs, 1);
  const next = board.draw({ ...result, at: 63_500 });
  assert.deepEqual(keys(next), ["1"]);
  assert.equal(next.visible[0].remainingMs, 4000);
  assert.ok(board.receive(cheer(3, 59_995), 0));
  assert.deepEqual(board.sync(race("RACING", "next")), [next.visible[0].item.id]);
  assert.equal(board.receive(cheer(4), 0), false);
  assert.deepEqual(board.draw(frame(64_000)), { started: [], stopped: [], visible: [] });
});

test("재접속 이전 방송, 무료 응원과 잘못된 공개 이벤트는 황금 대기열을 만들지 않는다", () => {
  const { board } = setup(2);
  board.draw(frame(0));
  board.clear();
  assert.equal(board.receive(cheer(1), 0), false);
  assert.equal(board.receive(cheer(3), 1), false);
  assert.equal(board.receive({ ...cheer(4), golden: false }, 0), false);
  assert.equal(board.receive({ ...cheer(5), phrase: "BOO" }, 0), false);
  assert.deepEqual(board.draw(frame(5000)).visible, []);
});

for (const order of ["HTTP", "SSE", "late"]) {
  test(order + " 순서에서도 발신 창은 한 번만 연출·차감하고 다른 탭의 별도 전송은 표시한다", async () => {
    const { board, sender } = setup();
    const publicId = await goldenCheerId(local.request.requestId);
    const input = { ...local, publicId };
    const attempt = sender.begin(input, 30, race(), 0)!;
    assert.ok(board.optimistic(attempt, appearance));
    assert.equal(sender.getSnapshot().pointsOverride, 20);
    assert.equal(sender.getSnapshot().retryAtMs, 0);
    assert.equal(sender.getSnapshot().goldenUsed, false);
    assert.equal(sender.begin(input, 30, race(), 0), undefined);
    const pendingRead = sender.startWalletRead()!;
    const event = { ...cheer(1), senderKey: local.senderKey, publicId, title: "title-golden-voice" };
    const ok = { accepted: true, retryAtMs: 3000 };
    if (order === "SSE") assert.equal(board.receive(event, 0), false);
    if (order === "HTTP") assert.ok(sender.response(attempt, 200, ok));
    const first = board.draw(frame(0));
    assert.equal(first.started.length, 1);
    assert.equal(first.visible[0].item.self, true);
    assert.equal("request" in first.visible[0].item, false);
    if (order !== "late") assert.equal(board.receive(event, 0), false);
    if (order !== "late") {
      assert.equal(board.getSnapshot()[0].title, "title-golden-voice");
      assert.deepEqual(board.draw(frame(1)).started, []);
    }
    if (order !== "HTTP") assert.ok(sender.response(attempt, 200, ok));
    assert.equal(sender.response(attempt, 200, ok), undefined);
    assert.equal(sender.getSnapshot().pointsOverride, 20);
    assert.equal(sender.getSnapshot().goldenUsed, true);
    assert.equal(sender.getSnapshot().retryAtMs, 3000);
    assert.equal(sender.walletRead(pendingRead, "a"), false);
    assert.ok(sender.walletRead(sender.startWalletRead()!, "a"));
    assert.equal(sender.getSnapshot().pointsOverride, undefined);
    assert.deepEqual(board.draw(frame(4000)).visible, []);
    assert.equal(board.receive(event, 0), false);
    assert.deepEqual(board.draw(frame(4500)).started, []);
    const other = { ...cheer(2), senderKey: local.senderKey };
    assert.ok(board.receive(other, 0));
    assert.equal(board.receive(other, 0), false);
    const after = board.draw(frame(5000));
    assert.deepEqual(keys(after), [local.senderKey]);
    assert.equal(after.started.length, 1);
    assert.equal(after.visible[0].item.self, false);
    assert.deepEqual(board.draw(frame(5001)).started, []);
  });
}

test("확정 거절은 연출·예약음을 취소하고 잔액·공통 제한을 서버 값에 맞춘다", () => {
  const { board, sender } = setup(2);
  const attempt = sender.begin(local, 30, race(), 0)!;
  board.optimistic(attempt, appearance);
  const first = board.draw(frame(0, true));
  const action = sender.response(attempt, 429, { code: "CHEER_COOLDOWN", retryAtMs: 3000 })!;
  assert.ok(action.refresh && action.cancel);
  assert.equal(board.cancel(action.cancel), first.visible[0].item.id);
  const state = sender.getSnapshot();
  assert.equal(state.pointsOverride, undefined);
  assert.equal(state.phase, "rejected");
  assert.equal(state.code, "CHEER_COOLDOWN");
  assert.equal(state.retryAtMs, 3000);
  assert.equal(state.goldenUsed, false);
  const next = board.draw(frame(500, true));
  assert.deepEqual(keys(next), ["1", "2"]);
  assert.deepEqual(next.started, [next.visible[1].item.id]);
  assert.equal(sender.begin(local, 30, race(), 2999), undefined);
  const later = sender.begin(local, 30, race(), 3000)!;
  assert.ok(later);
  assert.equal(sender.response(attempt, 200, { accepted: true, retryAtMs: 5000 }), undefined);
  assert.ok(sender.response(later, 409, { code: "INSUFFICIENT_POINTS" })?.cancel);
  assert.equal(sender.getSnapshot().retryAtMs, 3000);
});

test("응답 유실, 503과 missing은 미확정이며 같은 요청 재시도와 확인 성공으로 한 번만 확정한다", () => {
  const { board, sender } = setup();
  const attempt = sender.begin(local, 30, race(), 0)!;
  board.optimistic(attempt, appearance);
  assert.equal(board.draw(frame(0)).started.length, 1);
  sender.response(attempt, 0);
  const check = sender.startCheck()!;
  assert.deepEqual(check.body, { scope: "a", raceId: "race", requestId: local.request.requestId,
    racerId: "melon", phrase: "WIN" });
  sender.checked(check, { requestStatus: "missing", goldenUsed: false, retryAtMs: 0 });
  assert.equal(sender.getSnapshot().phase, "unknown");
  assert.ok(sender.walletRead(sender.startWalletRead()!, "a"));
  assert.equal(sender.getSnapshot().pointsOverride, 20);
  const retry = sender.retry(attempt)!;
  assert.deepEqual(retry.request, attempt.request);
  sender.response(retry, 503, { code: "CHEER_UNAVAILABLE" });
  assert.equal(sender.getSnapshot().phase, "unknown");
  const action = sender.checked(sender.startCheck()!, { goldenUsed: true, requestStatus: "accepted", retryAtMs: 3000 });
  assert.ok(action?.refresh);
  assert.equal(action.cancel, undefined);
  assert.equal(sender.getSnapshot().phase, "accepted");
  assert.equal(sender.retry(retry), undefined);
  assert.equal(sender.response(retry, 409, { code: "CHEERING_CLOSED" }), undefined);
  assert.deepEqual(board.draw(frame(4000)).started, []);
});

test("계정 A→B→A 및 새 경기 전환 시 이전 응답·조회·재시도를 무효화한다", () => {
  const { sender, board } = setup();
  const attempt = sender.begin(local, 30, race(), 0)!;
  board.optimistic(attempt, appearance);
  sender.response(attempt, 0);
  const oldRead = sender.startWalletRead()!;
  const oldCheck = sender.startCheck()!;
  const cancel = sender.sync("b", "race")!;
  assert.ok(board.cancel(cancel));
  assert.deepEqual(board.draw(frame(0)).started, []);
  assert.equal(sender.getSnapshot().pointsOverride, undefined);
  assert.equal(sender.begin(local, 30, race(), 0), undefined);
  sender.sync("a", "race");
  const current = sender.begin(local, 60, race(), 0)!;
  assert.equal(sender.retry(attempt), undefined);
  assert.equal(sender.walletRead(oldRead, "a"), false);
  const ok = { goldenUsed: true, requestStatus: "accepted", retryAtMs: 3000 } as const;
  assert.equal(sender.checked(oldCheck, ok), undefined);
  assert.equal(sender.response(attempt, 409, { code: "GOLDEN_ALREADY_USED" }), undefined);
  assert.equal(sender.getSnapshot().pending, current);
  assert.equal(sender.getSnapshot().pointsOverride, 50);
  sender.sync("a", "next");
  assert.equal(sender.response(current, 200, { accepted: true, retryAtMs: 3000 }), undefined);
  assert.equal(sender.getSnapshot().goldenUsed, false);
  assert.equal(sender.getSnapshot().pointsOverride, undefined);
});

test("뒤늦은 개인 조회가 최신 사용 여부와 공통 제한을 되돌리지 않는다", () => {
  const { sender } = setup();
  const first = sender.startCheck()!;
  const last = sender.startCheck()!;
  assert.deepEqual(last.body, { raceId: "race", scope: "a" });
  sender.checked(last, { goldenUsed: true, retryAtMs: 6000, requestStatus: null });
  sender.checked(first, { goldenUsed: false, retryAtMs: 0, requestStatus: null });
  assert.equal(sender.getSnapshot().retryAtMs, 6000);
  assert.equal(sender.getSnapshot().goldenUsed, true);
  assert.equal(sender.begin(local, 30, race(), 7000), undefined);
});

test("긴 본인 응원만 별도 줄에서 표시하고 중앙은 계속 재생한다", () => {
  const { board } = setup(1);
  const short = (at: number) => ({
    ...frame(at), width: 288, height: 144, allowDock: true,
    blocked: [{ left: 0, top: 0, right: 288, bottom: 64 }],
    measure: (id: string) => id.endsWith(":self") ? { width: 286, height: 91 } : { width: 165, height: 55 },
  });
  board.draw(short(0));
  board.optimistic(local, appearance);
  const mixed = board.draw(short(500));
  assert.deepEqual(keys(mixed), ["self", "1"]);
  assert.equal(mixed.visible[0].rect.top, 144);
  assert.ok(mixed.visible[1].rect.bottom <= 144);
  const next = board.draw(short(1500));
  assert.deepEqual(next.visible.map(v => v.remainingMs), [3000, 2500]);
  assert.deepEqual(next.started, []);
});

test("전용 문구와 레이서가 본인 미리보기·승인·같은 구역 대기 후 표시까지 일치한다", () => {
  for (const [phrase, expected] of [
    ["WIN", "🔮 수박 미래에서 왔다. 이번 판 우승이다!"],
    ["HOLD_ON", "✨ 수박 기적의 버티기 가즈아아!!"],
    ["ALL_IN", "🙏 수박 제발 한 번만 살려줘!!"],
    ["PUSH", "💥 수박 다 날려버려! 싹 다!!"],
  ] as const) {
    const { board } = setup();
    const { board: viewer } = setup(1);
    const event = { ...cheer(4), phrase, publicId: local.publicId, senderKey: local.senderKey };
    viewer.setAudience({ getSection: () => "front" });
    const message = (draw: Draw) => draw.visible.map(({ item }) => goldenMessage(item.phrase, item.name));
    assert.ok(board.optimistic({ ...local, request: { ...local.request, phrase } }, appearance));
    assert.deepEqual(message(board.draw(frame(0))), [expected]);
    assert.equal(board.receive(event, 0), false);
    const confirmed = board.draw(frame(1));
    assert.deepEqual(confirmed.started, []);
    assert.deepEqual(message(confirmed), [expected]);
    assert.ok(viewer.receive(event, 0));
    assert.deepEqual(keys(viewer.draw(frame(0))), ["1"]);
    const next = viewer.draw(frame(4000));
    assert.deepEqual(keys(next), ["self"]);
    assert.deepEqual(message(next), [expected]);
  }
});

test("320·390px에서 줄바꿈으로 커진 황금 말풍선은 가용 높이에 맞춰 겹침 없이 보류·복원한다", () => {
  for (const width of [320, 390]) {
    const { board } = setup(3);
    const screen = { ...frame(0, true), width, height: 336, measure: () => ({ width: width - 2, height: 112 }) };
    const first = board.draw(screen);
    assert.equal(first.started.length, 3);
    clearOfObstacles(first, screen);
    const narrow = { ...screen, at: 200, height: 223 };
    const held = board.draw(narrow);
    assert.deepEqual(keys(held), ["1"]);
    clearOfObstacles(held, narrow);
    const restored = board.draw({ ...screen, at: 500 });
    assert.deepEqual(restored.started, []);
    assert.deepEqual(restored.visible.map(v => v.remainingMs), [3500, 3800, 3800]);
    clearOfObstacles(restored, screen);
  }
});

test("403 출처 거절은 임시 차감과 본인 연출을 해제한다", () => {
  const { board, sender } = setup();
  const attempt = sender.begin(local, 30, race(), 0)!;
  board.optimistic(attempt, appearance);
  assert.equal(sender.getSnapshot().pointsOverride, 20);
  const action = sender.response(attempt, 403, { code: "INVALID_ORIGIN" });
  assert.ok(action?.cancel && action.refresh);
  board.cancel(action.cancel);
  assert.deepEqual(keys(board.draw(frame(1))), []);
  const state = sender.getSnapshot();
  assert.equal(state.phase, "rejected");
  assert.equal(state.pending, undefined);
  assert.equal(state.pointsOverride, undefined);
});

test("좁은 화면에서 무료 응원 공간을 비우고 보류한 황금 응원의 표시 시간을 보존한다", () => {
  const { board } = setup(3);
  const screen = { ...frame(0), width: 288, height: 240, measure: () => ({ width: 286, height: 76 }) };
  assert.equal(board.draw(screen).visible.length, 3);
  const during = board.draw({ ...screen, at: 500, reactionSize: { width: 268, height: 68 } });
  assert.equal(during.visible.length, 2);
  const slots = goldenLayout(screen, during.visible.map(v => v.rect), [{ width: 268, height: 68 }]);
  assert.equal(slots.length, 1);
  const after = board.draw({ ...screen, at: 1500 });
  assert.deepEqual(after.visible.map(v => v.remainingMs), [2500, 2500, 3500]);
  assert.deepEqual(after.started, []);
});

test("세 구역의 좌석·화면 밖·미상 크기를 먼저 반영하고 무료 반응과 함께 재배치한다", () => {
  const { board } = setup(3);
  for (const [at, width, bodyWidth, bodyHeight, edgeHeight, reactionHeight] of [
    [0, 320, 288, 55, 59, 39],
    [1000, 390, 330, 62, 56, 45],
    [2000, 1440, 398, 76, 59, 54],
    [3999, 320, 288, 55, 59, 39],
  ]) {
    const height = bodyHeight + 2 * edgeHeight + reactionHeight;
    const view = {
      ...frame(at), width, height, reactionSize: { width: 184, height: reactionHeight },
      projectSeat: (key: string) => key === "3" ? undefined : key === "2"
        ? { x: 0, y: 80, size: 0, angle: Math.PI, edge: "outside" as const }
        : { x: width / 2, y: 110, size: 20, angle: 0, edge: null },
    };
    const draw = board.draw({ ...view, measure: (id, edge) => {
      assert.equal(edge, id.endsWith(":1") ? null : id.endsWith(":2") ? "outside" : "waiting");
      return edge ? { width: 306, height: edgeHeight } : { width: bodyWidth, height: bodyHeight };
    } });
    assert.deepEqual(keys(draw), ["1", "2", "3"]);
    assert.deepEqual(draw.visible.map(v => v.pointer.edge), [null, "outside", "waiting"]);
    assert.equal(draw.visible[1].pointer.angle, Math.PI);
    assert.deepEqual(draw.visible.map(v => v.rect.bottom - v.rect.top), [bodyHeight, edgeHeight, edgeHeight]);
    clearOfObstacles(draw, view);
    const [free] = goldenLayout(view, draw.visible.map(v => v.rect), [{ width: 184, height: reactionHeight }]);
    assert.ok(free && free.bottom <= height);
    clearOfObstacles(draw, { ...view, blocked: [free] });
    assert.ok(draw.visible.every(v => v.remainingMs === 4000 - at));
    assert.equal(draw.started.length, at === 0 ? 3 : 0);
  }
  assert.deepEqual(board.draw(frame(4000)).visible, []);
});

test("본인 응원은 별도 줄에서 방향 표시로 다시 재고 같은 화면에서 크기가 진동하지 않는다", () => {
  const { board } = setup(1);
  assert.ok(board.optimistic(local, appearance));
  for (const at of [0, 16, 32, 1000, 3999]) {
    const height = at < 1000 ? 52 : 120;
    const draw = board.draw({ ...frame(at, true), height, allowDock: true,
      measure: (id, edge) => !id.endsWith(":self") ? { width: 198, height: 43 }
        : edge ? { width: 306, height: 72 } : { width: 288, height: 56 } });
    assert.deepEqual(keys(draw), ["self", "1"]);
    const [own, other] = draw.visible;
    assert.ok(other.rect.bottom <= height);
    if (height === 52) {
      assert.equal(own.pointer.edge, "waiting");
      assert.deepEqual(own.rect, { left: 7, right: 313, top: 52, bottom: 124 });
    } else {
      assert.equal(own.pointer.edge, null);
      assert.equal(own.rect.bottom - own.rect.top, 56);
      clearOfObstacles(draw, { ...frame(at, true), height });
    }
    assert.equal(draw.started.length, at === 0 ? 2 : 0);
    assert.deepEqual(draw.visible.map(v => v.remainingMs), [4000 - at, 4000 - at]);
  }
  assert.deepEqual(board.draw(frame(4000)).visible, []);
});

test("무료 응원 옆에 공간이 있으면 세 구역을 함께 표시한다", () => {
  const { board } = setup(3);
  const reactionSize = { width: 120, height: 40 };
  const view = { ...frame(0), width: 358, height: 144, reactionSize,
    measure: () => ({ width: 218, height: 46 }) };
  const draw = board.draw(view);
  assert.equal(draw.visible.length, 3);
  const [slot] = goldenLayout(view, draw.visible.map(v => v.rect), [reactionSize]);
  assert.ok(slot);
  clearOfObstacles(draw, { ...view, blocked: [slot] });
});

test("별도 줄에서도 화면 밖 발신자의 왼쪽 방향을 유지한다", () => {
  const { board } = setup();
  board.optimistic(local, appearance);
  const draw = board.draw({ ...frame(0), allowDock: true, height: 42,
    projectSeat: () => ({ x: 0, y: 15, size: 0, angle: Math.PI, edge: "outside" as const }) });
  assert.equal(draw.visible[0].rect.top, 42);
  assert.equal(draw.visible[0].pointer.angle, Math.PI);
  assert.equal(draw.visible[0].pointer.edge, "outside");
});

test("다른 탭 사용이 확인되면 이전 제한 안내를 해제한다", () => {
  const { sender } = setup();
  const attempt = sender.begin(local, 30, race(), 0)!;
  sender.response(attempt, 429, { code: "CHEER_COOLDOWN", retryAtMs: 3000 });
  sender.checked(sender.startCheck()!, { goldenUsed: true, retryAtMs: 3000, requestStatus: null });
  assert.equal(sender.getSnapshot().goldenUsed, true);
  assert.equal(sender.getSnapshot().code, undefined);
});

test("송출 저장 장애는 최초 시각으로만 재시도하며 재결제·재방송하지 않는다", async t => {
  const errors = t.mock.method(console, "error", () => {});
  const login = { userId: "account", token: "private", scope: "a" };
  const input = { ...local.request, raceId: "12345678-1234-4234-8234-123456789012" };
  for (const permanent of [false, true]) {
    let receipt: CheerDecision["fresh"];
    let debits = 0;
    const attempts: unknown[][] = [];
    const sends: Array<((at: Date) => void) | undefined> = [];
    const receive = createCheerReceiver({
      async transact(_login, request, decide) {
        const result = decide({
          raceId: request.raceId, status: "RACING", entered: true, nickname: "관중",
          expiresAt: new Date(200000), serverTime: new Date(1500), sampledAt: 0,
          raceStartsAt: new Date(0), raceEndsAt: new Date(60000), endTick: 3600, overtimePlaybackRate: 2, eliminations: [],
        }, receipt);
        if (result.fresh?.golden) {
          debits++;
          receipt = result.fresh;
        }
        return result;
      },
      async recordBroadcast(...args) {
        attempts.push(args);
        if (permanent || attempts.length === 1) throw new Error("private");
      },
    }, () => "seat", (_event, sent) => sends.push(sent), () => 0);
    const paid = await receive(login, input);
    assert.equal(paid.status, 200);
    assert.equal(attempts.length, 0);
    const at = new Date(2100);
    assert.ok(sends[0]);
    sends[0](at);
    await setImmediate();
    assert.deepEqual(attempts, Array(permanent ? 3 : 2).fill([login.userId, input.requestId, at]));
    assert.deepEqual(await receive(login, input), paid);
    assert.equal(debits, 1);
    assert.equal(sends.length, 1);
    assert.equal(errors.mock.callCount(), permanent ? 1 : 0);
  }
});
