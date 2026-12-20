import { rankingCategories, rankingPeriods, type Rankings, type RankingPeriod } from "@/shared/rankings";

export type RankingQuery = Pick<Rankings, "category" | "period" | "page" | "asOf" | "startsAt"> & { version?: string };

function start(period: RankingPeriod, ms: number) {
  if (period === "all") return null;
  const offset = 9 * 60 * 60 * 1000;
  const kst = new Date(ms + offset);
  kst.setUTCHours(0, 0, 0, 0);
  kst.setUTCDate(period === "week" ? kst.getUTCDate() - (kst.getUTCDay() + 6) % 7 : 1);
  return new Date(kst.getTime() - offset).toISOString();
}

export function rankingQuery(params: URLSearchParams, now: number): RankingQuery | "changed" | undefined {
  for (const key of params.keys()) {
    if (!["category", "period", "page", "asOf", "version"].includes(key) || params.getAll(key).length !== 1) return;
  }
  const category = rankingCategories.find(value => value === (params.get("category") ?? "hitRate"));
  const period = rankingPeriods.find(value => value === (params.get("period") ?? "week"));
  const rawPage = params.get("page") ?? "1";
  if (!category || !period || !/^[1-9]\d{0,8}$/.test(rawPage)) return;
  const page = Number(rawPage);
  const asOf = params.get("asOf") ?? new Date(now).toISOString();
  const version = params.get("version") ?? undefined;
  if (version !== undefined || params.has("asOf") || page > 1) {
    if (!params.has("asOf") || !version || !/^[a-f0-9]{64}$/.test(version)) return;
    const ms = Date.parse(asOf);
    if (!Number.isFinite(ms) || ms < 0 || ms > now || new Date(ms).toISOString() !== asOf) return;
    if (start(period, ms) !== start(period, now)) return "changed";
  }
  // Holdings have no historical wallet. Compare the live public rows on every page.
  const live = category === "points" && period === "all";
  return { category, period, page, asOf: live ? new Date(now).toISOString() : asOf, startsAt: start(period, now), version };
}
