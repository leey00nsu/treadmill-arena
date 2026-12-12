import "server-only";

// Korea observes UTC+09:00 year-round. Use UTC accessors so the host zone never enters the calculation.
const KST_OFFSET = 9 * 60 * 60 * 1000;

function koreanDate(time: Date) {
  return new Date(time.getTime() + KST_OFFSET).toISOString().slice(0, 10);
}

export function dailyStatus(now: Date, lastDailyClaimAt: Date | null) {
  const date = koreanDate(now);
  const midnight = new Date(now.getTime() + KST_OFFSET);
  midnight.setUTCHours(24, 0, 0, 0);
  return {
    serverNow: now.toISOString(),
    date,
    nextMidnight: new Date(midnight.getTime() - KST_OFFSET).toISOString(),
    claimedToday: lastDailyClaimAt !== null && koreanDate(lastDailyClaimAt) === date,
  };
}
