import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createCheerReceiver, type CheerState } from "../src/features/race-lifecycle/cheers";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import type { CheerEvent } from "../src/shared/cheers";

const raceId = "00000000-0000-4000-8000-000000000001";
const input = { raceId, racerId: "ball", phrase: "WIN" };
const survivor = { ...input, racerId: "duck" };
const start = 10_000;

function fixture(broadcast?: (event: CheerEvent) => void) {
  const sent: CheerEvent[] = [];
  let clock = 0;
  let elapsed = 0;
  let delay = 0;
  let failed = false;
  const race: CheerState = {
    raceId, status: "RACING", entered: true,
    serverTime: new Date(start), sampledAt: 0, expiresAt: new Date(start + 100_000),
    raceStartsAt: new Date(start), raceEndsAt: new Date(start + 70_000), endTick: 5400,
    eliminations: [{ racerId: "ball", tick: 3780, lastValidProgressMeters: 1 }],
  };
  const receive = createCheerReceiver(async (_, racerId) => {
    if (failed) throw new Error("private");
    const sampledAt = clock;
    clock += delay;
    return { ...race, entered: ["ball", "duck"].includes(racerId), sampledAt, serverTime: new Date(start + elapsed) };
  }, event => {
    sent.push(event);
    broadcast?.(event);
  }, () => clock);
  return {
    sent, race,
    send: (userId: string, body: unknown = input, token = "private") => receive({ userId, token }, body),
    time(ms: number, latency = 0) { clock = elapsed = ms; delay = latency; },
    fail(value: boolean) { failed = value; },
  };
}

test("두 기기에서 동시 접수는 한 번만 성공하고 대상·문구를 바꿔도 3000ms까지 기다린다", async () => {
  const f = fixture();
  const results = await Promise.all([f.send("one"), f.send("one", survivor, "other-device")]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429]);
  assert.equal(f.sent.length, 1);
  f.time(2999);
  assert.deepEqual(await f.send("one", { ...survivor, phrase: "PUSH" }), {
    status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: 1, retryAtMs: start + 3000 },
  });
  f.time(3000);
  assert.deepEqual(await f.send("one"), { status: 200, body: { accepted: true, retryAtMs: start + 6000 } });
  assert.equal(f.sent.length, 2);
});

test("입력·대상·조회 오류 직후 같은 계정으로 즉시 재시도하며 성공 건만 전파한다", async () => {
  const f = fixture();
  const cases = [
    [400, { ...input, phrase: "constructor" }], [400, { ...input, phrase: "자유 입력" }],
    [400, { ...input, userId: "other" }], [400, { ...input, racerId: "" }],
    [400, { ...input, raceId: "race" }], [409, { ...input, racerId: "fake" }],
    [409, { ...input, raceId: raceId.slice(0, -1) + "2" }], [503, input],
  ] as const;
  for (const [index, [status, body]] of cases.entries()) {
    f.fail(status === 503);
    assert.equal((await f.send(String(index), body)).status, status);
    assert.equal(f.sent.length, index);
    f.fail(false);
    assert.equal((await f.send(String(index))).status, 200);
    assert.equal(f.sent.length, index + 1);
    assert.equal(f.sent[index].combo, index + 1);
  }
});

test("출발·3배속 탈락·종료와 조회 중 만료를 접수 시각에 판정한다", async () => {
  const f = fixture();
  f.time(-1);
  assert.equal((await f.send("a")).status, 409);
  f.time(0);
  assert.equal((await f.send("a")).status, 200);
  f.time(60_999);
  assert.equal((await f.send("b")).status, 200);
  f.time(61_000);
  assert.equal((await f.send("c")).status, 409);
  f.time(60_999, 1);
  assert.equal((await f.send("d")).status, 409);
  f.time(69_999);
  assert.equal((await f.send("e", survivor)).status, 200);
  f.time(70_000);
  assert.equal((await f.send("f", survivor)).status, 409);
  f.time(69_999, 1);
  assert.equal((await f.send("g", survivor)).status, 409);
  f.race.expiresAt = new Date(start + 70_000);
  assert.equal((await f.send("h", survivor)).status, 401);
  assert.deepEqual(f.sent.map(e => e.serverTime), [0, 60_999, 69_999].map(ms => new Date(start + ms).toISOString()));
});

test("경기·대상·문구별 콤보는 마지막 성공 2499ms 뒤 누적되고 2500ms에 초기화된다", async () => {
  const f = fixture();
  await f.send("a");
  await f.send("b", survivor);
  await f.send("c", { ...input, phrase: "ALL_IN" });
  f.time(2499);
  await f.send("d");
  f.time(4998);
  await f.send("e");
  f.time(7498);
  await f.send("f");
  f.race.raceId = raceId.slice(0, -1) + "2";
  await f.send("g", { ...input, raceId: f.race.raceId });
  assert.deepEqual(f.sent.map(e => e.combo), [1, 1, 1, 2, 3, 1, 1]);
});

test("두 구독은 같은 공개 콤보만 받고 막힌 구독과 재접속은 다른 구독에 영향을 주지 않는다", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const feed = createRaceFeed(async () => ({ serverTime: new Date(0), race: null }), () => 0);
  const f = fixture(feed.broadcastCheer);
  async function subscribe() {
    const response = await feed.events(new Request("http://localhost/api/races/events"));
    const reader = response.body!.getReader();
    t.after(() => reader.cancel());
    return reader;
  }
  const stalled = await subscribe();
  const a = await subscribe();
  const b = await subscribe();
  await Promise.all([a.read(), b.read()]);
  const decode = (chunk?: Uint8Array) => new TextDecoder().decode(chunk);
  const group = async (reader: typeof a, count: number) => {
    let text = "";
    while (text.split("\n\n").length <= count) {
      const chunk = await reader.read();
      assert.ok(!chunk.done);
      text += decode(chunk.value);
    }
    return text;
  };
  for (let i = 0; i < 7; i++) {
    await Promise.all(Array.from({ length: 5 }, (_, j) => f.send("secret-" + (5 * i + j))));
    const expected = Array.from({ length: 5 }, (_, j) => {
      const sequence = i * 5 + j + 1;
      const value = { ...input, combo: sequence, sequence, serverTime: new Date(start).toISOString() };
      return `event: cheer\ndata: ${JSON.stringify(value)}\n\n`;
    }).join("");
    assert.equal(await group(a, 5), expected);
    assert.equal(await group(b, 5), expected);
  }
  await stalled.read();
  assert.equal((await stalled.read()).done, true);
  await a.cancel();
  const fresh = await subscribe();
  assert.doesNotMatch(decode((await fresh.read()).value), /cheer/);
  await f.send("new", { ...input, phrase: "HOLD_ON" });
  const received = await group(fresh, 1);
  assert.match(received, /"sequence":36/);
  assert.equal(received, await group(b, 1));
});
