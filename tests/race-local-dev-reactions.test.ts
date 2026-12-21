import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { CheerBoard } from "../src/features/arena-playback/cheer-board";
import { GoldenBoard } from "../src/features/arena-playback/golden-board";
import { createArenaSync } from "../src/features/arena-playback/sync";
import { createCheerReceiver } from "../src/features/race-lifecycle/cheers";
import { raceTiming } from "../src/shared/replay/timing";
import { liveRacers, planReactions, sendReactions, type ReactionCommand } from "../src/features/local-dev-tools/reactions";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import { reactionKind } from "../src/shared/cheers";
import { readCommand } from "../src/shared/local-dev/access";
import { getTrackSettings } from "../src/shared/replay/track";

type FreeCommand = Extract<ReactionCommand, { op: "send" }>;
const command: FreeCommand = {
  action: "reaction", op: "send", requestId: randomUUID(), raceId: randomUUID(),
  section: "all", count: 4, message: "WIN", target: "random", intervalMs: 0,
};
const senders = [
  { userId: "a", key: "one", section: "left", bet: "red" },
  { userId: "b", key: "two", section: "right", bet: "green" },
  { userId: "c", key: "three", section: "left", bet: "blue" },
  { userId: "d", key: "four", section: "front" },
] as const;
const active = new Map<string, string>(senders.map(s => [s.userId, s.key]));
const plan = (patch: Partial<FreeCommand> = {}) =>
  planReactions({ ...command, ...patch }, 7, ["red", null, "blue"], [...senders], n => n - 1);

test("일반 반응 명령은 전용 문구·임의 계정·잘못된 구역, 인원, 레인, 비율과 간격을 거절한다", async () => {
  const read = (patch: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...command, ...patch }),
  }));
  for (const patch of [{}, { message: "BOO", target: [1, 2] }, { message: 0, section: "left", intervalMs: 250 },
    { message: 100, section: "right", target: "bet", intervalMs: 10000 }]) {
    assert.deepEqual(await read(patch), { ...command, ...patch });
  }
  for (const patch of [{ target: [] }, { target: [1, 1] }, { target: [0] }, { target: [11] }, { target: "a" },
    { raceId: "123" }, { count: 201 }, { count: 0 }, { section: "toString" }, { message: "직접 입력" },
    { message: -1 }, { message: 101 }, { message: 1.1 }, { intervalMs: 249 }, { intervalMs: 10001 },
    { userId: "a" }, { golden: true }, { proof: "test" }]) assert.equal(await read(patch), undefined);
});

test("경기 시작부터 종료 직전까지 탈락 틱이 지난 레이서를 제외하고 레인 번호를 유지한다", () => {
  const race = {
    status: "RACING" as const, raceStartsAt: new Date(1000), raceEndsAt: new Date(63000),
    endTick: 3840, trackConfig: getTrackSettings("STANDARD"),
    entries: ["red", "green", "blue"].map(racerId => ({ racerId })),
    eliminations: [{ racerId: "green", tick: 3720, lastValidProgressMeters: 0 }],
  };
  const at = (ms: number) => liveRacers(race, new Date(ms));
  assert.deepEqual(at(999), []);
  assert.deepEqual(at(1000), ["red", "green", "blue"]);
  assert.deepEqual(at(61999), at(1000));
  assert.deepEqual(at(62000), ["red", null, "blue"]);
  assert.deepEqual(at(63000), []);
  assert.deepEqual(liveRacers({ ...race, status: "LOCKED" }, new Date(1000)), []);
});

test("구역과 인원에 맞춰 복수 생존 대상을 분배하고 본인 베팅이 없거나 탈락하면 제외한다", () => {
  assert.throws(() => plan({ target: [1, 2] }), /탈락/);
  assert.throws(() => plan({ target: [9] }), /미출전/);
  const left = plan({ section: "left", target: [3, 1], message: "SLIP" });
  assert.equal(left.result.shortage, 2);
  assert.deepEqual(left.remaining, [
    { userId: "a", key: "one", racerId: "blue", phrase: "SLIP" },
    { userId: "c", key: "three", racerId: "red", phrase: "SLIP" },
  ]);
  const bets = plan({ target: "bet" });
  assert.deepEqual(bets.remaining.map(d => d.racerId), ["red", "blue"]);
  assert.equal(bets.result.noBet, 1);
  assert.equal(bets.result.eliminated, 1);
  assert.equal(bets.result.shortage, 2);
  assert.deepEqual(plan({ count: 1 }).remaining.map(d => d.racerId), ["blue"]);
  for (const message of [0, 25, 50, 75, 100]) {
    assert.equal(plan({ message }).remaining.filter(d => reactionKind(d.phrase) === "cheer").length, message / 25);
  }
});

test("동시 전송은 한 명당 한 번만 시도하고 쿨다운·탈락·오류를 구분한다", async () => {
  const calls: string[] = [];
  const codes = ["OK", "CHEER_COOLDOWN", "RACER_UNAVAILABLE", "CHEER_UNAVAILABLE"];
  const batch = await sendReactions(plan(), active, () => 100, async d => {
    calls.push(d.userId);
    return codes.shift()!;
  });
  assert.deepEqual(calls, ["a", "b", "c", "d"]);
  assert.equal(batch.remaining.length, 0);
  assert.equal(batch.result.accepted, 1);
  assert.equal(batch.result.cooldown, 1);
  assert.equal(batch.result.eliminated, 1);
  assert.equal(batch.result.failed, 1);
});

test("순차 대기 중 재입장 세션은 대체하지 않고 경기 종료 시 남은 전송을 폐기한다", async () => {
  const first = await sendReactions(plan({ intervalMs: 500 }), active, () => 100, async () => "OK");
  assert.equal(first.due, 600);
  const changed = new Map(active).set("b", "replacement");
  const waiting = await sendReactions(first, changed, () => 599, async () => assert.fail());
  assert.equal(waiting.result.departed, 1);
  assert.deepEqual(waiting.remaining.map(d => d.userId), ["c", "d"]);
  const last = await sendReactions(waiting, changed, () => 600, async d => {
    assert.equal(d.userId, "c");
    return "CHEERING_CLOSED";
  });
  assert.equal(last.result.closed, 2);
  assert.equal(last.remaining.length, 0);
});

test("황금 신청은 전용 네 문구와 랜덤만 허용하고 야유·비율·가격 조작은 거절한다", async () => {
  const golden = { ...command, op: "golden" };
  const read = (message: unknown, patch = {}) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...golden, message, ...patch }),
  }));
  for (const message of ["WIN", "PUSH", "HOLD_ON", "ALL_IN", "random"]) {
    assert.deepEqual(await read(message), { ...golden, message });
  }
  for (const message of ["BOO", "SLIP", "TIRED", "GO_HOME", 0, 100, "자유 입력", "toString"]) {
    assert.equal(await read(message), undefined);
  }
  assert.equal(await read("WIN", { expectedPrice: 0 }), undefined);
  assert.equal(await read("random", { op: "send" }), undefined);
});

test("황금은 발신자별로 전용 문구를 추첨하고 구역·베팅 대상과 재신청·잔액 제한을 지킨다", async () => {
  const golden = { ...command, op: "golden", message: "random" } as const;
  const batch = planReactions({ ...golden, target: [1, 3] }, 7, ["red", null, "blue"], [...senders], limit => {
    assert.equal(limit, 4);
    return 3;
  });
  assert.deepEqual(batch.remaining.map(d => d.racerId), ["red", "blue", "red", "blue"]);
  assert.ok(batch.remaining.every(d => reactionKind(d.phrase) === "cheer"));
  const fixed = planReactions({ ...golden, section: "left", target: "bet", message: "PUSH" },
    7, ["red", null, "blue"], [...senders], () => assert.fail());
  assert.deepEqual(fixed.remaining.map(d => [d.userId, d.racerId, d.phrase]), [["a", "red", "PUSH"], ["c", "blue", "PUSH"]]);
  const codes = ["OK", "CHEER_COOLDOWN", "INSUFFICIENT_POINTS", "GOLDEN_ALREADY_USED"];
  const { result } = await sendReactions(batch, active, () => 0, async () => codes.shift()!);
  assert.deepEqual([result.accepted, result.cooldown, result.poor, result.duplicate, result.failed], [1, 1, 1, 1, 0]);
});

test("가상 연결은 송출로 세지 않고 실제 SSE가 모두 폐기된 황금 건만 한 번 반환 대상으로 알린다", async t => {
  const feed = createRaceFeed(async () => ({
    serverTime: new Date(4000),
    race: {
      id: command.raceId, roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 7, status: "RACING", totalBetPool: 0, participantCount: 0, entries: [],
      trackConfig: getTrackSettings("STANDARD"), bettingEndsAt: new Date(0), publishedAt: new Date(1000),
      raceStartsAt: new Date(3000), raceEndsAt: new Date(63000), replayUrl: "/replay", fallsUrl: "/falls",
      endTick: 3600, eliminations: [], finishedAt: null, winnerRacerId: null, cancelledAt: null, cancelReason: null,
    },
  }));
  const spectator = feed.subscribeSpectator({ userId: "local", token: "local-token" }, 0);
  t.after(() => spectator.close());
  const event = {
    raceId: command.raceId, racerId: "red", phrase: "WIN", golden: true, senderKey: "one", nickname: "관중",
    sequence: 1, serverTime: new Date().toISOString(), avatar: "default", title: null, publicId: "a".repeat(64),
  } as const;
  let drops = 0;
  let sent = 0;
  const send = () => feed.broadcastCheer(event, () => sent++, () => drops++);
  send();
  assert.equal(drops, 1);
  const streams = await Promise.all([1, 2].map(() => feed.events(new Request("http://localhost/events"))));
  for (const stream of streams) t.after(() => stream.body!.cancel());
  send();
  assert.equal(drops, 1);
  await streams[0].body!.cancel();
  assert.equal(drops, 1);
  await streams[1].body!.cancel();
  assert.equal(drops, 2);
  assert.equal(sent, 0);

  // The first connection remains buffered. A single enqueue on the
  // second one is sufficient, regardless of which connection closes first.
  const slow = (await feed.events(new Request("http://localhost/events"))).body!;
  const fast = (await feed.events(new Request("http://localhost/events"))).body!.getReader();
  t.after(() => slow.cancel());
  t.after(() => fast.cancel());
  await fast.read();
  send();
  assert.equal(sent, 1);
  await slow.cancel();
  await fast.cancel();
  assert.equal(drops, 2);
});

test("응원·야유의 재전송은 게임 3초, 인증 만료는 실제 시각을 따른다", async () => {
  let real = 1000;
  let game = 80_000;
  let broadcasts = 0;
  const send = createCheerReceiver(async () => ({
    raceId: command.raceId, status: "RACING", raceStartsAt: new Date(80_000), raceEndsAt: new Date(140_000),
    serverTime: new Date(game), realTime: new Date(real), sampledAt: real, clock: { rate: 0 },
    expiresAt: new Date(10_000), nickname: "관객", entered: true, endTick: 3600, eliminations: [], overtimePlaybackRate: 2,
  }), () => "seat", event => {
    assert.equal(Date.parse(event.serverTime), game);
    broadcasts++;
  }, () => real);
  const login = { userId: "one", token: "active" };
  const body = { raceId: command.raceId, racerId: "red", phrase: "WIN", requestId: randomUUID(), proof: "seat" };
  const first = await send(login, body);
  assert.deepEqual(first.body, { accepted: true, retryAtMs: 83_000 });
  real += 5000;
  assert.deepEqual(await send(login, body), first);
  const boo = { ...body, phrase: "BOO", requestId: randomUUID() };
  assert.equal((await send(login, boo)).status, 429);
  game += 3000;
  assert.equal((await send(login, boo)).status, 200);
  real = 10_000;
  assert.equal((await send(login, boo)).status, 401);
  assert.equal(broadcasts, 2);
});

test("정지·배속 중 말풍선과 구역 대기열이 게임 시각을 따르고 지난 효과를 재생하지 않는다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 0 });
  const iso = (ms: number) => new Date(ms).toISOString();
  const arena = createArenaSync(0);
  const free = new CheerBoard(Date.now);
  const gold = new GoldenBoard();
  const sync = (version: number, rate: number, raceMs: number) => {
    const value = arena.receive({
      raceId: command.raceId, roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 1, status: "RACING", sequence: 4, serverTime: iso(raceMs),
      raceStartsAt: iso(0), raceEndsAt: iso(60_000), bettingEndsAt: iso(0), bettingOpen: false,
      track: getTrackSettings("STANDARD"), timing: raceTiming(3600, 2),
      entries: [{ name: "수박", racerId: "red", laneIndex: 0 }],
      clock: { version, rate, speed: 2, realMs: Date.now(), sampleMs: Date.now(), raceMs, advancing: false, resetting: false },
    }, Date.now())!;
    free.reconcile(value);
    gold.sync(value.snapshot, value);
    return value;
  };
  const frame = () => gold.draw({ at: Date.now(), width: 1000, height: 400, blocked: [],
    projectSeat: () => undefined, measure: () => ({ width: 200, height: 72 }) });
  const initial = sync(1, 0, 1000);
  const event = { raceId: command.raceId, racerId: "red", sequence: 1, senderKey: "one", nickname: "관객",
    phrase: "WIN", serverTime: iso(1000), avatar: "default", title: null };
  free.setAudience({ members: [{ key: "one", order: 1, avatar: "default", title: null }], sequence: 1, selfKey: "one" });
  assert.equal(free.receive(event, initial), "cheer");
  for (const sequence of [1, 2, 3]) {
    assert.ok(gold.receive({ ...event, sequence, golden: true, publicId: String(sequence).repeat(64) }, 0));
  }
  assert.equal(frame().started.length, 1);
  t.mock.timers.tick(10_000);
  assert.equal(frame().visible[0].remainingMs, 4000);
  assert.equal(free.motion("one", Date.now())?.burst, 0);
  sync(2, 2, 1000);
  t.mock.timers.tick(1250);
  assert.equal(free.getSnapshot().length, 0);
  assert.equal(frame().visible[0].remainingMs, 1500);
  sync(3, 0, 10_000);
  const jumped = frame();
  assert.deepEqual(jumped.started, []);
  assert.equal(jumped.visible[0].remainingMs, 3000);
  assert.equal(jumped.visible[0].item.publicId, "3".repeat(64));
  gold.clear();
  assert.ok(gold.receive({ ...event, sequence: 4, golden: true, publicId: "4".repeat(64), serverTime: iso(10_000) }, 0));
  sync(4, 0, 15_000);
  assert.deepEqual(frame().visible, []);
  assert.deepEqual(frame().started, []);
});
