// roundDate is already a Korean calendar date. Parsing it as a local instant
// would change the displayed day in browsers west of UTC.
export type DailyRound = { roundDate: string; dailyRoundNumber: number };

export function isDailyRound(value: Partial<DailyRound>): value is DailyRound {
  const { roundDate, dailyRoundNumber } = value;
  return typeof roundDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(roundDate) &&
    Number.isFinite(Date.parse(roundDate)) && new Date(roundDate).toISOString().startsWith(roundDate) &&
    typeof dailyRoundNumber === "number" && Number.isSafeInteger(dailyRoundNumber) && dailyRoundNumber > 0;
}

// Personal histories supply the game clock's KST date. Admin records always include the year.
export function formatDailyRound({ roundDate, dailyRoundNumber }: {
  roundDate?: string | null; dailyRoundNumber?: number | null;
}, today?: string) {
  if (!roundDate || !dailyRoundNumber) return "";
  const date = today?.slice(0, 4) === roundDate.slice(0, 4) ? roundDate.slice(5) : roundDate;
  return date.replaceAll("-", ".") + " #" + dailyRoundNumber;
}
