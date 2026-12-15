import assert from "node:assert/strict";
import test from "node:test";
import { acceptedAmount, type Ticket } from "../src/features/arena-playback/bet-ticket";
import { hitRate, nextBetRecord, settleBet } from "../src/entities/betting/rules";

const empty = { betWins: 0, betLosses: 0, currentStreak: 0, maxWinStreak: 0 };

test("10P pays fixed amounts including principal for each finishing rank", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(rank => settleBet(10, rank)), [
    { status: "WON", payout: 30, net: 20 },
    { status: "WON", payout: 20, net: 10 },
    { status: "WON", payout: 15, net: 5 },
    { status: "DRAW", payout: 10, net: 0 },
    { status: "LOST", payout: 0, net: -10 },
  ]);
  for (const rank of [6, 7, 8, 9, 10]) assert.equal(settleBet(10, rank).payout, 0);
});

test("third place rounds down once on the aggregate and only positive net counts as a win", () => {
  const draw = settleBet(1, 3);
  assert.deepEqual(draw, { status: "DRAW", payout: 1, net: 0 });
  assert.equal(hitRate(nextBetRecord(empty, draw.status)), null);
  const combined = settleBet(1 + 1, 3);
  assert.deepEqual(combined, { status: "WON", payout: 3, net: 1 });
  assert.equal(nextBetRecord(empty, combined.status).betWins, 1);
  assert.deepEqual(settleBet(5, 3), { status: "WON", payout: 7, net: 2 });
});

test("draw and refund preserve the streak and stay outside the hit rate", () => {
  assert.deepEqual(settleBet(5 + 10, "ALL_OUT"), { status: "REFUNDED", payout: 15, net: 0 });
  const refund = settleBet(10, "CANCELLED");
  assert.deepEqual(refund, { status: "REFUNDED", payout: 10, net: 0 });
  let record = nextBetRecord(nextBetRecord(empty, "WON"), "WON");
  const twoWins = { betWins: 2, betLosses: 0, currentStreak: 2, maxWinStreak: 2 };
  assert.deepEqual(record, twoWins);
  record = nextBetRecord(record, "DRAW");
  assert.deepEqual(record, twoWins);
  record = nextBetRecord(record, refund.status);
  assert.deepEqual(record, twoWins);
  record = nextBetRecord(record, "LOST");
  assert.deepEqual(record, { betWins: 2, betLosses: 1, currentStreak: -1, maxWinStreak: 2 });
  assert.equal(hitRate(record), 2 / 3);
  record = nextBetRecord(record, "LOST");
  assert.equal(record.currentStreak, -2);
  assert.equal(nextBetRecord(record, "WON").currentStreak, 1);
});

test("only the original ALL-IN receipt resolves the ticket", () => {
  const ticket: Ticket = {
    scope: "same-login", round: 42, name: "컵라면",
    body: { raceId: "race", racerId: "cup", amount: "ALL-IN", displayedPoints: 23, expectedBet: 5, requestId: "key" },
  };
  const receipt = { raceId: "race", racerId: "cup", amount: 23, allIn: true, requestId: "key" };
  assert.equal(acceptedAmount(ticket, { scope: ticket.scope, receipt }), 23);
  assert.throws(() => acceptedAmount(ticket, { scope: "other", receipt }));
  for (const change of [{ raceId: "next" }, { racerId: "egg" }, { amount: 22 }, { allIn: false }, { requestId: "late" }]) {
    assert.throws(() => acceptedAmount(ticket, { scope: ticket.scope, receipt: { ...receipt, ...change } }));
  }
});
