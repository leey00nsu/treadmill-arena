export const rankingCategories = ["hitRate", "streak", "achievements", "cheers", "points"] as const;
export const rankingPeriods = ["week", "month", "all"] as const;
export const rankingPageSize = 20;
export const minimumDecisions = 10;

export const visibilityFields = ["rankingsPublic", "bettingProfitPublic", "holdingsPublic"] as const;
export type VisibilityField = typeof visibilityFields[number];
export type RankingVisibility = Record<VisibilityField, boolean>;

export type RankingCategory = typeof rankingCategories[number];
export type RankingPeriod = typeof rankingPeriods[number];

export function rankingPeriodEnd({ period, startsAt }: Pick<Rankings, "period" | "startsAt">) {
  if (!startsAt || period === "all") return null;
  const start = Date.parse(startsAt);
  if (period === "week") return start + 7 * 86_400_000;
  const offset = 9 * 3_600_000;
  const kst = new Date(start + offset);
  return Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth() + 1, 1) - offset;
}

type RankingRecord = {
  nickname: string;
  avatar: string;
  title?: string;
  // Only hitRate includes the two counts. Its score is a fraction, as on the profile.
  wins?: number;
  losses?: number;
};

export type RankingEntry = RankingRecord & { rank: number; score: number };
export type MyRanking = RankingRecord & {
  status: "private" | "empty" | "unranked" | "ranked";
  score: number | null;
  rank: number | null;
  position: number | null;
  remaining: number;
};

export type Rankings = {
  category: RankingCategory;
  period: RankingPeriod;
  page: number;
  pageSize: number;
  asOf: string;
  startsAt: string | null;
  version: string;
  total: number;
  items: RankingEntry[];
  me: MyRanking | null;
};
