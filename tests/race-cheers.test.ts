import assert from "node:assert/strict";
import { test } from "node:test";
import { createCheerReceiver, type CheerLogin, type CheerState, type CheerStore } from "../src/features/race-lifecycle/cheers";
import { CHEER_PHRASES, GOLDEN_PHRASES, goldenCheerId, reactionKind, type CheerEvent } from "../src/shared/cheers";

const raceId = "00000000-0000-4000-8000-000000000001";
const input = { raceId, racerId: "ball", phrase: "WIN", proof: "private-proof" };
const survivor = { ...input, racerId: "duck" };
const start = 10_000;

function fixture(transactional = false) {
  const sent: CheerEvent[] = [];
  let clock = 0;
  let elapsed = 0;
  let delay = 0;
  let failed = false;
  let active = true;
  let gate: Promise<void> | undefined;
  const race: CheerState = {
    raceId, status: "RACING", entered: true, nickname: "코드오랑우탄",
    serverTime: new Date(start), sampledAt: 0, expiresAt: new Date(start + 100_000),
    raceStartsAt: new Date(start), raceEndsAt: new Date(start + 70_000), endTick: 5400, overtimePlaybackRate: 3,
    eliminations: [{ racerId: "ball", tick: 3780, lastValidProgressMeters: 1 }],
  };
  const read = async (_: CheerLogin, racerId: string) => {
    if (failed) throw new Error("private");
    const sampledAt = clock;
    await gate;
    clock += delay;
    return { ...race, entered: ["ball", "duck"].includes(racerId), sampledAt, serverTime: new Date(start + elapsed) };
  };
  let until = 0;
  const store: CheerStore = {
    async transact(login, request, decide) {
      const result = decide(await read(login, request.racerId), undefined, until);
      if (result.fresh && "accepted" in result.body) until = result.body.retryAtMs;
      return result;
    },
  };
  const receive = createCheerReceiver(transactional ? store : read, ({ userId }, proof) => {
    if (proof === "other-proof") return "seat-" + userId;
    if (active && proof === input.proof) return "seat-" + userId;
  }, event => sent.push(event), () => clock);
  return {
    sent, race,
    pause() {
      const deferred = Promise.withResolvers<void>();
      gate = deferred.promise;
      return deferred.resolve;
    },
    disconnect() { active = false; },
    send: (userId: string, body: unknown = input, token = "private") => receive({ userId, token, scope: "original" }, body),
    time(ms: number, latency = 0) { clock = elapsed = ms; delay = latency; },
    fail(value: boolean) { failed = value; },
  };
}

test("응원과 야유는 정해진 여덟 문구만 중계하고 탈락·마감 이후 야유는 거절한다", async () => {
  const expected = {
    WIN: "이겨라!!", HOLD_ON: "떨어지지 마!!", PUSH: "다 밀어버려!", ALL_IN: "내 전재산 걸었다",
    BOO: "우우우~", SLIP: "미끄러져라!", TIRED: "힘 빠졌냐!", GO_HOME: "집에 가라!",
  };
  assert.deepEqual(CHEER_PHRASES, expected);
  const f = fixture();
  for (const phrase of Object.keys(expected)) {
    assert.equal((await f.send(phrase, { ...input, phrase })).status, 200);
  }
  assert.deepEqual(f.sent.map(e => e.phrase), Object.keys(expected));
  assert.deepEqual(f.sent.map(e => reactionKind(e.phrase)),
    ["cheer", "cheer", "cheer", "cheer", "boo", "boo", "boo", "boo"]);
  assert.equal((await f.send("x", { ...input, phrase: "JEER" })).status, 400);
  f.time(61_000);
  assert.equal((await f.send("x", { ...input, phrase: "SLIP" })).status, 409);
  f.time(70_000);
  assert.equal((await f.send("x", { ...survivor, phrase: "BOO" })).status, 409);
  assert.equal(f.sent.length, 8);
});

for (const [first, next] of [["WIN", "BOO"], ["TIRED", "PUSH"]]) {
  test(`같은 계정의 두 창에서 ${first} → ${next}는 2999ms 거절, 3000ms 허용`, async () => {
    const f = fixture();
    const second = { ...survivor, phrase: next, proof: "other-proof" };
    assert.equal((await f.send("one", { ...input, phrase: first })).status, 200);
    f.time(2999);
    assert.deepEqual(await f.send("one", second, "other-device"), {
      status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: 1, retryAtMs: start + 3000 },
    });
    assert.equal(f.sent.length, 1);
    f.time(3000);
    assert.equal((await f.send("one", second, "other-device")).status, 200);
    assert.deepEqual(f.sent.map(e => [e.senderKey, e.phrase]), [["seat-one", first], ["seat-one", next]]);
  });
}

test("두 기기에서 동시 접수는 한 번만 성공하고 대상·문구를 바꿔도 3000ms까지 기다린다", async () => {
  const f = fixture();
  const results = await Promise.all([f.send("one"), f.send("one", { ...survivor, proof: "other-proof" }, "other-device")]);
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
    [400, { ...input, proof: undefined }], [400, { ...input, senderKey: "other-seat" }],
    [403, { ...input, proof: "seat-other" }], [400, { ...input, phrase: "constructor" }], [400, { ...input, phrase: "자유 입력" }],
    [400, { ...input, nickname: "사칭" }], [400, { ...input, userId: "other" }], [400, { ...input, racerId: "" }],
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
    assert.equal(f.sent[index].senderKey, "seat-" + index);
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

test("공개 이름을 확인하지 못하면 전송과 제한 없이 실패하고 발행 당시의 이름만 남긴다", async () => {
  const f = fixture();
  for (const invalid of [null, "", "private@example.invalid", "관객#1234", "용감한수달#27", "관리자수달#027"]) {
    f.race.nickname = invalid;
    assert.deepEqual(await f.send("a"), { status: 503, body: { code: "CHEER_UNAVAILABLE" } });
  }
  assert.equal(f.sent.length, 0);
  f.race.nickname = "관객#00000001";
  assert.equal((await f.send("a")).status, 200);
  f.race.nickname = "빨간사과";
  assert.equal((await f.send("b", { ...input, phrase: "BOO" })).status, 200);
  f.time(3000);
  f.race.nickname = "코드오랑우탄";
  assert.equal((await f.send("a")).status, 200);
  f.race.nickname = "졸린민들레#508";
  assert.equal((await f.send("b", { ...input, phrase: "BOO" })).status, 200);
  assert.deepEqual(f.sent.map(e => [e.sequence, e.senderKey, e.nickname, e.phrase]), [
    [1, "seat-a", "관객#00000001", "WIN"], [2, "seat-b", "빨간사과", "BOO"], [3, "seat-a", "코드오랑우탄", "WIN"],
    [4, "seat-b", "졸린민들레#508", "BOO"],
  ]);
});

test("같은 문구를 보낸 10개 계정마다 공개 키와 닉네임, 독립 순번을 전송한다", async () => {
  const f = fixture();
  const users = Array.from({ length: 10 }, (_, i) => String(i + 1));
  const results = await Promise.all(users.map(user => f.send(user)));
  assert.ok(results.every(r => r.status === 200));
  assert.deepEqual(f.sent, users.map((user, i) => ({
    raceId, racerId: "ball", phrase: "WIN", senderKey: "seat-" + user, nickname: "코드오랑우탄",
    serverTime: new Date(start).toISOString(), sequence: i + 1,
  })));
});

for (const invalid of ["disconnect", "revoke"]) {
  test("권한 확인 중 " + invalid + " 직후 같은 계정의 다른 창은 즉시 응원 가능", async () => {
    const f = fixture();
    const resume = f.pause();
    const pending = f.send("one");
    const expires = f.race.expiresAt;
    if (invalid === "disconnect") f.disconnect();
    else f.race.expiresAt = null;
    resume();
    assert.equal((await pending).status, invalid === "disconnect" ? 403 : 401);
    assert.equal(f.sent.length, 0);
    f.race.expiresAt = expires;
    assert.equal((await f.send("one", { ...input, proof: "other-proof" })).status, 200);
    assert.deepEqual(f.sent.map(e => e.senderKey), ["seat-one"]);
  });
}

test("요청 키는 동시 재전송과 쿨타임 이후에도 수락·저장·방송을 반복하지 않는다", async () => {
  const requestId = "00000000-0000-4000-8000-000000000002";
  const body = { ...input, requestId };
  const saved: string[] = [];
  const sent: CheerEvent[] = [];
  let time = start;
  let fail = true;
  const receive = createCheerReceiver({
    async transact(_, request, decide) {
      const result = decide({
        raceId, status: "RACING", entered: true, nickname: "코드오랑우탄",
        serverTime: new Date(time), sampledAt: 0, expiresAt: new Date(start + 100_000),
        raceStartsAt: new Date(start), raceEndsAt: new Date(start + 70_000), endTick: 5400, overtimePlaybackRate: 3, eliminations: [],
      }, saved.includes(request.requestId) ? { raceId, racerId: "ball", kind: "cheer", acceptedAt: new Date(start) } : undefined);
      if (result.fresh) {
        if (fail) throw new Error("rollback");
        saved.push(request.requestId);
      }
      return result;
    },
  }, () => "seat", event => sent.push(event), () => 0);
  const send = (value: unknown) => receive({ userId: "u", token: "token" }, value);
  assert.equal((await send({ ...body, requestId: "bad" })).status, 400);
  assert.equal((await send(body)).status, 503);
  assert.equal(saved.length + sent.length, 0);
  fail = false;
  const [a, b] = await Promise.all([send(body), send(body)]);
  assert.equal(a.status, 200);
  assert.deepEqual(b, a);
  time += 3000;
  assert.deepEqual(await send(body), a);
  assert.equal((await send({ ...body, phrase: "BOO" })).status, 409);
  assert.equal((await send({ ...body, racerId: "duck" })).status, 409);
  assert.deepEqual(saved, [requestId]);
  assert.equal(sent.length, 1);
  assert.equal("requestId" in sent[0], false);
});

const golden = {
  ...survivor, scope: "original", golden: true, expectedPrice: 10,
  requestId: "A0000000-0000-4000-8000-000000000002",
};

test("무료 → 황금 → 무료 제한은 성공 시각 기준으로만 갱신한다", async () => {
  const f = fixture(true);
  const boo = { ...input, phrase: "BOO", proof: "other-proof" };
  assert.equal((await f.send("a", boo)).status, 200);
  f.time(2999);
  assert.deepEqual(await f.send("a", golden), {
    status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: 1, retryAtMs: start + 3000 },
  });
  f.time(3000);
  assert.equal((await f.send("a", golden)).status, 200);
  f.time(5999);
  assert.equal((await f.send("a", boo)).status, 429);
  f.time(6000);
  assert.equal((await f.send("a", boo)).status, 200);
  assert.deepEqual(f.sent.map(e => [e.phrase, e.golden]), [["BOO", undefined], ["WIN", true], ["BOO", undefined]]);
});

test("황금은 원래 계정과 10P·긍정 문구·요청 UUID를 고정하고 탈락과 종료 직전까지 허용한다", async () => {
  const f = fixture(true);
  for (const change of [
    { requestId: undefined }, { requestId: "bad" }, { expectedPrice: undefined }, { expectedPrice: "10" },
    { phrase: "BOO" }, { phrase: "SLIP" }, { phrase: "TIRED" }, { phrase: "GO_HOME" },
    { phrase: "custom" }, { scope: undefined }, { golden: false }, { avatar: "fake" },
  ]) assert.equal((await f.send("a", { ...golden, ...change })).status, 400);
  assert.deepEqual(await f.send("a", { ...golden, expectedPrice: 9 }), { status: 409, body: { code: "PRICE_CHANGED" } });
  assert.equal((await f.send("a", { ...golden, scope: "other" })).status, 403);
  assert.equal((await f.send("a", { ...golden, proof: "other" })).status, 403);
  f.time(61_000);
  assert.deepEqual(await f.send("a", { ...golden, racerId: "ball" }), { status: 409, body: { code: "RACER_UNAVAILABLE" } });
  f.time(69_999);
  assert.equal((await f.send("a", golden)).status, 200);
  f.time(70_000);
  assert.deepEqual(await f.send("a", { ...golden, requestId: raceId }), {
    status: 409, body: { code: "CHEERING_CLOSED" },
  });
  assert.deepEqual(f.sent, [{
    raceId, racerId: "duck", phrase: "WIN", senderKey: "seat-a", nickname: "코드오랑우탄", sequence: 1,
    serverTime: new Date(start + 69_999).toISOString(), golden: true, publicId: await goldenCheerId(golden.requestId),
    avatar: "default", title: null,
  }]);
});

test("황금 확성기 전용 네 문구는 기존 긍정 코드와 황금 표시로만 중계한다", async () => {
  assert.deepEqual(GOLDEN_PHRASES, {
    WIN: { icon: "🔮", text: "미래에서 왔다. 이번 판 우승이다!" },
    HOLD_ON: { icon: "✨", text: "기적의 버티기 가즈아아!!" },
    ALL_IN: { icon: "🙏", text: "제발 한 번만 살려줘!!" },
    PUSH: { icon: "💥", text: "다 날려버려! 싹 다!!" },
  });
  for (const phrase of Object.keys(GOLDEN_PHRASES)) {
    const f = fixture(true);
    assert.equal((await f.send("a", { ...golden, phrase })).status, 200);
    assert.deepEqual(f.sent.map(e => [e.golden, e.racerId, e.phrase]), [[true, "duck", phrase]]);
  }
});

test("신규 연장에서는 3,780틱의 61.5초부터 차단하고 최장 120초 직전까지 생존자를 응원한다", async () => {
  const f = fixture();
  f.race.overtimePlaybackRate = 2;
  f.race.endTick = 10800;
  f.race.raceEndsAt = new Date(start + 120_000);
  f.race.expiresAt = new Date(start + 130_000);
  for (const ms of [61_000, 61_499, 61_500, 119_999, 120_000]) {
    f.time(ms);
    const response = await f.send(String(ms), ms > 70_000 ? survivor : input);
    assert.equal(response.status, ms === 61_500 || ms === 120_000 ? 409 : 200);
  }
});
