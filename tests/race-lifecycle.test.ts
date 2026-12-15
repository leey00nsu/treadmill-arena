import assert from "node:assert/strict";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { storedVersion } from "../src/entities/racer/seed";
import { planBetting, planRace, planResult } from "../src/shared/announcer/planner";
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
      { kind: "publish", startsAt: new Date(end + 1000) });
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
    { kind: "publish", startsAt: new Date(3000) });
  assert.deepEqual(nextTransition(locked(second), 200, { ...second, success: false }),
    { kind: "cancel", reason: "PREPARATION_FAILED" });
  for (const success of [true, false]) {
    assert.deepEqual(nextTransition(locked(second), 200, { ...first, success }), wait);
    assert.deepEqual(nextTransition(locked(second), 4001, { ...first, success }), wait);
    assert.deepEqual(nextTransition(published, 200, { ...first, success }), wait);
  }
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
  assert.deepEqual(running.cues.slice(3, 6).map(cue => [cue.kind, cue.at]), [
    ["raceStart", 7000], ["impact", 11000], ["elimination", 17000],
  ]);
  assert.doesNotMatch(JSON.stringify(running), /countdown|winner|win-/);
  const restored = JSON.parse(JSON.stringify(running));
  assert.deepEqual(planRace(restored, input), running);
  assert.deepEqual(planResult(restored, { raceEndsAt: 27000, winnerRacerId: null }), running);
  const outcome = { raceEndsAt: 27000, winnerRacerId: "brick" };
  const result = planResult(restored, outcome);
  assert.equal(result.cues.length, running.cues.length + 1);
  assert.equal(result.cues.at(-1)?.at, 27000);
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
