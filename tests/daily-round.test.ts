import assert from "node:assert/strict";
import { test } from "node:test";
import { canSendTicket, ticketLabel, type Ticket } from "../src/features/arena-playback/bet-ticket";
import { formatDailyRound } from "../src/shared/daily-round";

const december = { roundDate: "2026-12-31", dailyRoundNumber: 683 };
const january = { roundDate: "2027-01-01", dailyRoundNumber: 1 };

test("거래 내역은 한국 기준일과 다른 해에만 연도를 붙이고 관리자는 항상 연도를 표시한다", () => {
  assert.equal(formatDailyRound(december, "2026-12-31"), "12.31 #683");
  assert.equal(formatDailyRound(december, "2027-01-01"), "2026.12.31 #683");
  assert.equal(formatDailyRound(january, "2027-01-01"), "01.01 #1");
  assert.equal(formatDailyRound(january), "2027.01.01 #1");
  assert.equal(formatDailyRound({ roundDate: null, dailyRoundNumber: null }), "");
});

test("미확인 요청은 같은 경기에서만 현재 번호를 쓰며 구형 누적 번호로 새 경기에 재전송하지 않는다", () => {
  const legacy: Ticket = {
    scope: "one", round: 2548, name: "컵",
    body: { raceId: "old", racerId: "cup", amount: 5, expectedBet: 0, requestId: "key" },
  };
  const current = { ...january, raceId: "new", bettingOpen: true, status: "BETTING", bettingEndsAt: "2027-01-01T00:01:00Z" };
  const account = { scope: "one", currentRaceId: "new", currentBet: null, expiresAt: "2027-01-01T01:00:00Z" };
  assert.equal(ticketLabel(legacy, current), "이전 베팅 요청");
  assert.equal(ticketLabel(legacy, { ...december, raceId: "old" }), "#683");
  assert.equal(ticketLabel({ ...legacy, display: december }, current, january.roundDate), "이전 경기 2026.12.31 #683");
  for (const ticket of [legacy, { ...legacy, display: december }]) {
    assert.equal(canSendTicket(ticket, account, current, Date.parse("2027-01-01T00:00:00Z"),
      { ticket, openRaceId: "new" }), false);
  }
});
