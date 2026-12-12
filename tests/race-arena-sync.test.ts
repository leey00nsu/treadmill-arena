import assert from "node:assert/strict";
import { test } from "node:test";
import { createArenaSync, raceStatus, serverTimeAt } from "../src/features/arena-playback/sync";
import type { RaceSnapshot } from "../src/features/race-lifecycle/snapshot";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const waiting = { roundNumber: 42, sequence: 6, status: "WAITING", raceId: null,
  bettingOpen: false, serverTime: iso(0) } satisfies RaceSnapshot;
const betting = { roundNumber: 43, sequence: 1, status: "BETTING", raceId: "r43",
  bettingOpen: true, serverTime: iso(1000), bettingEndsAt: iso(60_000),
  track: getTrackSettings("STANDARD"), entries: [] } satisfies RaceSnapshot;
const locked = { ...betting, sequence: 2, status: "LOCKED", bettingOpen: false, serverTime: iso(60_000) } satisfies RaceSnapshot;
const ready = { ...locked, sequence: 3, serverTime: iso(62_000), raceStartsAt: iso(63_000),
  raceEndsAt: iso(133_000), replayUrl: "/replay.gz", fallsUrl: "/falls.json",
  eliminations: [], timing: raceTiming(5400) } satisfies RaceSnapshot;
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
