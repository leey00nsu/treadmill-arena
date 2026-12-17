import assert from "node:assert/strict";
import { test } from "node:test";
import { nicknameChange, nextChangeAt } from "../src/entities/player-profile/policy";
import { rankingQuery } from "../src/entities/rankings/query";
import { deadlineDelay, syncGameTime, watchGameDeadline } from "../src/shared/game-deadline";
import { rankingPeriodEnd } from "../src/shared/rankings";

test("KST 일요일 월말 직후 주간과 월간 랭킹이 함께 바뀌고 이전 페이지는 만료된다", () => {
  const midnight = Date.parse("2027-02-01T00:00:00+09:00");
  for (const period of ["week", "month", "all"]) {
    const params = new URLSearchParams({ period });
    const before = rankingQuery(params, midnight - 1);
    const after = rankingQuery(params, midnight);
    assert.ok(before && before !== "changed" && after && after !== "changed");
    assert.equal(rankingPeriodEnd(before), period === "all" ? null : midnight);
    assert.equal(after.startsAt, period === "all" ? null : "2027-01-31T15:00:00.000Z");
    params.set("version", "a".repeat(64));
    params.set("asOf", before.asOf);
    params.set("page", "2");
    assert.equal(rankingQuery(params, midnight) === "changed", period !== "all");
  }
});

test("게임 시각 168시간 경계에서 닉네임 판정과 정지·배속 중 표시가 일치한다", () => {
  const profile = { nickname: "first", changedAt: new Date("2027-01-31T14:59:59.999Z") };
  const end = Date.parse("2027-02-07T14:59:59.999Z");
  assert.equal(nextChangeAt(profile.changedAt)?.getTime(), end);
  assert.equal(nicknameChange(profile, "second", new Date(end - 1)), "cooldown");
  assert.equal(deadlineDelay(end, end - 1, 0), Infinity);
  assert.equal(deadlineDelay(end, end - 101, 2), 51);
  assert.equal(deadlineDelay(end, end, 0), 0);
  assert.equal(nicknameChange(profile, "second", new Date(end)), "allowed");
});

test("정지 중 자정 이동은 늦은 표본과 반복 조회에도 한 번만 알린다", () => {
  const end = Date.parse("2027-02-01T00:00:00+09:00");
  syncGameTime(end - 1, { rate: 0, sampleMs: 1000 });
  let reads = 0;
  const stop = watchGameDeadline(end, () => reads++);
  syncGameTime(end + 1, { rate: 1, sampleMs: 999 });
  syncGameTime(end - 1, { rate: 0, sampleMs: 2000 });
  assert.equal(reads, 0);
  syncGameTime(end, { rate: 0, sampleMs: 3000 });
  syncGameTime(end, { rate: 0, sampleMs: 4000 });
  assert.equal(reads, 1);
  stop();
});
