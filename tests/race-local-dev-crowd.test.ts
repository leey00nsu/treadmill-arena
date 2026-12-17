import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { planMovement, type CrowdCommand } from "../src/features/local-dev-tools/crowd";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import { readCommand } from "../src/shared/local-dev/access";
import { MAX_SPECTATORS } from "../src/shared/local-dev/crowd";

const pool = ["a", "b", "c"].map(userId => ({ userId, online: false }));
const enter: CrowdCommand = { action: "crowd", op: "enter", intervalMs: 0, count: 5, requestId: randomUUID() };
const control = (op: "pause" | "resume" | "stop" | "clear" | "fill"): CrowdCommand =>
  ({ action: "crowd", requestId: randomUUID(), op });

test("관중 명령은 계정 수와 간격을 제한하고 임의 계정 지정을 거절한다", async () => {
  const read = (input: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  }));
  const resize = { action: "crowd", requestId: randomUUID(), op: "resize", count: MAX_SPECTATORS };
  for (const valid of [enter, resize, { ...resize, count: 0 }, control("fill"), control("clear"),
    { ...enter, op: "leave", intervalMs: 250 }]) assert.deepEqual(await read(valid), valid);
  for (const invalid of [{ ...resize, count: MAX_SPECTATORS + 1 }, { ...resize, count: -1 },
    { ...enter, count: 0 }, { ...enter, count: 1.5 }, { ...enter, intervalMs: 1 },
    { ...enter, intervalMs: 10001 }, { ...control("clear"), userId: "operator" }]) {
    assert.equal(await read(invalid), undefined);
  }
});

test("3명에게 5명 입장을 요청하면 2명이 부족하며 좌석 채우기는 빈자리까지만 입장시킨다", () => {
  const result = planMovement(pool, 1, 0, undefined, enter);
  assert.equal(result.shortage, 2);
  assert.deepEqual(result.step?.targets, ["a", "b", "c"]);
  assert.equal(result.movement, undefined);
  const partiallyFull = [{ userId: "a", online: true }, ...pool.slice(1)];
  assert.deepEqual(planMovement(partiallyFull, 1, 0, undefined, control("fill")).step?.targets, ["b"]);
  assert.deepEqual(planMovement(partiallyFull, 0, 0, undefined, control("fill")).step?.targets, []);
  assert.deepEqual(planMovement(partiallyFull, 0, 0, undefined, control("clear")).step?.targets, ["a"]);
});

test("순차 대기 키와 남은 간격은 일시정지 동안 유지하며 재개 후 유효한 대상만 한 번 처리한다", () => {
  const first = planMovement(pool, 46, 0, undefined, { ...enter, intervalMs: 500 });
  assert.deepEqual(first.step?.targets, ["a"]);
  const paused = planMovement(pool, 46, 200, first.movement, control("pause")).movement;
  assert.equal(paused?.requestId, enter.requestId);
  assert.deepEqual(paused?.targets, ["b", "c"]);
  assert.equal(planMovement(pool, 46, 900, paused).step, undefined);
  assert.throws(() => planMovement(pool, 46, 900, paused, enter));
  const resumed = planMovement(pool, 46, 1200, paused, control("resume")).movement;
  assert.equal(planMovement(pool, 46, 1499, resumed).step, undefined);
  const second = planMovement(pool, 46, 1500, resumed);
  assert.deepEqual(second.step?.targets, ["b"]);
  assert.equal(planMovement(pool, 46, 1500, second.movement).step, undefined);
  const last = planMovement([...pool.slice(0, 2), { userId: "d", online: false }], 46, 2000, second.movement);
  assert.deepEqual(last.step?.targets, []);
  assert.equal(last.movement, undefined);
  for (const op of ["clear", "stop"] as const) {
    assert.equal(planMovement(pool, 46, 1000, paused, control(op)).movement, undefined);
  }
});

test("내부 관전은 실제 SSE 수를 늘리지 않고 같은 계정의 좌석을 공유하며 퇴장 즉시 증명이 만료된다", async () => {
  let now = 0;
  const feed = createRaceFeed(async () => ({ serverTime: new Date(), race: null }), () => now,
    async tokens => tokens.map(token => ({ token, userId: "a", avatar: "avatar-cap", title: null, remainingMs: 5000 })));
  const login = { userId: "a", token: "one" };
  const one = feed.subscribeSpectator(login, 1000);
  const two = feed.subscribeSpectator({ ...login, token: "two" }, 1000);
  const forged = feed.subscribeSpectator({ userId: "b", token: "three" }, 1000);
  await feed.refreshAudience();
  assert.ok(one.member.key);
  assert.equal(two.member.key, one.member.key);
  assert.equal(forged.member.key, undefined);
  assert.equal((await feed.overview(46)).viewerCount, 0);
  assert.equal((await feed.overview(46)).seatCount, 1);
  assert.equal(feed.audienceKey(login, one.member.proof), one.member.key);
  assert.ok(await feed.viewProof(login, one.member.proof));
  one.close();
  one.close();
  assert.equal(await feed.viewProof(login, one.member.proof), undefined);
  assert.equal(feed.audienceCount, 1);
  now = 5000;
  await feed.refreshAudience();
  assert.equal(feed.audienceCount, 0);
  two.close();
  forged.close();
  assert.equal((await feed.overview(46)).viewerCount, 0);
});
