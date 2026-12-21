import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createArenaSync } from "../src/features/arena-playback/sync";
import { createAudienceStore } from "../src/features/arena-playback/audience";
import { createAudience, type AudienceLogin, type AudienceProfile, type ReadAudience, type ReadAudienceName } from "../src/features/race-lifecycle/audience";
import { createCheerReceiver } from "../src/features/race-lifecycle/cheers";
import type { AudienceEvent, AudiencePending, AudienceSelf } from "../src/shared/audience";
import { raceSnapshot, type CurrentRace, type RaceRead } from "../src/features/race-lifecycle/snapshot";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import { planBetting, planRace, planResult, type AnnouncerCue } from "../src/shared/announcer/planner";
import { simulationTickAtViewingTime } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const secret = "private-marker";
const trackConfig = { ...getTrackSettings("STANDARD", "v2"), seed: secret };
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
  id: "r1", participantCount: 0, totalBetPool: 0, roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 1, status: "BETTING", bettingEndsAt: new Date(0), entries, trackConfig,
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
  const details = [...waiting, "roundDate", "dailyRoundNumber", "bettingEndsAt", "track", "entries"];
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
  await feed.poll(at(-90), 800);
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
  assert.equal(simulationTickAtViewingTime(seconds, state.timing.endTick, 3), 4500);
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
  await event(reader, "1.1");
  await feed.poll(at(0));
  await feed.poll(at(1000, published));
  const count = feed.reads();
  await feed.poll(at(3000, published));
  assert.equal(feed.reads(), count);
  await event(reader, "1.2");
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
  const one = { key: x.self.key, order: 1, avatar: "anonymous", title: null };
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

const sessionA = { userId: secret + "-user", token: secret + "-a" };
const sessionB = { ...sessionA, token: secret + "-b" };
const other = { userId: secret + "-other", token: secret + "-c" };
const equipped = { avatar: "avatar-cap", title: "title-duck" };
const profiles = [sessionA, sessionB, other].map(login => ({ ...login, ...equipped, remainingMs: 60_000 }));

async function subscribe(t: TestContext, feed: ReturnType<typeof fixture>, identify: AudienceLogin, arena = true) {
  const reader = (await feed.events(request(), arena ? async () => {} : undefined, identify)).body!.getReader();
  t.after(() => reader.cancel());
  const initial = await bytes(reader);
  assert.deepEqual([...initial.matchAll(/^event: (.+)$/gm)].map(m => m[1]),
    ["race", "audience-pending", "audience-preview", "metrics"]);
  const [pending] = frames<AudiencePending>(initial, "audience-pending");
  assert.deepEqual(Object.keys(pending), ["proof"]);
  assert.ok(pending.proof.length >= 32);
  assert.equal(initial.split(pending.proof).length, 2);
  assert.doesNotMatch(initial, /private-marker|nickname/);
  const [preview] = frames<AudienceEvent>(initial, "audience-preview");
  assert.equal(preview.type, "snapshot");
  await setImmediate();
  return { reader, initial, preview, proof: pending.proof };
}

async function confirmed(tab: Awaited<ReturnType<typeof subscribe>>) {
  const raw = await bytes(tab.reader);
  assert.match(raw, /event: audience-self\ndata: [^\n]+\n\nevent: audience\n/);
  const { self, snapshot } = opening(raw);
  assert.equal(self.proof, tab.proof);
  assert.equal(snapshot.members.filter(m => m.key === self.key).length, 1);
  return { ...self, snapshot, raw };
}

test("첫 청크를 읽기 전에 동시 입장과 인증이 겹쳐도 모든 연결에 최신 경기 단계와 동일한 명단을 보낸다", async t => {
  const feed = fixture(t, async () => profiles);
  const guests = await Promise.all(Array.from({ length: 69 }, () => feed.events(request())));
  const account = await feed.events(request(), async () => {}, async () => sessionA);
  await setImmediate();
  // HTTP has not started pulling any of the opening chunks yet.
  await feed.poll(at(-50));
  await feed.poll(at(0));
  const live = await feed.overview(69);
  assert.deepEqual([live.viewerCount, live.seatCount], [70, 69]);

  const reader = account.body!.getReader();
  t.after(() => reader.cancel());
  const [pending] = frames<AudiencePending>(await bytes(reader), "audience-pending");
  const locked = await bytes(reader);
  assert.match(locked, /^id: 1\.2\nevent: race\n/);
  const { self, snapshot } = opening(locked);
  assert.equal(self.proof, pending.proof);
  assert.equal(feed.audienceKey(sessionA, self.proof), self.key);
  assert.ok(locked.endsWith(metrics(70, 0)));
  assert.equal(snapshot.members.length, 70);
  const keys = new Set([self.key]);
  for (const guest of guests) {
    const reader = guest.body!.getReader();
    t.after(() => reader.cancel());
    const initial = opening(await bytes(reader));
    keys.add(initial.self.key);
    const chunk = await bytes(reader);
    assert.match(chunk, /^id: 1\.2\nevent: race\n/);
    assert.doesNotMatch(chunk, /proof|audience-self/);
    assert.ok(chunk.endsWith(metrics(70, 0)));
    const joined = updates(chunk).map((change, i) => {
      assert.equal(change.type, "join");
      assert.equal(change.sequence, initial.snapshot.sequence + i + 1);
      return change.member;
    });
    assert.deepEqual([...initial.snapshot.members, ...joined], snapshot.members);
  }
  assert.deepEqual(keys, new Set(snapshot.members.map(member => member.key)));
});

test("같은 계정 세 연결과 게스트 두 연결은 세 자리만 쓰고 마지막 퇴장 뒤에만 새 순번을 받는다", async t => {
  const calls: string[][] = [];
  const feed = fixture(t, async tokens => { calls.push(tokens); return profiles; });
  const a = await subscribe(t, feed, async () => sessionA);
  const home = await subscribe(t, feed, async () => sessionA, false);
  const b = await subscribe(t, feed, async () => sessionB);
  assert.deepEqual(a.preview, { type: "snapshot", sequence: 0, members: [] });
  assert.ok(b.initial.endsWith(metrics(0, 0)));
  const guests = [];
  for (let i = 0; i < 2; i++) {
    const reader = (await feed.events(request())).body!.getReader();
    t.after(() => reader.cancel());
    guests.push({ reader, ...opening(await bytes(reader)) });
  }
  async function counts(connections: number, seats: number) {
    const live = await feed.overview(69);
    assert.deepEqual([live.viewerCount, live.seatCount, live.seatCapacity], [connections, seats, 69]);
    assert.deepEqual(Object.keys(live).sort(),
      ["asOf", "dailyRoundNumber", "participantCount", "roundDate", "roundNumber", "seatCapacity", "seatCount", "status", "viewerCount"]);
  }
  await counts(5, 2);
  await feed.poll(at(-90));
  assert.deepEqual(calls, [[sessionA.token, sessionB.token]]);
  const tabs = await Promise.all([a, home, b].map(confirmed));
  const { key } = tabs[0];
  const member = { key, order: 3, ...equipped };
  assert.equal(new Set([...tabs, ...guests.map(g => g.self)].map(s => s.proof)).size, 5);
  for (const tab of tabs) {
    assert.equal(tab.key, key);
    assert.deepEqual(tab.snapshot, { type: "snapshot", sequence: 3, members: [...guests[1].snapshot.members, member] });
    assert.ok(tab.raw.endsWith(metrics(3, 0)));
    assert.ok(tabs.every(other => other === tab || !tab.raw.includes(other.proof)));
  }
  for (const guest of guests) {
    const chunk = await bytes(guest.reader);
    assert.deepEqual(updates(chunk).at(-1), { type: "join", sequence: 3, member });
    assert.ok(chunk.endsWith(metrics(3, 0)));
    assert.doesNotMatch(chunk, /private-marker|proof|audience-self/);
  }
  await counts(5, 3);
  assert.equal(feed.audienceKey(sessionA, a.proof), key);
  assert.equal(feed.audienceKey(sessionA, home.proof), undefined);
  assert.equal(feed.audienceKey(sessionA, b.proof), undefined);
  assert.equal(feed.audienceKey(other, b.proof), undefined);
  assert.equal(feed.audienceKey(sessionB, key), undefined);
  await a.reader.cancel();
  await counts(4, 3);
  await home.reader.cancel();
  assert.equal(feed.audienceKey(sessionA, a.proof), undefined);
  assert.equal(feed.audienceKey(sessionB, b.proof), key);
  await feed.poll(at(0));
  for (const { reader } of [b, ...guests]) {
    const raw = await bytes(reader);
    assert.match(raw, /^id: 1.2/);
    assert.doesNotMatch(raw, /audience|metrics/);
  }
  await b.reader.cancel();
  await counts(2, 2);
  await feed.poll(at(100));
  for (const guest of guests) {
    const raw = await bytes(guest.reader);
    assert.deepEqual(updates(raw), [{ type: "leave", sequence: 4, key }]);
    assert.ok(raw.endsWith(metrics(2, 0)));
  }
  const again = await subscribe(t, feed, async () => sessionA);
  await feed.poll(at(200));
  const fresh = await confirmed(again);
  assert.notEqual(fresh.key, key);
  assert.deepEqual(fresh.snapshot.members.at(-1), { ...member, key: fresh.key, order: 4 });
});

test("느린 인증 중에도 경기·타인 명단을 받고 같은 계정에 합류할 때만 구버전 본인 키를 한 번 받는다", async t => {
  const late = Promise.withResolvers<typeof sessionA>();
  const feed = fixture(t, async () => profiles.map(profile => ({ ...profile, avatar: "default", title: null })));
  const early = await subscribe(t, feed, () => late.promise);
  const fast = await subscribe(t, feed, async () => sessionB);
  const closed = await subscribe(t, feed, () => late.promise);
  await closed.reader.cancel();
  await feed.poll(at(0));
  const first = await confirmed(fast);
  const waiting = await bytes(early.reader);
  assert.match(waiting, /^id: 1.2/);
  assert.ok(waiting.endsWith(metrics(1, 0)));
  assert.deepEqual(frames(waiting, "audience-preview"), [{ type: "join", sequence: 1, member: first.snapshot.members[0] }]);
  assert.doesNotMatch(waiting, /event: audience(-self)?\n|proof|private-marker/);
  assert.equal(feed.audienceKey(sessionA, early.proof), undefined);
  const guest = await subscribe(t, feed, async () => null);
  assert.deepEqual(guest.preview, first.snapshot);
  await feed.poll(at(100));
  const next = await bytes(early.reader);
  const guestSelf = await confirmed(guest);
  assert.deepEqual(guestSelf.snapshot.members, [
    { key: first.key, order: 1, avatar: "default", title: null },
    { key: guestSelf.key, order: 2, avatar: "anonymous", title: null },
  ]);
  assert.deepEqual(frames(next, "audience-preview"), [{ type: "join", sequence: 2, member: guestSelf.snapshot.members[1] }]);
  assert.ok(next.endsWith(metrics(2, 0)));
  assert.equal(updates(await bytes(fast.reader)).length, 1);
  late.resolve(sessionA);
  await setImmediate();
  await feed.poll(at(200));
  const joined = await confirmed(early);
  assert.equal(joined.key, first.key);
  assert.deepEqual(joined.snapshot, guestSelf.snapshot);
  assert.equal(feed.audienceKey(sessionA, closed.proof), undefined);
  await guest.reader.cancel();
  await feed.poll(at(300));
  const left = await bytes(early.reader);
  const legacy = createAudienceStore();
  const received = [];
  for (const chunk of [early.initial, waiting, next, joined.raw, left]) {
    for (const part of chunk.split("\n\n")) {
      const [, name, data] = /^event: (audience-self|audience)\ndata: (.+)$/.exec(part) ?? [];
      if (!name) continue;
      received.push(name);
      assert.ok((name === "audience-self" ? legacy.receiveSelf : legacy.receive)(JSON.parse(data)));
    }
  }
  assert.deepEqual(received, ["audience-self", "audience", "audience"]);
  assert.deepEqual(legacy.getSnapshot()?.members, first.snapshot.members);
});

test("경기장 두 세션의 응원과 야유는 한 자리와 계정 제한을 공유하고 홈·타 세션 증표는 거절한다", async t => {
  const raceId = "00000000-0000-4000-8000-000000000001";
  const race = { ...published, id: raceId, status: "RACING" } as const;
  const feed = fixture(t, async () => profiles);
  feed.set(at(3000, race));
  const a = await subscribe(t, feed, async () => sessionA);
  const b = await subscribe(t, feed, async () => sessionB);
  const home = await subscribe(t, feed, async () => sessionA, false);
  await feed.poll(at(3200, race));
  const [first, second, third] = await Promise.all([a, b, home].map(confirmed));
  assert.deepEqual([second.key, third.key], [first.key, first.key]);
  let now = 3200;
  const send = createCheerReceiver(async () => ({
    ...race, raceId, overtimePlaybackRate: 3, nickname: "코드오랑우탄", serverTime: new Date(now), sampledAt: 0, expiresAt: new Date(60_000), entered: true,
  }), feed.audienceKey, feed.broadcastCheer, () => 0);
  const win = { raceId, racerId: "p1", phrase: "WIN", proof: a.proof };
  const boo = { ...win, phrase: "BOO", proof: b.proof };
  assert.equal((await send(sessionA, { ...win, proof: home.proof })).status, 403);
  assert.equal((await send(sessionB, win)).status, 403);
  assert.equal((await send(sessionA, boo)).status, 403);
  assert.equal((await send(sessionA, win)).status, 200);
  now += 2999;
  assert.equal((await send(sessionB, boo)).status, 429);
  now++;
  assert.equal((await send(sessionB, boo)).status, 200);
  for (const { reader } of [a, b]) {
    const raw = await bytes(reader) + await bytes(reader);
    assert.deepEqual(frames(raw, "cheer"), ["WIN", "BOO"].map((phrase, i) => ({
      raceId, racerId: "p1", senderKey: first.key, nickname: "코드오랑우탄", phrase, sequence: i + 1,
      serverTime: new Date(3200 + i * 3000).toISOString(),
    })));
    assert.doesNotMatch(raw, /private-marker|proof|audience/);
  }
});

test("세션 a의 만료·계정 교체와 지연된 외형 조회는 b의 자리·닉네임·응원을 바꾸지 않는다", async t => {
  const raceId = "00000000-0000-4000-8000-000000000001";
  const race = { ...published, id: raceId, status: "RACING" } as const;
  const late = Promise.withResolvers<AudienceProfile[]>();
  const calls: string[][] = [];
  const updated = { avatar: "avatar-hoodie", title: null };
  const feed = fixture(t, async tokens => {
    calls.push(tokens);
    if (calls.length === 1) return [{ ...profiles[0], remainingMs: 5000 }];
    if (calls.length === 3) return late.promise;
    return [{ ...profiles[1], ...(calls.length > 3 && updated) }, profiles[2]];
  }, async login => login.token === sessionB.token ? "용감한수달#027" : null);
  feed.set(at(3000, race));
  const a = await subscribe(t, feed, async () => sessionA);
  await feed.poll(at(3200, race));
  const first = await confirmed(a);
  const b = await subscribe(t, feed, async () => sessionB);
  await feed.poll(at(3400, race));
  assert.equal((await confirmed(b)).key, first.key);
  await feed.poll(at(7200, race), 3800);
  assert.deepEqual(calls, [[sessionA.token], [sessionB.token], [sessionA.token]]);
  await feed.poll(at(8200, race), 1000);
  const member = { key: first.key, order: 1, ...updated };
  const lost = await bytes(a.reader);
  assert.deepEqual(frames(lost, "audience-transition"), [{ key: null }]);
  assert.deepEqual(frames(lost, "audience-preview"), [{ type: "snapshot", sequence: 2, members: [member] }]);
  assert.doesNotMatch(lost, /event: audience(-self)?\n|proof|private-marker/);
  assert.deepEqual(updates(await bytes(b.reader)), [{ type: "appearance", sequence: 2, member }]);
  const name = () => feed.audienceName(new Request("http://localhost/api/races/audience?key=" + first.key));
  assert.deepEqual(await (await name()).json(), { nickname: "용감한수달#027" });
  const send = createCheerReceiver(async () => ({
    ...race, raceId, overtimePlaybackRate: 3, nickname: "코드오랑우탄", serverTime: new Date(8200), sampledAt: 0, expiresAt: new Date(60_000), entered: true,
  }), feed.audienceKey, feed.broadcastCheer, () => 0);
  const target = { raceId, racerId: "p1" };
  assert.equal((await send(sessionA, { ...target, proof: a.proof, phrase: "BOO" })).status, 403);
  await a.reader.cancel();
  const replacement = await subscribe(t, feed, async () => other);
  await feed.poll(at(8400, race));
  const current = await confirmed(replacement);
  assert.notEqual(current.key, first.key);
  assert.deepEqual(current.snapshot.members, [member, { key: current.key, order: 2, ...equipped }]);
  assert.deepEqual(updates(await bytes(b.reader)), [{ type: "join", sequence: 3, member: current.snapshot.members[1] }]);
  late.resolve([{ ...profiles[0], avatar: "stale" }]);
  await setImmediate();
  assert.equal(feed.audienceKey(sessionA, a.proof), undefined);
  assert.equal(feed.audienceKey(other, a.proof), undefined);
  assert.equal(feed.audienceKey(other, replacement.proof), current.key);
  assert.equal((await send(sessionB, { ...target, proof: b.proof, phrase: "WIN" })).status, 200);
  for (const { reader } of [b, replacement]) {
    const raw = await bytes(reader);
    assert.deepEqual(frames(raw, "cheer"), [{
      ...target, phrase: "WIN", senderKey: first.key, nickname: "코드오랑우탄", sequence: 1, serverTime: new Date(8200).toISOString(),
    }]);
    assert.doesNotMatch(raw, /BOO|proof|private-marker|audience|stale/);
  }
  await b.reader.cancel();
  assert.equal((await name()).status, 204);
});

test("등록 전 중단과 외형 조회 중 퇴장은 유령 관중이나 권한을 남기지 않는다", async t => {
  const late = Promise.withResolvers<AudienceProfile[]>();
  const feed = fixture(t, () => late.promise);
  const abort = new AbortController();
  const pending = feed.events(request(abort.signal));
  abort.abort();
  assert.equal((await pending).status, 204);
  const a = await subscribe(t, feed, async () => sessionA);
  await feed.poll(at(-90));
  await a.reader.cancel();
  const b = await subscribe(t, feed, async () => { throw new Error(secret); });
  late.resolve(profiles);
  await feed.poll(at(0));
  assert.equal(feed.audienceKey(sessionA, a.proof), undefined);
  assert.equal(feed.audienceKey(sessionA, b.proof), undefined);
  assert.deepEqual(b.preview, { type: "snapshot", sequence: 0, members: [] });
  const locked = await bytes(b.reader);
  assert.match(locked, /^id: 1.2/);
  assert.doesNotMatch(locked, /private-marker|audience|avatar-cap/);
});

test("장착 조회 장애 때 권한을 중단하고 같은 구독으로 복구하되 로그아웃된 세션은 다시 사용하지 않는다", async t => {
  let reads = 0;
  const feed = fixture(t, async () => {
    reads++;
    if (reads === 2) throw new Error(secret);
    return reads === 4 ? [] : profiles;
  });
  const tab = await subscribe(t, feed, async () => sessionA);
  await feed.poll(at(-90));
  const first = await confirmed(tab);
  for (const active of [false, true, false]) {
    await feed.poll(at(-80), 4000);
    const raw = await bytes(tab.reader);
    assert.doesNotMatch(raw, /private-marker|proof|unavailable|audience-self/);
    const key = feed.audienceKey(sessionA, tab.proof);
    if (active) {
      assert.ok(key && key !== first.key);
    } else {
      assert.equal(key, undefined);
      assert.equal(await feed.viewProof(sessionA, tab.proof), undefined);
    }
    assert.deepEqual(frames(raw, "audience-transition"), [{ key: key ?? null }]);
    assert.deepEqual(frames(raw, "audience-preview"), [
      { type: "snapshot", sequence: reads, members: active ? [{ key, order: 2, ...equipped }] : [] },
    ]);
    assert.ok(raw.endsWith(metrics(active ? 1 : 0, 0)));
  }
  await feed.poll(at(0), 4000);
  await event(tab.reader, "1.2");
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

test("인증 예외 후 최초 확인까지 입장하지 않고 떠난 관중은 재시도하지 않는다", async () => {
  let now = 0, attempts = 0;
  const registry = createAudience(() => now, async () => profiles);
  const self = registry.join(null, async () => {
    if (++attempts === 1) throw new Error("temporary");
    return sessionA;
  }, 1000);
  const gone = registry.join(null, async () => { attempts++; throw new Error("temporary"); });
  await setImmediate();
  registry.leave(gone.proof);
  assert.equal(self.key, undefined);
  assert.equal(registry.audienceKey(sessionA, self.proof), undefined);
  now = 3999;
  await registry.refresh();
  assert.equal(attempts, 2);
  assert.equal(registry.sequence, 0);
  now = 4000;
  await registry.refresh();
  await setImmediate();
  await registry.refresh();
  assert.equal(attempts, 3);
  assert.ok(self.key);
  assert.equal(registry.audienceKey(sessionA, self.proof), self.key);
  assert.deepEqual(updates(registry.snapshot()), [
    { type: "snapshot", sequence: 1, members: [{ key: self.key, order: 1, ...equipped }] },
  ]);
});

test("세션 조회 순서가 뒤집혀도 최신 외형을 유지하고 계정이 다른 결과는 입장시키지 않는다", async t => {
  const slow = Promise.withResolvers<AudienceProfile[]>();
  const feed = fixture(t, async tokens => {
    if (tokens.includes(sessionA.token)) return slow.promise;
    return [profiles[1], { ...profiles[2], userId: sessionA.userId }];
  });
  const a = await subscribe(t, feed, async () => sessionA);
  await feed.poll(at(-90));
  const b = await subscribe(t, feed, async () => sessionB);
  const mismatched = await subscribe(t, feed, async () => other);
  await feed.poll(at(-80));
  const current = await confirmed(b);
  assert.equal(current.snapshot.sequence, 1);
  assert.deepEqual(current.snapshot.members, [{ key: current.key, order: 1, ...equipped }]);
  for (const { reader } of [a, mismatched]) {
    const raw = await bytes(reader);
    assert.deepEqual(frames(raw, "audience-preview"), [{ type: "join", sequence: 1, member: current.snapshot.members[0] }]);
    assert.ok(raw.endsWith(metrics(1, 0)));
    assert.doesNotMatch(raw, /private-marker|audience-self|proof/);
  }
  slow.resolve([{ ...profiles[0], avatar: "stale" }]);
  await setImmediate();
  await feed.poll(at(-70));
  const joined = await confirmed(a);
  assert.equal(joined.key, current.key);
  assert.deepEqual(joined.snapshot, current.snapshot);
  assert.equal(feed.audienceKey(other, mismatched.proof), undefined);
  assert.equal(await feed.viewProof(other, mismatched.proof), undefined);
  await feed.poll(at(0));
  assert.doesNotMatch(await bytes(b.reader), /audience|stale|metrics/);
});

test("같은 일괄 조회에서 기존 세션을 잃고 새 세션이 합류하면 퇴장·재입장을 보내지 않는다", async t => {
  let rows = [profiles[0]];
  const feed = fixture(t, async () => rows);
  const a = await subscribe(t, feed, async () => sessionA);
  await feed.poll(at(-90));
  const original = await confirmed(a);
  const b = await subscribe(t, feed, async () => sessionB);
  rows = [profiles[1]];
  await feed.poll(at(-80), 4000);
  const switched = await bytes(a.reader);
  assert.deepEqual(frames(switched, "audience-transition"), [{ key: null }]);
  assert.deepEqual(frames(switched, "audience-preview"), [original.snapshot]);
  assert.doesNotMatch(switched, /metrics|event: audience\n/);
  const active = await confirmed(b);
  assert.equal(active.key, original.key);
  assert.deepEqual(active.snapshot, original.snapshot);
  assert.equal(feed.audienceKey(sessionA, a.proof), undefined);
  assert.equal(feed.audienceKey(sessionB, b.proof), original.key);
});

test("닉네임 조회 도중 퇴장하면 남은 세션으로 재조회하고 만료된 마지막 세션은 거절한다", async t => {
  const lookups: string[] = [];
  const pending = Promise.withResolvers<string>();
  const expiring = Promise.withResolvers<string>();
  const feed = fixture(t, async () => profiles.map(p => ({ ...p, remainingMs: 500 })), async login => {
    lookups.push(login.token);
    if (login.token === sessionA.token) return pending.promise;
    if (login.token === other.token) return expiring.promise;
    return "용감한수달#027";
  });
  const a = await subscribe(t, feed, async () => sessionA);
  const b = await subscribe(t, feed, async () => sessionB);
  const c = await subscribe(t, feed, async () => other);
  const guest = await subscribe(t, feed, async () => null);
  const get = async (key: string, status = 200) => {
    const response = await feed.audienceName(new Request("http://localhost/api/races/audience?key=" + key));
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.status, status);
    if (status === 200) return response.json();
    assert.equal(await response.text(), "");
  };
  await get(a.proof, 204);
  await feed.poll(at(-90));
  const [first, second, third, visitor] = await Promise.all([a, b, c, guest].map(confirmed));
  assert.equal(first.key, second.key);
  assert.notEqual(first.key, third.key);
  assert.equal(visitor.snapshot.members.length, 3);
  assert.ok(visitor.snapshot.members.every(m => Object.keys(m).sort().join() === "avatar,key,order,title"));
  await get(visitor.key, 204);
  await get(first.key + "&key=" + third.key, 400);
  assert.deepEqual(lookups, []);
  const leaving = get(first.key);
  const expired = get(third.key, 204);
  assert.deepEqual(lookups, [sessionA.token, other.token]);
  await a.reader.cancel();
  pending.resolve("떠난이름");
  assert.deepEqual(await leaving, { nickname: "용감한수달#027" });
  assert.deepEqual(lookups, [sessionA.token, other.token, sessionB.token]);
  await b.reader.cancel();
  await get(first.key, 204);
  await feed.poll(at(-80), 500);
  expiring.resolve("떠난이름");
  await expired;
  await get(third.key, 204);
  assert.equal(lookups.length, 3);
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
  assert.equal((await feed.overview(69)).viewerCount, 0);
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
  assert.equal((await feed.overview(69)).viewerCount, 0);
  assert.deepEqual([observations, logins], [0, 0]);

  feed.set({ ...at(-900), runtime: { phase: "ACTIVE", version: "v1" } });
  const reader = (await subscribe()).body!.getReader();
  t.after(() => reader.cancel());
  assert.equal(frames(await bytes(reader), "audience-pending").length, 1);
  assert.deepEqual([observations, logins], [1, 1]);
  assert.equal((await feed.overview(69)).viewerCount, 1);
  const unread = (await feed.events(request(), undefined, async () => null)).body!.getReader();
  await setImmediate();
  await feed.poll({ ...at(-800), runtime: { phase: "ACTIVE", version: "v1" } });
  assert.ok((await bytes(reader)).endsWith(metrics(2, 0)));
  // A poll may skip SWITCHING. The old observer must never join the next round.
  await feed.poll({ ...at(100_000, next), runtime: { phase: "ACTIVE", version: "v2" } });
  assert.equal(await bytes(reader), 'event: handoff\ndata: {"waiting":true}\n\n');
  assert.equal((await reader.read()).done, true);
  await event(unread, "1.1");
  assert.equal(await bytes(unread), 'event: handoff\ndata: {"waiting":true}\n\n');
  assert.equal((await unread.read()).done, true);
  assert.deepEqual([observations, logins], [1, 1]);
  assert.equal((await feed.overview(69)).viewerCount, 0);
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

test("같은 세션을 해지한 뒤 늦게 성공한 조회로 좌석과 권한을 되살리지 않는다", async () => {
  const slow = Promise.withResolvers<AudienceProfile[]>();
  let reads = 0;
  const audience = createAudience(() => 0, async () => ++reads === 1 ? slow.promise : []);
  const first = audience.join(null, async () => sessionA, 0);
  await setImmediate();
  const old = audience.refresh();
  const second = audience.join(null, async () => sessionA, 0);
  await setImmediate();
  await audience.refresh();
  assert.equal(reads, 2);
  assert.equal(audience.count, 0);
  slow.resolve([profiles[0]]);
  await old;
  assert.equal(audience.count, 0);
  assert.equal(audience.sequence, 0);
  for (const tab of [first, second]) {
    assert.equal(tab.key, undefined);
    assert.equal(audience.audienceKey(sessionA, tab.proof), undefined);
    assert.equal(await audience.viewProof(sessionA, tab.proof), undefined);
  }
});

test("현재 조회와 재접속은 단계별 공개 중계표만 전달하고 내부 순환과 미확정 우승을 숨긴다", async t => {
  const feed = fixture(t);
  const opening = planBetting({ raceId: betting.id, opensAt: -60000, bettingEndsAt: 0 });
  const running = planRace(opening, {
    publishedAt: 1000, raceStartsAt: 3000, endTick: 5400, overtimePlaybackRate: 3, racerCount: 8, eliminations: [elimination], impactTicks: [300],
  });
  const complete = planResult(running, { raceEndsAt: 73000, winnerRacerId: "egg" });
  const announcerPlan = structuredClone(complete);
  Object.assign(announcerPlan.cues[0], { rank: secret });
  Object.assign(announcerPlan.cues[0].parts[0], { url: secret });
  const official = { ...finished, winnerRacerId: "egg", entries: entries.map(entry =>
    entry.racerId === "p7" ? { ...entry, racerId: "egg" } : entry) };
  async function check(time: number, race: CurrentRace, sequence: number, cues?: AnnouncerCue[]) {
    // Even if a read carries the final plan, its projection must honor the public time and status.
    feed.set(at(time, { ...race, announcerPlan }));
    const state = await (await feed.current()).json();
    assert.equal(state.sequence, sequence);
    if (cues) assert.deepEqual(state.announcerSchedule, { version: 1, raceId: "r1", cues });
    else assert.ok(!("announcerSchedule" in state));
    assert.doesNotMatch(JSON.stringify(state), /private-marker|rotation|remaining|impactTicks|announcerPlan/);
    if (state.status !== "RESULT") assert.doesNotMatch(JSON.stringify(state), /winner|rankings|intro-|win-|end-/);
    for (let i = 0; i < 2; i++) {
      const reader = (await feed.events(request())).body!.getReader();
      assert.deepEqual(await event(reader, "1." + sequence), state);
      await reader.cancel();
    }
  }
  await check(-1, betting, 1, opening.cues);
  await check(999, published, 2, opening.cues);
  await check(1000, published, 3, running.cues);
  await check(72999, official, 4, running.cues);
  await check(73000, published, 4, running.cues);
  await check(73000, official, 5, complete.cues);
  await check(14000, cancelled, 5);
  await check(88000, official, 6);
});

test("이전 버전, 다른 경기, 알 수 없는 클립과 잘못된 우승 호명은 중계표만 생략한다", () => {
  const original = planBetting({ raceId: betting.id, opensAt: -60000, bettingEndsAt: 0 });
  for (const announcerPlan of [null, { ...original, version: 0 as const }, { ...original, raceId: "r2" },
    ...["https://invalid.example/clip", "win-egg"].map(clipId => {
      const plan = structuredClone(original);
      plan.cues[0].parts[0].clipId = clipId;
      return plan;
    })]) {
    const row = { ...betting, announcerPlan } as CurrentRace;
    assert.deepEqual(raceSnapshot(at(-1, row)), raceSnapshot(at(-1)));
  }
});

for (const [publishedAt, raceStartsAt, times] of [
  [0, 3500, [500, 1500, 2500, 3500]],
  [2720, 6220, [3220, 4220, 5220, 6220]],
] as const) {
  test(`SSE 게시 +${publishedAt}ms부터 다운로드와 3·2·1·GO를 함께 제공한다`, async t => {
    const feed = fixture(t);
    const opening = planBetting({ raceId: betting.id, opensAt: -60000, bettingEndsAt: 0 });
    const running = planRace(opening, {
      publishedAt, raceStartsAt, endTick: 5400, overtimePlaybackRate: 3, racerCount: 8,
      eliminations: [elimination], impactTicks: [],
    });
    feed.set(at(-1, { ...betting, announcerPlan: opening }));
    const reader = (await feed.events(request())).body!.getReader();
    const initial = await event(reader, "1.1");
    const ready = { ...published, publishedAt: new Date(publishedAt), raceStartsAt: new Date(raceStartsAt),
      raceEndsAt: new Date(raceStartsAt + 70000), announcerPlan: running };
    await feed.poll(at(publishedAt, ready));
    const locked = await event(reader, "1.3");
    assert.equal(locked.bettingOpen, false);
    assert.equal(locked.replayUrl, published.replayUrl);
    assert.equal(locked.fallsUrl, published.fallsUrl);
    const cues: AnnouncerCue[] = locked.announcerSchedule.cues;
    assert.deepEqual(cues.slice(0, 2), initial.announcerSchedule.cues.slice(0, 2));
    assert.deepEqual(cues.filter(c => c.kind === "countdown" || c.kind === "raceStart")
      .map(c => [c.at, c.cueIndex, c.parts[0].clipId]), times.map((time, i) => [time, i, "start-2"]));
    await feed.poll(at(raceStartsAt - 1, ready));
    await feed.poll(at(raceStartsAt, ready));
    assert.deepEqual((await event(reader, "1.4")).announcerSchedule, locked.announcerSchedule);
    await reader.cancel();
  });
}

test("세 명 묶음에 두 명 전용 음원이 들어간 표는 공개하지 않는다", () => {
  const eliminations = [120, 130, 140].map((tick, i) => ({ ...elimination, tick, racerId: entries[i].racerId }));
  const opening = planBetting({ raceId: betting.id, opensAt: -60000, bettingEndsAt: 0 });
  const announcerPlan = planRace(opening, {
    publishedAt: 1000, raceStartsAt: 3000, endTick: 5400, overtimePlaybackRate: 3, racerCount: 8, eliminations, impactTicks: [],
  });
  const read = () => raceSnapshot(at(6000, { ...published, eliminations, announcerPlan }));
  assert.ok("announcerSchedule" in read());
  announcerPlan.cues.find(c => c.kind === "group")!.parts[0].clipId = "multi-1";
  assert.ok(!("announcerSchedule" in read()));
});

test("ALL OUT publishes no rank or winner and only confirms a refund after the official finish", async t => {
  const feed = fixture(t);
  const race: CurrentRace = {
    ...finished, winnerRacerId: null, resultReason: "ALL_OUT",
    entries: entries.map(entry => ({ ...entry, finalRank: null, eliminatedAtTick: 5400, eliminatedAtMs: 70_000 })),
    eliminations: entries.map(({ racerId }) => ({ ...elimination, racerId })),
  };
  const running = planRace(planBetting({ raceId: race.id, opensAt: -60_000, bettingEndsAt: 0 }), {
    publishedAt: 1000, raceStartsAt: 3000, endTick: 5400, overtimePlaybackRate: 3, racerCount: 8,
    eliminations: race.eliminations!, impactTicks: [],
  });
  race.announcerPlan = planResult(running, { winnerRacerId: null, raceEndsAt: 73_000, allOutAt: 74_000 });
  feed.set(at(72_999, race));
  const live = (await feed.events(request())).body!.getReader();
  const before = await event(live, "1.4");
  assert.equal(before.status, "RACING");
  assert.doesNotMatch(JSON.stringify(before), /resultReason|ALL_OUT|allOut|all-out-|refund|winner|rankings|finalRank/);
  assert.deepEqual(before, await (await feed.current()).json());
  const sync = createArenaSync();
  assert.throws(() => sync.receive({ ...before, resultReason: "ALL_OUT" }, 0));
  assert.ok(sync.receive(before, 0));
  await feed.poll(at(73_000, race));
  const result = await event(live, "1.5");
  assert.equal(result.status, "RESULT");
  assert.equal(result.resultReason, "ALL_OUT");
  assert.deepEqual(result.announcerSchedule.cues.slice(-2).map((c: AnnouncerCue) => [c.kind, c.at]),
    [["allOut", 74_000], ["refund", 76_400]]);
  assert.ok(!("rotation" in result.announcerSchedule));
  assert.equal(result.refund, "FULL");
  assert.doesNotMatch(JSON.stringify(result), /winner|rankings|finalRank|payout|balanceAfter/);
  assert.ok(sync.receive(result, 1));
  assert.deepEqual(result, await (await feed.current()).json());
  const reconnect = (await feed.events(request())).body!.getReader();
  assert.deepEqual(await event(reconnect, "1.5"), result);
  await Promise.all([live.cancel(), reconnect.cancel()]);
  for (const invalid of [{ rankings: [] }, { winnerRacerId: "p1" }, { eliminations: result.eliminations.slice(1) }]) {
    assert.throws(() => createArenaSync().receive({ ...result, ...invalid }, 0));
  }
});

test("사전 준비 중·완료·실패의 HTTP와 SSE 원문에는 베팅 공개 필드만 있다", async t => {
  const feed = fixture(t);
  const plan = planBetting({ raceId: betting.id, opensAt: -60000, bettingEndsAt: 0 });
  let baseline: string | undefined;
  for (const state of ["running", "verified", "failed"]) {
    const race = {
      ...betting, announcerPlan: plan, privatePreparation: true, preparation: state + "-marker",
      seed: "seed-marker", preparedResult: "result-marker", strongCollisions: "impact-marker",
      replayUrl: "/replay-marker", fallsUrl: "/falls-marker", endTick: 10789, eliminations: [elimination],
    };
    feed.set(at(-1, race));
    const http = await (await feed.current()).text();
    const reader = (await feed.events(request())).body!.getReader();
    const raw = await bytes(reader);
    await reader.cancel();
    for (const body of [http, raw]) {
      assert.doesNotMatch(body, /marker|10789|"(?:seed|attempt|privatePreparation|prepar\w*|replay\w*|falls\w*|strongCollisions|collisions|eliminations|endTick|timing|countdown|raceStart|winner\w*|rankings)"/);
    }
    assert.equal(raw.split("data: ")[1].split("\n")[0], http);
    const json = JSON.parse(http);
    assert.deepEqual(Object.keys(json).sort(), [
      "serverTime", "roundNumber", "raceId", "status", "sequence", "bettingOpen", "roundDate", "dailyRoundNumber", "bettingEndsAt",
      "track", "totalBetPool", "entries", "announcerSchedule",
    ].sort());
    assert.deepEqual(json.announcerSchedule.cues.map((c: AnnouncerCue) => c.kind),
      ["bettingOpen", "tenSecondsLeft", "bettingClosed"]);
    baseline ??= http;
    assert.equal(http, baseline);
  }
});

test("공개 확인 중에는 3만 허용하고 게시 단계에서 같은 키로 이어 간다", async t => {
  const feed = fixture(t);
  const opening = planBetting({ raceId: betting.id, opensAt: -60_000, bettingEndsAt: 0 });
  const row = { ...betting, fixedStart: true, announcerPlan: opening };
  feed.set(at(-1, row));
  const reader = (await feed.events(request())).body!.getReader();
  const initial = await event(reader, "1.1");
  assert.doesNotMatch(JSON.stringify(initial), /fixedStart|countdown|raceStart/);
  await feed.poll(at(0, { ...row, status: "LOCKED" }));
  const pending = await event(reader, "1.2");
  assert.deepEqual(pending, await (await feed.current()).json());
  assert.doesNotMatch(JSON.stringify(pending), /fixedStart|bettingClosed|raceStart|raceEndsAt|replayUrl|fallsUrl|timing|eliminations/);
  const cues: AnnouncerCue[] = pending.announcerSchedule.cues;
  assert.deepEqual(cues.map(c => [c.kind, c.at]), [["bettingOpen", -60_000], ["tenSecondsLeft", -10_000], ["countdown", 1000]]);
  const running = planRace(opening, {
    fixedStart: true, publishedAt: 2000, raceStartsAt: 4000, endTick: 5400, overtimePlaybackRate: 3,
    racerCount: 8, eliminations: [elimination], impactTicks: [],
  });
  const ready = { ...published, fixedStart: true, publishedAt: new Date(2000), raceStartsAt: new Date(4000),
    raceEndsAt: new Date(74_000), announcerPlan: running };
  await feed.poll(at(2000, ready));
  const confirmed = await event(reader, "1.3");
  assert.deepEqual(confirmed.announcerSchedule.cues.slice(0, 3), cues);
  assert.deepEqual(confirmed.announcerSchedule.cues.slice(2, 6).map((c: AnnouncerCue) => [c.cueIndex, c.at]),
    [[0, 1000], [1, 2000], [2, 3000], [3, 4000]]);
  const clock = createArenaSync();
  assert.ok(clock.receive(pending, 0));
  assert.ok(clock.receive(confirmed, 2000));
  assert.equal(clock.receive(pending, 2010), null);
  assert.equal(clock.receive(confirmed, 2011), null);
  await reader.cancel();
});
