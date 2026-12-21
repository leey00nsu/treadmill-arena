import assert from "node:assert/strict";
import { test } from "node:test";
import { compatibleBuild } from "../src/features/arena-playback/runtime-update";
import { createArenaSync, raceStatus, serverTimeAt } from "../src/features/arena-playback/sync";
import type { RaceSnapshot } from "../src/features/race-lifecycle/snapshot";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const waiting = { roundNumber: 42, sequence: 6, status: "WAITING", raceId: null,
  bettingOpen: false, serverTime: iso(0) } satisfies RaceSnapshot;
const betting = { roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 43, sequence: 1, status: "BETTING", raceId: "r43",
  bettingOpen: true, serverTime: iso(1000), bettingEndsAt: iso(60_000),
  track: getTrackSettings("STANDARD", "v2"), totalBetPool: 0, entries: [] } satisfies RaceSnapshot;
const locked = { ...betting, sequence: 2, status: "LOCKED", bettingOpen: false, serverTime: iso(60_000) } satisfies RaceSnapshot;
const ready = { ...locked, sequence: 3, serverTime: iso(62_000), raceStartsAt: iso(63_000),
  raceEndsAt: iso(133_000), replayUrl: "/replay.gz", fallsUrl: "/falls.json",
  eliminations: [], timing: raceTiming(5400, 3) } satisfies RaceSnapshot;
const racing = { ...ready, status: "RACING", sequence: 4, serverTime: iso(63_000) } satisfies RaceSnapshot;
const cancelled = { ...locked, status: "CANCELLED", sequence: 5, serverTime: iso(74_000),
  cancelReason: "PREPARATION_TIMEOUT", cancelledAt: iso(74_000), refund: "FULL" } satisfies RaceSnapshot;

test("기기 시계 ±5분과 다른 단조 기준점에도 GET 중점으로 동일한 서버 시각을 읽는다", t => {
  t.mock.timers.enable({ apis: ["Date"], now: 600_000 });
  for (const skew of [-300_000, 300_000]) {
    t.mock.timers.setTime(600_000 + skew);
    const base = skew > 0 ? 10_000 : 20;
    const clock = createArenaSync();
    const provisional = clock.receive(racing, base + 30)!;
    assert.equal(serverTimeAt(provisional, base + 50), 63_020);
    const measured = clock.receive({ ...racing, serverTime: iso(63_050) }, base + 100, base)!;
    assert.equal(serverTimeAt(measured, base + 100), 63_100);
    assert.equal(serverTimeAt(measured, base + 65_000), 128_000);
    assert.equal(measured.snapshot, racing);
  }
});

test("같은 단계는 시각만 갱신하고, 늦은 표본과 중복 신호를 버리며 보정 중에도 역행하지 않는다", () => {
  const clock = createArenaSync();
  clock.receive(betting, 0);
  const update = { ...betting, bettingEndsAt: iso(99_000), serverTime: iso(1500) };
  const sync = clock.receive(update, 100)!;
  assert.equal(sync.snapshot, betting);
  assert.equal(serverTimeAt(sync, 200), 1600);
  assert.equal(clock.receive(update, 200), null);
  assert.equal(clock.receive(betting, 300, 100), null);
  const measured = clock.receive({ ...betting, serverTime: iso(1600) }, 500, 300)!;
  assert.equal(serverTimeAt(measured, 500), 1900);
  assert.equal(serverTimeAt(measured, 600), 1900);
  assert.equal(serverTimeAt(measured, 800), 2000);
});

test("0.6 → 42.6 → 43.1 뒤의 42.5와 이전 단계가 보낸 늦은 GET을 무시한다", () => {
  const clock = createArenaSync();
  assert.ok(clock.receive({ ...waiting, roundNumber: 0 }, 0));
  assert.ok(clock.receive(waiting, 10));
  assert.ok(clock.receive(betting, 20));
  assert.equal(clock.receive({ ...cancelled, roundNumber: 42, raceId: "r42" }, 30), null);
  assert.ok(clock.receive(locked, 40));
  assert.equal(clock.receive(betting, 50, 20), null);
  assert.ok(clock.receive(ready, 60));
  assert.ok(clock.receive(racing, 70));
  assert.equal(clock.receive(ready, 80), null);
});

test("단절 중에는 추측하지 않고 복귀 후 같은 경기의 새 표본으로 이어 간다", () => {
  const clock = createArenaSync();
  clock.receive(racing, 100);
  clock.pause(200);
  clock.pause(4000);
  assert.equal(clock.receive(locked, 20_000), null);
  const resumed = clock.receive({ ...racing, serverTime: iso(65_000) }, 20_100, 20_000)!;
  assert.equal(serverTimeAt(resumed, 20_100), 65_050);
  clock.pause(20_200);
  const same = clock.receive({ ...racing, serverTime: iso(65_000) }, 20_300)!;
  assert.equal(serverTimeAt(same, 20_300), 65_150);
});

test("마감과 게시 및 종료 경계를 구분하고 공식 결과까지 기다린다", () => {
  assert.equal(raceStatus(betting, 59_999), "베팅 마감까지 1초");
  assert.equal(raceStatus(betting, 60_000), "베팅 마감 · 경기 준비 중");
  assert.equal(raceStatus(locked, 62_500), "베팅 마감 · 경기 준비 중");
  const countdown = { ...ready, serverTime: iso(60_000), raceStartsAt: iso(63_500), raceEndsAt: iso(133_500) };
  assert.equal(raceStatus(countdown, 60_499), "베팅 마감 · 경기 준비 중");
  assert.equal(raceStatus(countdown, 60_500), "출발까지 3초");
  assert.equal(raceStatus(ready, 62_001), "출발까지 1초");
  assert.equal(raceStatus(ready, 63_000), "출발 확인 중");
  assert.equal(raceStatus(racing, 128_000), "경기 진행 중 · 65초");
  assert.equal(raceStatus(racing, 133_000), "결과 확정 대기");
});

test("취소는 공개 문구로만 표시하고 중복·역순 이후 다음 편성을 받는다", () => {
  const clock = createArenaSync();
  clock.receive(locked, 0);
  assert.ok(clock.receive(cancelled, 1000));
  assert.equal(raceStatus(cancelled, 74_000), "경기 취소 · 준비 시간 초과");
  const unknown = createArenaSync().receive({ ...cancelled, cancelReason: "private-error" }, 0)!.snapshot;
  assert.equal(raceStatus(unknown, 74_000), "경기 취소 · 경기 준비 실패");
  assert.equal(clock.receive(cancelled, 1001), null);
  assert.equal(clock.receive(locked, 1002), null);
  assert.ok(clock.receive({ ...waiting, roundNumber: 43, serverTime: iso(89_000) }, 16_000));
  assert.ok(clock.receive({ ...betting, roundNumber: 44, raceId: "r44" }, 17_000));
});

test("잘못된 응답으로 시계나 순서가 오염되지 않는다", () => {
  for (const sample of [waiting, betting, locked, ready, racing, cancelled] satisfies RaceSnapshot[]) {
    assert.equal(createArenaSync().receive(sample, 0)?.snapshot, sample);
  }
  for (const sample of [null, {}, { ...waiting, serverTime: "invalid" }, { ...waiting, roundNumber: -1 },
    { ...ready, sequence: 5 }, { ...betting, entries: [null] }, { ...racing, raceEndsAt: null }]) {
    assert.throws(() => createArenaSync().receive(sample, 0));
  }
});

function pools(a: number, b: number) {
  return {
    raceId: betting.raceId, totalBetPool: a + b,
    entries: [a, b].map((userBetPool, laneIndex) => ({ racerId: "p" + laneIndex, name: "공", laneIndex, userBetPool })),
  };
}

test("집계는 중계 시계와 독립적으로 갱신하고 불완전하거나 역행하는 응답은 무시한다", () => {
  const clock = createArenaSync();
  const read = clock.pool.getSnapshot;
  let calls = 0;
  const unsubscribe = clock.pool.subscribe(() => calls++);
  const initial = { ...betting, ...pools(0, 0), totalBetPool: undefined };
  const first = clock.receive(initial, 0)!;
  assert.equal(read(), null);
  clock.receivePool(pools(0, 0));
  assert.equal(read()?.highest, 0);
  clock.receivePool(pools(5, 0));
  const tie = pools(5, 5);
  clock.receivePool(tie);
  assert.deepEqual([...read()!.amounts.values()], [5, 5]);
  assert.equal(read()?.highest, 5);
  const latest = pools(10, 5);
  clock.receivePool({ ...latest, entries: latest.entries.toReversed() });
  assert.equal(read()?.amounts.get("p0"), 10);
  assert.equal(read()?.highest, 10);
  assert.equal(read()?.total, 15);
  assert.equal(first.snapshot, initial);
  assert.equal(serverTimeAt(first, 300), 1300);
  const saved = read();
  for (const invalid of [
    null, tie, latest, pools(9, 9), pools(16.5, 5), pools(-1, 30), pools(Infinity, 5),
    { ...latest, totalBetPool: 16 }, { ...pools(11, 5), raceId: "r42" },
    { ...pools(11, 5), entries: [null, null] },
    { ...pools(10, 10), entries: [latest.entries[0], latest.entries[0]] },
    { ...pools(20, 0), entries: pools(20, 0).entries.slice(0, 1) },
    { ...pools(11, 5), entries: [pools(11, 5).entries[0], { racerId: "other", userBetPool: 5 }] },
  ]) clock.receivePool(invalid);
  const delayed = clock.receive({ ...betting, ...tie, serverTime: iso(1500) }, 500, 100)!;
  assert.equal(delayed.snapshot, initial);
  assert.equal(read(), saved);
  assert.equal(calls, 4);
  unsubscribe();
  clock.pause(600);
  clock.receivePool(pools(100, 5));
  assert.equal(read(), saved);
  clock.receive({ ...betting, ...pools(11, 5), serverTime: iso(2500) }, 800);
  assert.equal(read()?.total, 16);
  assert.equal(calls, 4);
});

test("마감 전후 늦은 집계와 이전 경기 이벤트를 버리고 취소·편성 시 초기화한다", () => {
  const clock = createArenaSync();
  const read = clock.pool.getSnapshot;
  clock.receive({ ...betting, ...pools(10, 5) }, 0);
  clock.receive({ ...locked, ...pools(10, 6) }, 1000);
  clock.receivePool(pools(100, 6));
  assert.equal(clock.receive({ ...betting, ...pools(200, 6) }, 2000), null);
  assert.equal(read()?.total, 16);
  clock.receivePool({ ...pools(11, 6), status: "LOCKED" });
  assert.equal(read()?.total, 17);
  clock.receive(cancelled, 3000);
  assert.equal(read(), null);
  clock.receivePool(pools(10, 6));
  assert.equal(read(), null);
  clock.receive({ ...betting, ...pools(0, 0), roundNumber: 44, raceId: "r44" }, 4000);
  clock.receivePool(pools(20, 6));
  assert.equal(read()?.total, 0);
  assert.equal(read()?.highest, 0);
  clock.receive({ ...betting, ...pools(3, 0), roundNumber: 45, raceId: "r45" }, 5000);
  assert.equal(read()?.total, 3);
  clock.receive({ ...waiting, roundNumber: 45 }, 6000);
  assert.equal(read(), null);
});

test("지표는 시계와 베팅 풀을 유지하고 단절과 경기 변경 때 초기화한다", () => {
  const clock = createArenaSync();
  const sync = clock.receive(betting, 0)!;
  let poolChanges = 0;
  let updates = 0;
  clock.pool.subscribe(() => poolChanges++);
  clock.metrics.subscribe(() => updates++);
  const counts = { raceId: betting.raceId, viewerCount: 2, participantCount: 1 };
  clock.receiveMetrics(counts);
  clock.receiveMetrics({ ...counts, viewerCount: 1 });
  for (const patch of [{ viewerCount: 1 }, { viewerCount: -1 }, { participantCount: -1 },
    { participantCount: 0 }, { viewerCount: 1.2 }, { raceId: "r42" }]) {
    clock.receiveMetrics({ ...counts, ...patch });
  }
  assert.equal(updates, 2);
  assert.deepEqual(clock.metrics.getSnapshot(), { ...counts, viewerCount: 1 });
  assert.equal(poolChanges, 0);
  assert.equal(clock.receive(betting, 100), null);
  assert.equal(serverTimeAt(sync, 400), 1400);
  clock.pause(400);
  clock.receiveMetrics(counts);
  assert.equal(clock.metrics.getSnapshot(), null);
  clock.receive(betting, 500);
  assert.equal(clock.metrics.getSnapshot(), null);
  clock.receiveMetrics(counts);
  assert.deepEqual(clock.metrics.getSnapshot(), counts);
  clock.receive({ ...betting, raceId: "r44", roundNumber: 44 }, 600);
  clock.receiveMetrics(counts);
  assert.equal(clock.metrics.getSnapshot(), null);
  clock.receiveMetrics({ ...counts, raceId: "r44", participantCount: 0 });
  assert.equal(clock.metrics.getSnapshot()?.participantCount, 0);
});

test("컨테이너만 바뀐 경우 direct 소스와 빌드 식별자를 모두 확인한다", () => {
  for (const length of [40, 64]) {
    const version = "direct." + "a".repeat(length) + ".12345678-1234-4123-8123-123456789000";
    const page = { version, buildId: "A" };
    const next = { ...page, version: version.slice(0, -1) + "1" };
    assert.ok(compatibleBuild(page, next));
    assert.ok(compatibleBuild({ version }, { version }));
    assert.ok(!compatibleBuild(page, { ...next, buildId: "B" }));
    assert.ok(!compatibleBuild(page, { version: next.version }));
    assert.ok(!compatibleBuild({ version }, next));
    assert.ok(!compatibleBuild(page, { ...next, version: next.version.replace(".a", ".b") }));
    assert.ok(!compatibleBuild(page, { ...next, version: next.version + "0" }));
    assert.ok(!compatibleBuild({ version: "v1", buildId: "A" }, { version: "v2", buildId: "A" }));
  }
});

test("기존 편성과 새 편성만 받으며 혼합 설정이나 모르는 버전은 반영하지 않는다", () => {
  const clock = createArenaSync();
  const previous = getTrackSettings("BRAWL", "legacy");
  const current = getTrackSettings("BRAWL");
  assert.ok(clock.receive({ ...betting, track: previous }, 0));
  for (const track of [
    { ...previous, widthMeters: current.widthMeters },
    { ...current, widthMeters: previous.widthMeters },
    { ...current, version: 4 },
  ]) {
    assert.throws(() => clock.receive({ ...racing, track }, 1), /Invalid race track settings/);
  }
  assert.ok(clock.receive({ ...racing, track: previous }, 2));
  assert.ok(clock.receive({ ...betting, roundNumber: 44, raceId: "r44", track: current }, 3));
});

test("같은 종료 틱도 편성 버전과 관전 길이·배율이 모두 맞아야 한다", () => {
  const current = { ...racing, track: getTrackSettings("STANDARD"), timing: raceTiming(5400, 2), raceEndsAt: iso(138_000) };
  for (const item of [racing, current]) assert.ok(createArenaSync().receive(item, 0));
  for (const item of [
    { ...current, timing: racing.timing },
    { ...racing, timing: current.timing },
    { ...current, raceEndsAt: racing.raceEndsAt },
    { ...current, timing: { ...current.timing, endTick: 10801 } },
  ]) assert.throws(() => createArenaSync().receive(item, 0));
});

test("재접속 시 683 → 1을 수용하고 늦은 2548 응답이 새 리플레이를 덮지 않는다", () => {
  const clock = createArenaSync();
  const old = { ...racing, roundNumber: 2548, dailyRoundNumber: 683, roundDate: "2026-12-20",
    raceId: "00000000-0000-4000-8000-000000002548", replayUrl: "/old/replay.gz" };
  const next = { roundNumber: 2549, roundDate: "2026-12-21", dailyRoundNumber: 1,
    raceId: "00000000-0000-4000-8000-000000002549" };
  assert.ok(clock.receive(old, 0));
  clock.pause(10);
  assert.ok(clock.receive({ ...betting, ...next }, 20));
  assert.ok(clock.receive({ ...racing, ...next, replayUrl: "/new/replay.gz" }, 30));
  assert.equal(clock.receive({ ...old, serverTime: iso(99_000) }, 40, 5), null);
  const restored = clock.receive({ ...racing, ...next, serverTime: iso(100_000) }, 50)!.snapshot;
  assert.equal(restored.status, "RACING");
  assert.deepEqual([restored.raceId, restored.replayUrl, restored.dailyRoundNumber], [next.raceId, "/new/replay.gz", 1]);
});
