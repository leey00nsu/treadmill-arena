import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { raceSnapshot, type CurrentRace, type RaceRead } from "../src/features/race-lifecycle/snapshot";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import { simulationTickAtViewingTime } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const secret = "private-marker";
const trackConfig = { ...getTrackSettings("STANDARD"), seed: secret };
const snapshot = {
  name: "공", archetype: "ROUND", glbUrl: "/ball.glb", thumbnailUrl: "/ball.png", mass: 1,
  friction: 0.3, restitution: 0.1, rollingScore: 80, stabilityScore: 20, tags: ["공"], colliderData: secret,
} as const;
const entries = Array.from({ length: 8 }, (_, laneIndex) => ({
  racerId: `p${laneIndex}`, laneIndex, snapshot: { ...snapshot, tags: [...snapshot.tags] }, seedPool: secret, userBetPool: 0,
  finalRank: 8 - laneIndex, eliminatedAtTick: laneIndex === 7 ? null : 5400,
  eliminatedAtMs: laneIndex === 7 ? null : 70_000,
}));
const betting: CurrentRace = {
  id: "r1", participantCount: 0, totalBetPool: 0, roundNumber: 1, status: "BETTING", bettingEndsAt: new Date(0), entries, trackConfig,
  publishedAt: null, raceStartsAt: null, raceEndsAt: null, replayUrl: null, fallsUrl: null,
  endTick: null, eliminations: null, finishedAt: null, winnerRacerId: null, cancelledAt: null, cancelReason: null,
};
const elimination = { racerId: "p0", tick: 5400, lastValidProgressMeters: 1, rank: secret };
const published: CurrentRace = {
  ...betting, status: "LOCKED", publishedAt: new Date(1000), raceStartsAt: new Date(3000), raceEndsAt: new Date(73_000),
  replayUrl: "/replay.gz", fallsUrl: "/falls.json", endTick: 5400, eliminations: [elimination],
};
const finished: CurrentRace = { ...published, status: "FINISHED", finishedAt: new Date(73_000), winnerRacerId: "p7" };
const cancelled: CurrentRace = {
  ...betting, status: "CANCELLED", cancelledAt: new Date(14_000), cancelReason: "PREPARATION_TIMEOUT",
};
const next: CurrentRace = { ...betting, id: "r2", roundNumber: 2, bettingEndsAt: new Date(148_000) };

function at(ms: number, race: CurrentRace | null = betting): RaceRead {
  return { serverTime: new Date(ms), race };
}

test("공개 경계마다 허용된 키만 제공하고 종료와 확정을 모두 기다린다", () => {
  const waiting = ["serverTime", "roundNumber", "raceId", "status", "sequence", "bettingOpen"];
  const details = [...waiting, "bettingEndsAt", "track", "entries"];
  const base = [...details, "totalBetPool"];
  const playback = [...base, "raceStartsAt", "raceEndsAt", "replayUrl", "fallsUrl", "timing", "eliminations"];
  const result = [...playback, "winnerRacerId", "winnerPropId", "rankings"];
  function check(input: RaceRead, status: string, keys: string[]) {
    const state = raceSnapshot(input);
    assert.equal(state.serverTime, input.serverTime.toISOString());
    assert.equal(state.status, status);
    assert.equal(state.bettingOpen, status === "BETTING");
    assert.deepEqual(Object.keys(state).sort(), [...keys].sort());
    assert.doesNotMatch(JSON.stringify(state), /private-marker|finalRank|seed|colliderData/);
    if ("entries" in state) {
      for (const [i, entry] of state.entries.entries()) {
        assert.equal(entry.racerId, "p" + i);
        assert.equal(entry.propId, entry.racerId);
        assert.deepEqual(Object.keys(entry).sort(), [
          "racerId", "propId", "laneIndex", "name", "archetype", "glbUrl", "thumbnailUrl", "mass",
          "friction", "restitution", "rollingScore", "stabilityScore", "tags", ...(status === "CANCELLED" ? [] : ["userBetPool"]),
        ].sort());
      }
    }
    return state;
  }

  check(at(-1, null), "WAITING", waiting);
  check(at(-1), "BETTING", base);
  check(at(0), "LOCKED", base);
  check(at(999, published), "LOCKED", base);
  const ready = check(at(1000, published), "LOCKED", playback);
  assert.ok("eliminations" in ready);
  assert.deepEqual(ready.eliminations, [{ racerId: "p0", propId: "p0", tick: 5400, lastValidProgressMeters: 1 }]);
  check(at(2999, published), "LOCKED", playback);
  check(at(3000, published), "RACING", playback);
  check(at(72_999, finished), "RACING", playback);
  check(at(73_000, published), "RACING", playback);
  const outcome = check(at(73_000, finished), "RESULT", result);
  assert.ok("rankings" in outcome);
  assert.equal(outcome.winnerRacerId, "p7");
  assert.equal(outcome.winnerPropId, outcome.winnerRacerId);
  assert.deepEqual(outcome.rankings, entries.toReversed().map(({ racerId, finalRank, eliminatedAtTick, eliminatedAtMs }) => ({
    racerId, propId: racerId, rank: finalRank, eliminatedAtTick, eliminatedAtMs,
  })));
  check(at(87_999, finished), "RESULT", result);
  check(at(88_000, finished), "WAITING", waiting);
  check(at(14_000, cancelled), "CANCELLED", [...details, "cancelledAt", "cancelReason", "refund"]);
  check(at(29_000, cancelled), "WAITING", waiting);
});

function request(signal?: AbortSignal) {
  return new Request("http://localhost/api/races/events", { signal, headers: { "Last-Event-ID": "1.1" } });
}

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let count = 0;
  let clock = 0;
  let data: RaceRead | Error = at(-100);
  const feed = createRaceFeed(async () => {
    count++;
    if (data instanceof Error) throw data;
    return data;
  }, () => clock);
  return {
    ...feed,
    reads: () => count,
    set(value: RaceRead | Error) { data = value; },
    async poll(value: RaceRead | Error, elapsed = 200) {
      data = value;
      clock += elapsed;
      t.mock.timers.tick(200);
      await setImmediate();
    },
  };
}

test("HEAD는 현재 상태를 한 번만 확인하고 SSE 구독을 남기지 않는다", async (t) => {
  const feed = fixture(t);
  const head = () => feed.events(new Request(request(), { method: "HEAD" }));
  const response = await head();
  assert.equal(response.status, 200);
  assert.equal(response.body, null);
  assert.match(response.headers.get("Content-Type")!, /^text\/event-stream/);
  await feed.poll(at(0));
  assert.equal(feed.reads(), 1);
  feed.set(new Error(secret));
  assert.equal((await head()).status, 503);
  await feed.poll(at(1000, published));
  assert.equal(feed.reads(), 2);
});

type Reader = ReadableStreamDefaultReader<Uint8Array>;

async function bytes(reader: Reader) {
  const item = await reader.read();
  assert.equal(item.done, false);
  return new TextDecoder().decode(item.value);
}

async function event(reader: Reader, id: string) {
  const raw = await bytes(reader);
  const prefix = `id: ${id}\nevent: race\ndata: `;
  assert.ok(raw.startsWith(prefix), raw);
  assert.ok(raw.endsWith("\n\n"));
  assert.doesNotMatch(raw, /private-marker/);
  return JSON.parse(raw.slice(prefix.length).split("\n")[0]);
}

function metrics(viewerCount: number, participantCount: number, raceId: string | null = "r1") {
  return `event: metrics\ndata: ${JSON.stringify({ raceId, viewerCount, participantCount })}\n\n`;
}

test("활성 연결만 세고 폴링마다 바뀐 지표만 전송한다", async t => {
  const feed = fixture(t);
  const calls: string[] = [];
  const a = (await feed.events(request(), async event => { calls.push(event.raceId); })).body!.getReader();
  assert.ok((await bytes(a)).endsWith(metrics(1, 0)));
  const abort = new AbortController();
  const b = (await feed.events(request(abort.signal))).body!.getReader();
  assert.ok((await bytes(b)).endsWith(metrics(2, 0)));
  await feed.poll(at(-90));
  assert.equal(await bytes(a), metrics(2, 0));
  await feed.current();
  await feed.events(new Request(request(), { method: "HEAD" }));
  await feed.poll(at(-80));
  await b.cancel();
  abort.abort();
  await feed.poll(at(-70));
  assert.equal(await bytes(a), metrics(1, 0));

  const c = (await feed.events(request())).body!.getReader();
  assert.ok((await bytes(c)).endsWith(metrics(2, 0)));
  await feed.poll(at(-60));
  assert.equal(await bytes(a), metrics(2, 0));
  const bet = { ...betting, totalBetPool: 1, participantCount: 1,
    entries: entries.map((entry, i) => ({ ...entry, userBetPool: i === 0 ? 1 : 0 })) };
  await feed.poll(at(-50, bet));
  for (const reader of [a, c]) {
    const chunk = await bytes(reader);
    assert.match(chunk, /^event: pool\n/);
    assert.ok(chunk.endsWith(metrics(2, 1)));
  }
  await feed.poll(at(-40, bet));
  assert.deepEqual(calls, ["r1"]);
  await feed.poll(at(90_000, next));
  for (const reader of [a, c]) {
    const chunk = await bytes(reader);
    assert.match(chunk, /^id: 2.1\nevent: race\n/);
    assert.ok(chunk.endsWith(metrics(2, 0, "r2")));
  }
  assert.deepEqual(calls, ["r1", "r2"]);
  await a.cancel();
  await c.cancel();
});

test("막힌 구독과 조회 오류를 정리한 뒤 이전 관전·참여 수를 남기지 않는다", async t => {
  const feed = fixture(t);
  const stalled = (await feed.events(request())).body!.getReader();
  const reader = (await feed.events(request())).body!.getReader();
  await bytes(reader);
  await feed.poll(at(-80));
  await feed.poll(at(-70));
  assert.equal(await bytes(reader), metrics(1, 0));
  await bytes(stalled);
  assert.equal((await stalled.read()).done, true);
  await feed.poll(new Error(secret));
  assert.match(await bytes(reader), /^event: unavailable/);
  assert.equal((await reader.read()).done, true);
  feed.set(at(88_000, { ...finished, participantCount: 5 }));
  const waiting = (await feed.events(request())).body!.getReader();
  assert.ok((await bytes(waiting)).endsWith(metrics(1, 0, null)));
  await waiting.cancel();
});

test("HTTP와 두 구독이 같은 조회를 공유하고 역행과 중복 없이 게시와 출발을 전달한다", async (t) => {
  const feed = fixture(t);
  const abort = new AbortController();
  const [http, first, second] = await Promise.all([feed.current(), feed.events(request(abort.signal)), feed.events(request())]);
  assert.equal(feed.reads(), 1);
  assert.match(http.headers.get("Cache-Control")!, /no-store/);
  assert.match(first.headers.get("Content-Type")!, /text\/event-stream/);
  assert.equal(first.headers.get("X-Accel-Buffering"), "no");
  const a = first.body!.getReader();
  const b = second.body!.getReader();
  async function both(id: string) {
    const state = await event(a, id);
    assert.deepEqual(await event(b, id), state);
    return state;
  }
  assert.deepEqual(await both("1.1"), await http.json());
  await feed.poll(at(-1));
  assert.equal(await bytes(a), metrics(2, 0));
  await feed.poll(at(0));
  assert.equal((await both("1.2")).bettingOpen, false);
  assert.equal(feed.reads(), 3);
  await feed.poll(at(500, { ...betting, status: "LOCKED" }));
  await feed.poll(at(-1));
  await feed.poll(at(1000, published));
  assert.equal((await both("1.3")).replayUrl, "/replay.gz");
  await feed.poll(at(3000, published));
  assert.equal((await both("1.4")).status, "RACING");
  await feed.poll(at(3100, { ...published, status: "RACING" }));
  await feed.poll(at(73_000, finished));
  const result = await both("1.5");
  assert.deepEqual(result, await (await feed.current()).json());
  assert.equal(result.winnerRacerId, "p7");
  assert.equal(result.winnerPropId, "p7");
  abort.abort();
  assert.equal((await a.read()).done, true);
  await feed.poll(at(88_000, finished));
  assert.equal((await event(b, "1.6")).status, "WAITING");
  await feed.poll(at(88_001, next));
  assert.equal((await event(b, "2.1")).raceId, "r2");
  await feed.poll(at(73_000, finished));
  await feed.poll(at(103_001, next), 15_000);
  assert.equal(await bytes(b), ": keep-alive\n\n");
  await b.cancel();
  const count = feed.reads();
  await feed.poll(at(104_000, next));
  assert.equal(feed.reads(), count);
});

test("이전 ID로 재연결해도 첫 메시지로 연장 현재 위치와 새 경기를 받는다", async (t) => {
  const feed = fixture(t);
  feed.set(at(68_000, published));
  const a = (await feed.events(request())).body!.getReader();
  const state = await event(a, "1.4");
  const seconds = (Date.parse(state.serverTime) - Date.parse(state.raceStartsAt)) / 1000;
  assert.equal(simulationTickAtViewingTime(seconds, state.timing.endTick), 4500);
  await a.cancel();
  feed.set(at(100_000, next));
  const abort = new AbortController();
  const b = (await feed.events(request(abort.signal))).body!.getReader();
  assert.equal((await event(b, "2.1")).raceId, "r2");
  abort.abort();
  const count = feed.reads();
  await feed.poll(at(100_100, next));
  assert.equal(feed.reads(), count);
});

test("마감을 지나 도착한 조회는 재확인하고 계속 지연되면 접수 상태 대신 503을 보낸다", async () => {
  let clock = 0;
  let count = 0;
  const feed = createRaceFeed(async () => {
    clock += 100;
    return at(count++ ? 80 : -20);
  }, () => clock);
  assert.equal((await (await feed.current()).json()).status, "LOCKED");
  assert.equal(count, 2);
  const slow = createRaceFeed(async () => {
    clock += 300;
    return at(-500);
  }, () => clock);
  assert.equal((await slow.events(request())).status, 503);
});

test("조회 실패는 재시도 가능한 오류만 전달하고 중계와 조회를 종료한다", async (t) => {
  const feed = fixture(t);
  const failure = new Error(secret);
  feed.set(failure);
  const unavailable = { code: "RACE_UNAVAILABLE", retryable: true };
  for (const response of [await feed.current(), await feed.events(request())]) {
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Retry-After"), "1");
    assert.deepEqual(await response.json(), unavailable);
  }
  feed.set(at(0));
  const reader = (await feed.events(request())).body!.getReader();
  await event(reader, "1.2");
  await feed.poll(failure);
  assert.equal(await bytes(reader), `event: unavailable\ndata: ${JSON.stringify(unavailable)}\n\n`);
  assert.equal((await reader.read()).done, true);
  const count = feed.reads();
  await feed.poll(at(1000, published));
  assert.equal(feed.reads(), count);
});

test("소비가 막힌 구독에 변경을 누적하지 않는다", async (t) => {
  const feed = fixture(t);
  const reader = (await feed.events(request())).body!.getReader();
  await feed.poll(at(0));
  const count = feed.reads();
  await feed.poll(at(1000, published));
  assert.equal(feed.reads(), count);
  await event(reader, "1.1");
  assert.equal((await reader.read()).done, true);
});

test("마감 직전 조회 도중 마지막 구독을 취소하면 지연된 응답을 재조회하지 않는다", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let clock = 0;
  let reads = 0;
  const feed = createRaceFeed(async () => {
    if (++reads > 1) clock += 100;
    return at(-10);
  }, () => clock);
  const reader = (await feed.events(request())).body!.getReader();
  await event(reader, "1.1");
  t.mock.timers.tick(200);
  await reader.cancel();
  await setImmediate();
  assert.equal(reads, 2);
});

test("같은 접수 단계는 실제 금액 증가만 중계하고 구제는 입장과 새 경기에서만 확인한다", async t => {
  const feed = fixture(t);
  const calls: string[] = [];
  let active!: () => boolean;
  const reader = (await feed.events(request(), async ({ raceId, reason }, check) => {
    calls.push(raceId + " " + reason);
    active = check;
  })).body!.getReader();
  t.after(() => reader.cancel());
  const initial = await event(reader, "1.1");
  assert.equal(initial.totalBetPool, 0);
  assert.deepEqual(initial.entries.map((e: { userBetPool: number }) => e.userBetPool), Array(8).fill(0));
  assert.deepEqual(calls, ["r1 ENTER"]);
  const entered = active;
  const pools = (a: number, b: number) => ({
    totalBetPool: a + b,
    entries: entries.map((entry, i) => ({ ...entry, userBetPool: [a, b][i] ?? 0 })),
  });
  for (const [a, b] of [[5, 0], [5, 5], [10, 5]]) {
    const amounts = pools(a, b);
    await feed.poll(at(-90 + a + b, { ...betting, ...amounts }));
    const raw = await bytes(reader);
    assert.match(raw, /^event: pool\ndata: /);
    assert.deepEqual(JSON.parse(raw.split("data: ")[1]), {
      raceId: "r1", totalBetPool: a + b,
      entries: entries.map((_, i) => ({ racerId: "p" + i, userBetPool: [a, b][i] ?? 0 })),
    });
    assert.deepEqual(calls, ["r1 ENTER"]);
    assert.equal(entered(), true);
    const current = await (await feed.current()).json();
    assert.equal(current.totalBetPool, a + b);
    assert.deepEqual(current.entries.map((e: { userBetPool: number }) => e.userBetPool), [a, b, 0, 0, 0, 0, 0, 0]);
    const reconnect = (await feed.events(request())).body!.getReader();
    assert.deepEqual(await event(reconnect, "1.1"), current);
    await reconnect.cancel();
    await feed.poll(at(-50, { ...betting, ...amounts }));
    await feed.poll(at(-100));
  }
  // 마지막 접수 직후 폴링에서 마감까지 지났다면 전환 프레임 자체가 최종값을 담는다.
  await feed.poll(at(0, { ...betting, ...pools(10, 6) }));
  assert.equal((await event(reader, "1.2")).totalBetPool, 16);
  assert.equal(entered(), false);
  // A bet approved before the deadline can commit just after the LOCKED frame.
  await feed.poll(at(100, { ...betting, ...pools(11, 6) }));
  const update = JSON.parse((await bytes(reader)).split("data: ")[1]);
  assert.equal(update.status, "LOCKED");
  assert.equal(update.totalBetPool, 17);
  assert.equal(update.entries[0].userBetPool, 11);
  await feed.poll(at(14_000, { ...cancelled, ...pools(11, 6) }));
  const refund = await event(reader, "1.5");
  assert.equal(refund.refund, "FULL");
  assert.ok(!("totalBetPool" in refund) && !("userBetPool" in refund.entries[0]));
  await feed.poll(at(90_000, next));
  assert.equal((await event(reader, "2.1")).totalBetPool, 0);
  assert.deepEqual(calls, ["r1 ENTER", "r2 NEW_ROUND"]);
  assert.equal(entered(), false);
  assert.equal(active(), true);
});
