import assert from "node:assert/strict";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { storedVersion } from "../src/entities/racer/seed";
import { planBetting, planRace, planResult } from "../src/shared/announcer/planner";
import { raceSnapshot, type CurrentRace } from "../src/features/race-lifecycle/snapshot";
import { getTrackSettings } from "../src/shared/replay/track";
import { nextTransition, type Attempt, type RaceState } from "../src/features/race-lifecycle/transition";

const betting: RaceState = {
  id: "current", status: "BETTING", bettingEndsAt: new Date(0), attempt: 0, attemptExpiresAt: null,
  raceStartsAt: null, raceEndsAt: null, finishedAt: null, cancelledAt: null,
};
const first: Attempt = { raceId: betting.id, attempt: 1, expiresAt: new Date(4000) };
const second: Attempt = { raceId: betting.id, attempt: 2, expiresAt: new Date(14_000) };
const locked = (lease: Attempt): RaceState => ({
  ...betting, status: "LOCKED", attempt: lease.attempt, attemptExpiresAt: lease.expiresAt,
});
const published: RaceState = { ...locked(first), raceStartsAt: new Date(3000), raceEndsAt: new Date(43_167) };
const wait = { kind: "wait" };
const timeout = { kind: "cancel", reason: "PREPARATION_TIMEOUT" };
const retry = { kind: "claim", attempt: 2, expiresAt: second.expiresAt };

test("betting closes at T and a late first poll cannot reopen an expired window", () => {
  assert.deepEqual(nextTransition(undefined, 0), { kind: "schedule" });
  assert.deepEqual(nextTransition(betting, -1), wait);
  assert.deepEqual(nextTransition(betting, 0), { kind: "claim", attempt: 1, expiresAt: first.expiresAt });
  assert.deepEqual(nextTransition(betting, 3999), { kind: "claim", attempt: 1, expiresAt: first.expiresAt });
  for (const now of [4000, 4001, 13_999]) assert.deepEqual(nextTransition(betting, now), retry);
  for (const now of [14_000, 14_001, 86_400_000]) assert.deepEqual(nextTransition(betting, now), timeout);
});

test("a claimed lease accepts its deadline, never a later response or a duplicate claim", () => {
  for (const lease of [first, second]) {
    const race = locked(lease);
    const end = lease.expiresAt.getTime();
    assert.deepEqual(nextTransition(race, end - 1), wait);
    assert.deepEqual(nextTransition(race, end), wait);
    assert.deepEqual(nextTransition(race, end, { ...lease, success: true }),
      { kind: "publish", publishedAt: end, startsAt: new Date(end + 3500) });
    for (const success of [true, false]) {
      assert.deepEqual(nextTransition(race, end + 1, { ...lease, success }), wait);
      assert.deepEqual(nextTransition(race, end, { ...lease, raceId: "other", success }), wait);
      assert.deepEqual(nextTransition(race, end, { ...lease, expiresAt: new Date(end + 1), success }), wait);
    }
    assert.deepEqual(nextTransition(race, end + 1), lease === first ? retry : timeout);
  }
});

test("a first failure grants one immediate retry and retires the original response", () => {
  assert.deepEqual(nextTransition(locked(first), 100, { ...first, success: false }), retry);
  assert.deepEqual(nextTransition(locked(second), 200, { ...second, success: true }),
    { kind: "publish", publishedAt: 200, startsAt: new Date(3700) });
  assert.deepEqual(nextTransition(locked(second), 200, { ...second, success: false }),
    { kind: "cancel", reason: "PREPARATION_FAILED" });
  for (const success of [true, false]) {
    assert.deepEqual(nextTransition(locked(second), 200, { ...first, success }), wait);
    assert.deepEqual(nextTransition(locked(second), 4001, { ...first, success }), wait);
    assert.deepEqual(nextTransition(published, 200, { ...first, success }), wait);
  }
});

test("게시 채택 시각을 한 번 올림한 뒤 3.5초를 확보하고 이전 응답은 무시한다", () => {
  for (const [lease, now, publishedAt, start] of [
    [first, 0, 0, 3500], [first, 2719.01, 2720, 6220], [first, 2720, 2720, 6220],
    [first, 4000, 4000, 7500], [second, 4001, 4001, 7501], [second, 14000, 14000, 17500],
  ] as const) {
    const response = { ...lease, success: true };
    const race = locked(lease);
    const startsAt = new Date(start);
    assert.deepEqual(nextTransition(race, now, response), { kind: "publish", publishedAt, startsAt });
    const saved = { ...race, raceStartsAt: startsAt, raceEndsAt: new Date(start + 120_000) };
    assert.deepEqual(nextTransition(saved, now, response), wait);
    assert.deepEqual(nextTransition(saved, start - 1), wait);
    assert.deepEqual(nextTransition(saved, start), { kind: "start" });
    assert.deepEqual(nextTransition(saved, start + 120_000), { kind: "finish", scheduleNext: false });
  }
  assert.deepEqual(nextTransition(locked(first), -1, { ...first, success: true }), wait);
});

test("a reservation survives restarts through start, end and an outage beyond the display window", () => {
  assert.deepEqual(nextTransition(published, 2999), wait);
  assert.deepEqual(nextTransition(published, 3000), { kind: "start" });
  const racing: RaceState = { ...published, status: "RACING" };
  assert.deepEqual(nextTransition(racing, 43_166), wait);
  assert.deepEqual(nextTransition(racing, 43_167), { kind: "finish", scheduleNext: false });
  assert.deepEqual(nextTransition(published, 58_166), { kind: "finish", scheduleNext: false });
  assert.deepEqual(nextTransition(published, 58_167), { kind: "finish", scheduleNext: true });
  assert.deepEqual(nextTransition(racing, 86_400_000), { kind: "finish", scheduleNext: true });
});

test("completion and cancellation are terminal, with one new round due after 15 seconds", () => {
  const races: RaceState[] = [
    { ...published, status: "FINISHED", finishedAt: published.raceEndsAt },
    { ...locked(second), status: "CANCELLED", cancelledAt: new Date(1000) },
  ];
  for (const race of races) {
    const end = (race.finishedAt ?? race.cancelledAt)!.getTime();
    assert.deepEqual(nextTransition(race, end), wait);
    assert.deepEqual(nextTransition(race, end + 14_999), wait);
    assert.deepEqual(nextTransition(race, end + 15_000), { kind: "schedule" });
    for (const success of [true, false]) {
      assert.deepEqual(nextTransition(race, end, { ...second, success }), wait);
      assert.deepEqual(nextTransition(race, end + 15_000, { ...first, success }), wait);
    }
  }
});

test("중계표는 채택한 출발 시각을 따르고 재시작 후 공식 결과에서만 한 번 더 확장된다", () => {
  const opening = planBetting({ raceId: betting.id, opensAt: -60_000, bettingEndsAt: 0 });
  const accepted = nextTransition(locked(second), 6000, { ...second, success: true });
  assert.equal(accepted.kind, "publish");
  const input = {
    publishedAt: 6000, raceStartsAt: +accepted.startsAt, endTick: 1200, overtimePlaybackRate: 2, racerCount: 8,
    eliminations: [{ racerId: "egg", tick: 600 }], impactTicks: [240],
  };
  const running = planRace(opening, input);
  assert.deepEqual(running.cues.slice(0, 3), opening.cues);
  assert.deepEqual(running.cues.slice(3, 9).map(cue => [cue.kind, cue.at]), [
    ["countdown", 6500], ["countdown", 7500], ["countdown", 8500],
    ["raceStart", 9500], ["impact", 13500], ["elimination", 19500],
  ]);
  assert.doesNotMatch(JSON.stringify(running), /winner|win-/);
  const restored = JSON.parse(JSON.stringify(running));
  assert.deepEqual(planRace(restored, input), running);
  assert.deepEqual(planResult(restored, { raceEndsAt: 29500, winnerRacerId: null }), running);
  const outcome = { raceEndsAt: 29500, winnerRacerId: "brick" };
  const result = planResult(restored, outcome);
  assert.equal(result.cues.length, running.cues.length + 1);
  assert.equal(result.cues.at(-1)?.at, 29500);
  assert.equal(result.cues.at(-1)?.parts[1].clipId, "win-brick");
  assert.deepEqual(planResult(JSON.parse(JSON.stringify(result)), outcome), result);
});

test("편성 전 기존 기본 행은 ID·이름·제작자와 두 파일의 세대가 모두 확인되어야 한다", () => {
  const [seed] = getBaseRacerSeedRows();
  const row = { ...seed, totalWins: 4, totalRaces: 10, priorityQueue: true };
  assert.equal(storedVersion(row, seed), "arcade-v2");
  const old = { ...row, glbUrl: "/props/base/cola-can.glb", thumbnailUrl: "/racers/base/cola-can.png" };
  assert.equal(storedVersion(old, seed), "base");
  for (const bad of [
    { id: "other" }, { name: "다른 캔" }, { normalizedName: "다른 캔" }, { creatorId: "owner" },
    { status: "FAILED" as const }, { thumbnailUrl: old.thumbnailUrl }, { glbUrl: "/racers/arcade-v2/egg.glb" },
    { glbUrl: "https://cdn.example/racers/arcade-v2/cola-can.glb" },
  ]) assert.throws(() => storedVersion({ ...row, ...bad }, seed), /collision|Unknown asset paths/);
});

test("신규 경기의 두 게시 권한은 절대 기한을 공유하며 재시작만으로 갱신되지 않는다", () => {
  const race = { ...betting, privatePreparation: true };
  assert.deepEqual(nextTransition(race, -1), wait);
  assert.deepEqual(nextTransition(race, 2000), timeout);
  const expiresAt = new Date(2000);
  assert.deepEqual(nextTransition(race, 0), { kind: "claim", attempt: 1, expiresAt });
  for (const attempt of [1, 2] as const) {
    const lease = { raceId: race.id, attempt, expiresAt };
    const claimed = { ...locked(lease), privatePreparation: true };
    const response = { ...lease, success: true };
    for (const [publishedAt, start] of [[0, 3500], [200, 3700], [2000, 5500]]) {
      assert.deepEqual(nextTransition(claimed, publishedAt), wait);
      assert.deepEqual(nextTransition(claimed, publishedAt, response),
        { kind: "publish", publishedAt, startsAt: new Date(start) });
    }
    assert.deepEqual(nextTransition(claimed, 2001, response), wait);
    assert.deepEqual(nextTransition(claimed, 2001), timeout);
    assert.deepEqual(nextTransition(claimed, 1999, { ...lease, success: false }), attempt === 1
      ? { kind: "claim", attempt: 2, expiresAt } : { kind: "cancel", reason: "PREPARATION_FAILED" });
  }
});

test("고정 출발은 게시와 재게시 모두 마감 기준 4초이고 2초를 넘긴 응답은 무효다", () => {
  for (const attempt of [1, 2] as const) {
    const lease = { raceId: betting.id, attempt, expiresAt: new Date(62_000) };
    const race = { ...locked(lease), bettingEndsAt: new Date(60_000), privatePreparation: true, fixedStart: true };
    const response = { ...lease, success: true };
    for (const delay of [0, 200, 1000, 1500, 1999.01, 2000]) {
      assert.deepEqual(nextTransition(race, 60_000 + delay, response), {
        kind: "publish", publishedAt: 60_000 + Math.ceil(delay), startsAt: new Date(64_000),
      });
    }
    for (const time of [59_999, 62_000.01, 62_001]) assert.deepEqual(nextTransition(race, time, response), wait);
    assert.deepEqual(nextTransition(race, 62_001), timeout);
    const saved = { ...race, raceStartsAt: new Date(64_000), raceEndsAt: new Date(124_000) };
    assert.deepEqual(nextTransition(saved, 62_000, response), wait);
    assert.deepEqual(nextTransition(saved, 63_999), wait);
    assert.deepEqual(nextTransition(saved, 64_000), { kind: "start" });
    assert.deepEqual(nextTransition(saved, 124_000), { kind: "finish", scheduleNext: false });
  }
});

test("개시일과 일일 번호는 자정 후 취소까지 공개하고 대기 중에는 생략한다", () => {
  const midnight = Date.parse("2026-12-20T15:00:00Z");
  const race: CurrentRace = {
    id: "open", roundNumber: 2548, roundDate: "2026-12-20", dailyRoundNumber: 683,
    status: "BETTING", bettingEndsAt: new Date(midnight + 30_000), trackConfig: getTrackSettings("STANDARD", "v2"),
    participantCount: 0, totalBetPool: 0, entries: [], publishedAt: null, raceStartsAt: null, raceEndsAt: null,
    replayUrl: null, fallsUrl: null, endTick: null, eliminations: null, finishedAt: null, winnerRacerId: null,
    cancelledAt: null, cancelReason: null,
  };
  const cancelled: CurrentRace = {
    ...race, status: "CANCELLED", cancelledAt: new Date(midnight + 31_000), cancelReason: "PREPARATION_FAILED",
  };
  for (const row of [race, cancelled]) {
    const state = raceSnapshot({ race: row, serverTime: row.cancelledAt ?? new Date(midnight) });
    assert.equal(state.status, row.status);
    assert.deepEqual([state.roundNumber, state.roundDate, state.dailyRoundNumber], [2548, "2026-12-20", 683]);
  }
  for (const row of [null, cancelled]) {
    const state = raceSnapshot({ race: row, serverTime: new Date(midnight + 46_000) });
    assert.equal(state.status, "WAITING");
    assert.equal(state.roundNumber, row ? 2548 : 0);
    assert.ok(!("dailyRoundNumber" in state) && !("roundDate" in state));
  }
});
