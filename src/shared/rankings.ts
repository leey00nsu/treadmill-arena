export const rankingCategories = ["hitRate", "streak", "achievements", "cheers"] as const;
export const rankingPeriods = ["week", "month", "all"] as const;
export const rankingPageSize = 20;
export const minimumDecisions = 10;

export type RankingCategory = typeof rankingCategories[number];
export type RankingPeriod = typeof rankingPeriods[number];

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
