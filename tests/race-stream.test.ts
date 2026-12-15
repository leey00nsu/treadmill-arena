import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createAudienceStore } from "../src/features/arena-playback/audience";
import { createAudience, type AudienceProfile, type ReadAudience, type ReadAudienceName } from "../src/features/race-lifecycle/audience";
import { createCheerReceiver } from "../src/features/race-lifecycle/cheers";
import type { AudienceEvent, AudienceSelf } from "../src/shared/audience";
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

function fixture(t: TestContext, readAudience?: ReadAudience, readName?: ReadAudienceName) {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let count = 0;
  let clock = 0;
  let data: RaceRead | Error = at(-100);
  const feed = createRaceFeed(async () => {
    count++;
    if (data instanceof Error) throw data;
    return data;
  }, () => clock, readAudience, readName);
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
  assert.ok((await bytes(a)).endsWith(metrics(2, 0)));
  await feed.current();
  await feed.events(new Request(request(), { method: "HEAD" }));
  await feed.poll(at(-80));
  await b.cancel();
  abort.abort();
  await feed.poll(at(-70));
  assert.ok((await bytes(a)).endsWith(metrics(1, 0)));

  const c = (await feed.events(request())).body!.getReader();
  assert.ok((await bytes(c)).endsWith(metrics(2, 0)));
  await feed.poll(at(-60));
  assert.ok((await bytes(a)).endsWith(metrics(2, 0)));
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
  const left = await bytes(reader);
  assert.ok(left.endsWith(metrics(1, 0)));
  assert.deepEqual(updates(left).map(e => e.type), ["leave"]);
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
  assert.ok((await bytes(a)).endsWith(metrics(2, 0)));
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
    assert.deepEqual(updates(await bytes(reader)).map(e => e.type), ["join", "leave"]);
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

function frames<T>(chunk: string, event: string): T[] {
  const prefix = `event: ${event}\ndata: `;
  return chunk.split("\n\n").filter(part => part.startsWith(prefix)).map(part => JSON.parse(part.slice(prefix.length)));
}

function updates(chunk: string) {
  return frames<AudienceEvent>(chunk, "audience");
}

function opening(chunk: string) {
  const personal = frames<AudienceSelf>(chunk, "audience-self");
  assert.equal(personal.length, 1);
  const [self] = personal;
  assert.deepEqual(Object.keys(self).sort(), ["key", "proof"]);
  assert.ok(self.proof.length >= 32);
  assert.equal(chunk.split(self.proof).length, 2);
  assert.doesNotMatch(chunk, /private-marker|nickname/);
  const [snapshot] = updates(chunk);
  assert.equal(snapshot.type, "snapshot");
  return { self, snapshot };
}

test("초기 명단, 입퇴장 순서와 각 연결의 비공개 증표를 분리하고 순번 누락을 감지한다", async t => {
  const feed = fixture(t);
  const store = createAudienceStore();
  const abort = new AbortController();
  const [ra, rb] = await Promise.all([feed.events(request()), feed.events(request(abort.signal))]);
  const a = ra.body!.getReader();
  const b = rb.body!.getReader();
  t.after(() => a.cancel());
  const first = await bytes(a);
  const second = await bytes(b);
  const x = opening(first);
  const y = opening(second);
  assert.notEqual(x.self.key, y.self.key);
  assert.ok(!first.includes(y.self.proof) && !second.includes(x.self.proof));
  const one = { key: x.self.key, order: 1, avatar: "default", title: null };
  const two = { ...one, key: y.self.key, order: 2 };
  assert.deepEqual(x.snapshot, { type: "snapshot", sequence: 1, members: [one] });
  assert.deepEqual(y.snapshot, { type: "snapshot", sequence: 2, members: [one, two] });
  assert.ok(store.receiveSelf(x.self));
  assert.ok(store.receive(x.snapshot));
  await feed.poll(at(-95));
  const joined = await bytes(a);
  assert.deepEqual(updates(joined), [{ type: "join", sequence: 2, member: two }]);
  assert.ok(!joined.includes(y.self.proof));
  assert.ok(store.receive(updates(joined)[0]));
  assert.deepEqual(store.getSnapshot()?.members, [one, two]);
  assert.equal(store.getProof(), x.self.proof);

  abort.abort();
  await b.cancel();
  const c = (await feed.events(request())).body!.getReader();
  const fresh = opening(await bytes(c));
  const three = { ...one, order: 3, key: fresh.self.key };
  assert.notEqual(fresh.self.key, y.self.key);
  assert.notEqual(fresh.self.proof, y.self.proof);
  assert.deepEqual(fresh.snapshot.members, [one, three]);
  await feed.poll(at(-90));
  const replacement = await bytes(a);
  assert.deepEqual(updates(replacement), [
    { type: "leave", sequence: 3, key: y.self.key },
    { type: "join", sequence: 4, member: three },
  ]);
  assert.ok(!replacement.includes("metrics"));
  assert.equal(store.receive(updates(replacement)[1]), false);
  assert.ok(store.receive(fresh.snapshot));
  assert.deepEqual(store.getSnapshot()?.members, [one, three]);
  store.clear();
  assert.equal(store.getProof(), undefined);
  assert.equal(store.getSnapshot(), null);
  await c.cancel();
});

test("장착 변경과 세션 만료를 묶어 확인하며 계정과 세션을 공개하지 않는다", async t => {
  const login = { userId: secret + "-user", token: secret + "-login" };
  const calls: string[][] = [];
  let profile = { ...login, avatar: "avatar-cap", title: "title-duck", remainingMs: 10_000 };
  const feed = fixture(t, async tokens => {
    calls.push(tokens);
    return [profile];
  });
  async function enter() {
    const reader = (await feed.events(request(), undefined, async () => login)).body!.getReader();
    t.after(() => reader.cancel());
    const { self } = opening(await bytes(reader));
    return { reader, self };
  }
  const a = await enter();
  const b = await enter();
  await feed.poll(at(-90));
  assert.deepEqual(calls, [[login.token]]);
  const expected = [a, b].map(({ self }, i) => ({
    type: "appearance", sequence: 3 + i, member: { key: self.key, order: i + 1, avatar: "avatar-cap", title: "title-duck" },
  }));
  for (const { reader, self } of [a, b]) {
    const raw = await bytes(reader);
    assert.doesNotMatch(raw, /private-marker|proof|audience-self/);
    assert.deepEqual(updates(raw).filter(e => e.type === "appearance"), expected);
    assert.equal(feed.audienceKey(login, self.proof), self.key);
    assert.equal(feed.audienceKey({ ...login, token: "other" }, self.proof), undefined);
    assert.equal(feed.audienceKey({ ...login, userId: "other" }, self.proof), undefined);
    assert.equal(feed.audienceKey(login, self.key), undefined);
  }
  await b.reader.cancel();
  assert.equal(feed.audienceKey(login, b.self.proof), undefined);
  profile = { ...profile, avatar: "avatar-hoodie", remainingMs: 500 };
  await feed.poll(at(-80), 4000);
  const member = { ...expected[0].member, avatar: "avatar-hoodie" };
  assert.deepEqual(updates(await bytes(a.reader)), [
    { type: "leave", sequence: 5, key: b.self.key },
    { type: "appearance", sequence: 6, member },
  ]);
  await feed.poll(at(-70), 500);
  assert.equal(feed.audienceKey(login, a.self.proof), undefined);
  assert.deepEqual(updates(await bytes(a.reader)), [
    { type: "appearance", sequence: 7, member: { ...member, avatar: "default", title: null } },
  ]);
});

test("한 계정의 세션 A 만료 후 늦은 장착 응답은 A를 복원하거나 B의 응원을 막지 않는다", async t => {
  const raceId = "00000000-0000-4000-8000-000000000001";
  const race = { ...published, id: raceId, status: "RACING" } as const;
  const loginA = { userId: secret, token: "session-a" };
  const loginB = { userId: secret, token: "session-b" };
  const equipment = { avatar: "avatar-cap", title: "title-duck" };
  const late = Promise.withResolvers<AudienceProfile[]>();
  const calls: string[][] = [];
  const feed = fixture(t, async tokens => {
    calls.push(tokens);
    if (calls.length === 1) return [{ ...loginA, ...equipment, remainingMs: 5000 }];
    if (calls.length === 3) return late.promise;
    return [{ ...loginB, ...equipment, remainingMs: 60_000 }];
  });
  feed.set(at(3000, race));
  async function enter(login?: typeof loginA) {
    const reader = (await feed.events(request(), undefined, async () => login ?? null)).body!.getReader();
    t.after(() => reader.cancel());
    const info = opening(await bytes(reader));
    await setImmediate();
    return { reader, ...info };
  }
  const a = await enter(loginA);
  const equippedA = { key: a.self.key, order: 1, ...equipment };
  await feed.poll(at(3200, race));
  assert.deepEqual(updates(await bytes(a.reader)), [{ type: "appearance", sequence: 2, member: equippedA }]);
  const b = await enter(loginB);
  const equippedB = { key: b.self.key, order: 2, ...equipment };
  await feed.poll(at(3400, race));
  for (const { reader } of [a, b]) {
    assert.deepEqual(updates(await bytes(reader)).at(-1), { type: "appearance", sequence: 4, member: equippedB });
  }
  // A joined one poll earlier, so only its equipment is due for refresh.
  await feed.poll(at(7200, race), 3800);
  assert.deepEqual(calls, [[loginA.token], [loginB.token], [loginA.token]]);
  await feed.poll(at(8200, race), 1000);
  const guestA = { key: a.self.key, order: 1, avatar: "default", title: null };
  for (const { reader } of [a, b]) {
    assert.deepEqual(updates(await bytes(reader)), [{ type: "appearance", sequence: 5, member: guestA }]);
  }
  late.resolve([{ ...loginA, ...equipment, remainingMs: 60_000 }]);
  await setImmediate();
  const observer = await enter();
  assert.deepEqual(observer.snapshot.members.slice(0, 2), [guestA, equippedB]);
  const send = createCheerReceiver(async () => ({
    ...race, raceId, nickname: "코드오랑우탄", serverTime: new Date(8200), sampledAt: 0, expiresAt: new Date(60_000), entered: true,
  }), feed.audienceKey, feed.broadcastCheer, () => 0);
  const target = { raceId, racerId: "p1" };
  const rejected = await send(loginA, { ...target, proof: a.self.proof, phrase: "BOO" });
  assert.deepEqual(rejected, { status: 403, body: { code: "INVALID_AUDIENCE" } });
  assert.equal((await send(loginB, { ...target, proof: b.self.proof, phrase: "WIN" })).status, 200);
  for (const { reader } of [a, b, observer]) {
    const raw = await bytes(reader);
    assert.deepEqual(frames(raw, "cheer"), [{
      ...target, phrase: "WIN", senderKey: b.self.key, nickname: "코드오랑우탄", sequence: 1, serverTime: new Date(8200).toISOString(),
    }]);
    assert.doesNotMatch(raw, /BOO|proof|private-marker|session-[ab]/);
  }
});

test("등록 전 중단과 외형 조회 중 퇴장은 유령 관중이나 권한을 남기지 않는다", async t => {
  const login = { userId: secret, token: secret };
  let finish!: (rows: AudienceProfile[]) => void;
  const feed = fixture(t, () => new Promise(resolve => { finish = resolve; }));
  const abort = new AbortController();
  const pending = feed.events(request(abort.signal));
  abort.abort();
  assert.equal((await pending).status, 204);
  const a = (await feed.events(request(), undefined, async () => login)).body!.getReader();
  const { self, snapshot } = opening(await bytes(a));
  assert.equal(snapshot.members.length, 1);
  assert.equal(snapshot.members[0].order, 1);
  await setImmediate(); // Finish authentication before starting the delayed equipment query.
  await feed.poll(at(-90));
  assert.equal(typeof finish, "function");
  await a.cancel();
  const b = (await feed.events(request(), undefined, async () => { throw new Error(secret); })).body!.getReader();
  t.after(() => b.cancel());
  const fresh = opening(await bytes(b));
  finish([{ ...login, avatar: "avatar-cap", title: null, remainingMs: 10_000 }]);
  await feed.poll(at(0));
  assert.equal(feed.audienceKey(login, self.proof), undefined);
  assert.equal(feed.audienceKey(login, fresh.self.proof), undefined);
  assert.deepEqual(fresh.snapshot.members, [{ key: fresh.self.key, order: 2, avatar: "default", title: null }]);
  const locked = await bytes(b);
  assert.match(locked, /^id: 1.2/);
  assert.doesNotMatch(locked, /private-marker|audience|avatar-cap/);
});

test("장착 조회 장애는 게스트로 복구하고 로그아웃된 세션은 다시 사용하지 않는다", async t => {
  const login = { userId: secret, token: secret };
  const profile = { ...login, avatar: "avatar-cap", title: null, remainingMs: 60_000 };
  let reads = 0;
  const feed = fixture(t, async () => {
    reads++;
    if (reads === 2) throw new Error(secret);
    return reads === 4 ? [] : [profile];
  });
  const reader = (await feed.events(request(), undefined, async () => login)).body!.getReader();
  t.after(() => reader.cancel());
  const { self } = opening(await bytes(reader));
  await setImmediate();
  for (const avatar of ["avatar-cap", "default", "avatar-cap", "default"]) {
    await feed.poll(at(-80), 4000);
    const raw = await bytes(reader);
    assert.doesNotMatch(raw, /private-marker|proof|unavailable/);
    assert.deepEqual(updates(raw), [
      { type: "appearance", sequence: reads + 1, member: { key: self.key, order: 1, avatar, title: null } },
    ]);
    assert.equal(feed.audienceKey(login, self.proof), avatar === "default" ? undefined : self.key);
  }
  await feed.poll(at(0), 4000);
  await event(reader, "1.2");
  assert.equal(reads, 4);
});

test("출발 직전 구독도 명단과 출발 뒤에 40건을 순서대로 받고 재접속 시 재생하지 않는다", async t => {
  const feed = fixture(t);
  feed.set(at(2999, published));
  async function enter() {
    const reader = (await feed.events(request())).body!.getReader();
    t.after(() => reader.cancel());
    const chunk = await bytes(reader);
    assert.doesNotMatch(chunk, /event: cheer/);
    return { reader, ...opening(chunk) };
  }
  const first = await enter();
  const senders = [];
  for (let i = 0; i < 40; i++) senders.push(await enter());
  const expected = senders.map(({ self }, i) => ({
    raceId: "r1", racerId: "p1", phrase: "WIN", senderKey: self.key, nickname: i === 0 ? "관객#12345678" : "관중" + i,
    sequence: i + 1, serverTime: new Date(3000).toISOString(),
  } as const));
  expected.forEach(feed.broadcastCheer);
  await feed.poll(at(3100, published));
  for (const viewer of [first, ...senders]) {
    const raw = await bytes(viewer.reader);
    assert.ok(raw.startsWith("id: 1.4"));
    assert.doesNotMatch(raw, /proof|combo|audience-self/);
    assert.deepEqual(frames(raw, "cheer"), expected);
    if (viewer === first) {
      assert.ok(raw.indexOf("event: audience") < raw.indexOf("event: cheer"));
      assert.equal(updates(raw).length, 40);
      assert.doesNotMatch(JSON.stringify(updates(raw)), /nickname|관객#|관중/);
    }
  }
  const late = await enter();
  const burst = expected.map(e => ({ ...e, sequence: e.sequence + 40 }));
  burst.forEach(feed.broadcastCheer);
  for (const viewer of [first, late]) {
    const raw = await bytes(viewer.reader) + await bytes(viewer.reader);
    assert.deepEqual(frames(raw, "cheer"), burst);
  }
  await feed.poll(at(5800, published), 2600);
  const slow = senders[0].reader;
  await bytes(slow);
  assert.equal((await slow.read()).done, true);
  await enter();
});

test("인증 예외 후 같은 좌석에서 다시 확인하고 떠난 관중은 재시도하지 않는다", async () => {
  let now = 0, attempts = 0;
  const login = { userId: "test", token: secret };
  const registry = createAudience(() => now, async () => [
    { ...login, remainingMs: 30_000, avatar: "avatar-cap", title: null },
  ]);
  const self = registry.join(null, async () => {
    if (++attempts === 1) throw new Error("temporary");
    return login;
  });
  const gone = registry.join(null, async () => { attempts++; throw new Error("temporary"); });
  await setImmediate();
  registry.leave(gone.proof);
  const order = registry.connections.get(self.proof)?.member.order;
  assert.equal(registry.audienceKey(login, self.proof), undefined);
  now = 4000;
  await registry.refresh();
  await setImmediate();
  await registry.refresh();
  assert.equal(attempts, 3);
  assert.equal(registry.audienceKey(login, self.proof), self.key);
  assert.equal(registry.connections.get(self.proof)?.member.order, order);
  assert.equal(registry.connections.get(self.proof)?.member.avatar, "avatar-cap");
});

test("단일 관중 키로만 이름을 확인하며 퇴장과 만료 전에 시작한 조회도 다시 검증한다", async t => {
  const a = { userId: "private-marker-A", token: "token-A" };
  const b = { userId: "private-marker-B", token: "token-B" };
  const lookups: string[] = [];
  const pending = Promise.withResolvers<string>();
  let delay = false;
  const feed = fixture(t, async () => [a, b].map(login => ({
    ...login, remainingMs: 500, avatar: "avatar-cap", title: null,
  })), async login => {
    lookups.push(login.token);
    if (delay) return pending.promise;
    return login.userId === a.userId ? "용감한수달#027" : "관객#12345678";
  });
  async function enter(login: typeof a | null) {
    const reader = (await feed.events(request(), undefined, async () => login)).body!.getReader();
    t.after(() => reader.cancel());
    return { reader, ...opening(await bytes(reader)) };
  }
  const first = await enter(a);
  const second = await enter(b);
  const guest = await enter(null);
  const get = async (key: string, status = 200) => {
    const response = await feed.audienceName(new Request("http://localhost/api/races/audience?key=" + key));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.status, status);
    if (status === 200) return response.json();
    assert.equal(await response.text(), "");
  };
  await setImmediate();
  await get(first.self.key, 204);
  await feed.poll(at(-90));
  const change = await bytes(guest.reader);
  assert.equal(updates(change).length, 2);
  assert.doesNotMatch(change, /nickname|용감한|관객#|private-marker|token-/);
  await get(first.self.proof, 204);
  await get(guest.self.key, 204);
  await get(first.self.key + "&key=" + second.self.key, 400);
  assert.deepEqual(lookups, []);
  assert.deepEqual(await get(first.self.key), { nickname: "용감한수달#027" });
  assert.deepEqual(await get(second.self.key), { nickname: "관객#12345678" });
  assert.deepEqual(lookups, [a.token, b.token]);
  const late = await enter(null);
  assert.ok(late.snapshot.members.every(m => Object.keys(m).sort().join() === "avatar,key,order,title"));
  delay = true;
  const leaving = get(first.self.key, 204);
  const expiring = get(second.self.key, 204);
  assert.deepEqual(lookups.slice(2), [a.token, b.token]);
  await first.reader.cancel();
  await feed.poll(at(-80), 500);
  pending.resolve("떠난이름");
  await Promise.all([leaving, expiring]);
  await get(first.self.key, 204);
  await get(second.self.key, 204);
  assert.equal(lookups.length, 4);
});

test("전광판 오류·지연 중에도 경기 최초 상태·마감·출발을 보내고 조회 복구 뒤 빈 간판을 알린다", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let race = at(-100);
  const stalled = Promise.withResolvers<never>();
  let reads = 0;
  const feed = createRaceFeed(async () => race, () => 0, undefined, undefined, async () => {
    reads++;
    if (reads === 1) throw new Error(secret);
    if (reads === 2) return stalled.promise;
    return { revision: 0, serverTimeMs: 3100, paused: false, active: null };
  });
  const reader = (await feed.events(request())).body!.getReader();
  t.after(() => reader.cancel());
  assert.match(await bytes(reader), /event: race\n.*"status":"BETTING"/);
  for (const [data, status] of [[at(0), "LOCKED"], [at(3000, published), "RACING"]] as const) {
    race = data;
    t.mock.timers.tick(200);
    await setImmediate();
    assert.match(await bytes(reader), new RegExp('event: race\\n.*"status":"' + status + '"'));
  }
  assert.equal(reads, 2);
  stalled.reject(new Error(secret));
  await setImmediate();
  t.mock.timers.tick(200);
  await setImmediate();
  assert.equal(await bytes(reader), 'event: marquee\ndata: {"revision":0,"serverTimeMs":3100,"paused":false,"active":null}\n\n');
});

test("황금 송출은 구독자 두 명의 실제 첫 enqueue에서 한 번만 기록한다", async t => {
  const feed = fixture(t);
  feed.set(at(2999, published));
  const golden = {
    raceId: "r1", racerId: "p1", phrase: "WIN", golden: true, senderKey: "seat", nickname: "관중",
    sequence: 1, serverTime: new Date(3000).toISOString(), avatar: "default", title: null, publicId: "a".repeat(64),
  } as const;
  const sent: Date[] = [];
  const record = (at: Date) => sent.push(at);
  feed.broadcastCheer(golden, record);
  assert.equal(sent.length, 0);

  const readers = [];
  for (let i = 0; i < 2; i++) {
    const reader = (await feed.events(request())).body!.getReader();
    t.after(() => reader.cancel());
    readers.push(reader);
    assert.deepEqual(frames(await bytes(reader), "cheer"), []);
  }
  feed.broadcastCheer(golden, record);
  assert.equal(sent.length, 0);
  const start = Date.now();
  await feed.poll(at(3100, published));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].getTime() >= start && sent[0].getTime() <= Date.now());
  for (const reader of readers) {
    const chunk = await bytes(reader);
    assert.ok(chunk.startsWith("id: 1.4"));
    assert.deepEqual(frames(chunk, "cheer"), [golden]);
  }
  const immediate = { ...golden, sequence: 2 };
  feed.broadcastCheer(immediate, record);
  assert.equal(sent.length, 2);
  for (const reader of readers) assert.deepEqual(frames(await bytes(reader), "cheer"), [immediate]);
  feed.broadcastCheer({ ...golden, raceId: "past" }, record);
  const free = { ...golden, golden: false, sequence: 3 } as const;
  feed.broadcastCheer(free, record);
  for (const reader of readers) assert.deepEqual(frames(await bytes(reader), "cheer"), [free]);
  assert.equal(sent.length, 2);

  // The first frame occupies the queue. Cancelling before pull discards the second.
  feed.broadcastCheer(golden, record);
  feed.broadcastCheer(immediate, record);
  await Promise.all(readers.map(reader => reader.cancel()));
  assert.equal(sent.length, 3);
});

test("같은 라운드의 배포 변경은 최초 조회와 SSE 순서에 반영하고 베팅 진입은 반복하지 않는다", async t => {
  const feed = fixture(t);
  const notices: string[] = [];
  const active = { phase: "ACTIVE", version: "v1" } as const;
  const draining = { ...active, phase: "DRAINING", requestId: secret } as const;
  feed.set({ ...at(-5000), runtime: active });
  const reader = (await feed.events(request(), async e => { notices.push(e.reason); })).body!.getReader();
  t.after(() => reader.cancel());
  assert.deepEqual((await event(reader, "1.1")).runtime, active);
  await feed.poll({ ...at(-4000), runtime: draining });
  const announced = await event(reader, "1.1");
  assert.equal(announced.bettingOpen, true);
  assert.deepEqual(announced.runtime, { phase: "DRAINING", version: "v1" });
  assert.deepEqual(await (await feed.current()).json(), announced);
  await feed.poll({ ...at(-3500), runtime: draining });
  await feed.poll({ ...at(-3000), runtime: active });
  assert.deepEqual((await event(reader, "1.1")).runtime, active);
  assert.deepEqual(notices, ["ENTER"]);
  await feed.poll({ ...at(73_000, finished), runtime: draining });
  assert.equal((await event(reader, "1.5")).status, "RESULT");
  await feed.poll({ ...at(100_000, finished), runtime: draining });
  assert.equal((await (await feed.current()).json()).status, "RESULT");
  const switching = { phase: "SWITCHING", version: "v1" } as const;
  await feed.poll({ ...at(101_000, finished), runtime: switching });
  const terminal = await bytes(reader);
  assert.equal(terminal, "id: 1.6\nevent: race\ndata: " + JSON.stringify(await (await feed.current()).json()) +
    '\n\nevent: handoff\ndata: {"waiting":true}\n\n');
  assert.deepEqual(JSON.parse(terminal.split("data: ")[1].split("\n")[0]).runtime, switching);
  assert.equal((await reader.read()).done, true);
  assert.equal((await feed.overview()).viewerCount, 0);
  const reads = feed.reads();
  await feed.poll({ ...at(102_000, finished), runtime: { ...active, version: "v2" } });
  assert.equal(feed.reads(), reads);
  assert.deepEqual(notices, ["ENTER"]);
});

test("중계 진입과 첫 조회 사이의 전환은 대기만 보내고 관중·구제·인증을 시작하지 않는다", async t => {
  const feed = fixture(t, async () => []);
  let observations = 0;
  let logins = 0;
  const subscribe = () => feed.events(request(), async () => { observations++; }, async () => { logins++; return null; });
  const runtime = { phase: "SWITCHING", version: "v1" } as const;
  feed.set({ ...at(-1000), runtime });
  const waiting = await subscribe();
  assert.equal(waiting.status, 200);
  assert.equal(await waiting.text(), 'event: handoff\ndata: {"waiting":true}\n\n');
  assert.equal((await feed.overview()).viewerCount, 0);
  assert.deepEqual([observations, logins], [0, 0]);

  feed.set({ ...at(-900), runtime: { phase: "ACTIVE", version: "v1" } });
  const reader = (await subscribe()).body!.getReader();
  t.after(() => reader.cancel());
  assert.equal(frames(await bytes(reader), "audience-self").length, 1);
  assert.deepEqual([observations, logins], [1, 1]);
  assert.equal((await feed.overview()).viewerCount, 1);
  // A poll may skip SWITCHING. The old observer must never join the next round.
  await feed.poll({ ...at(100_000, next), runtime: { phase: "ACTIVE", version: "v2" } });
  assert.equal(await bytes(reader), 'event: handoff\ndata: {"waiting":true}\n\n');
  assert.equal((await reader.read()).done, true);
  assert.deepEqual([observations, logins], [1, 1]);
  assert.equal((await feed.overview()).viewerCount, 0);
});

test("교체 대기 중 취소 결과는 환급이 늦어져도 유지하고 이미 끝난 경기는 되살리지 않는다", () => {
  const runtime = { phase: "DRAINING", version: "v1" } as const;
  for (const race of [finished, cancelled]) {
    const end = (race.finishedAt ?? race.cancelledAt)!.getTime() + 15_000;
    const input = { ...at(end + 100, race), runtime };
    const held = raceSnapshot({ ...input, drainStartedAt: new Date(end - 1) });
    assert.equal(held.status, race === finished ? "RESULT" : "CANCELLED");
    assert.equal(raceSnapshot({ ...input, drainStartedAt: new Date(end) }).status, "WAITING");
    assert.equal(raceSnapshot({ ...input, runtime: { ...runtime, phase: "ACTIVE" } }).status, "WAITING");
  }
});
