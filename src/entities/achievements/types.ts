import type { Achievement, AchievementCategory } from "./catalog.server";

export type AchievementAction =
  | { action: "feature"; ids: string[] }
  | { action: "claim" }
  | { action: "ack"; id: string; claimToken: string };

export type AchievementItem =
  | { category: "hidden"; locked: true }
  | (Achievement & { current: number; completedAt: string | null; earnedPercent: number });

type Summary = { completed: number; total: number };
type Context = { scope: string; expiresAt: string };
export type AchievementList = Context & {
  items: AchievementItem[];
  overall: Summary;
  categories: Record<AchievementCategory, Summary>;
  featured: string[];
};
export type FeaturedResult = Context & { featured: string[] };
export type ClaimResult = Context & {
  notification: { id: string; claimToken: string; claimExpiresAt: string; achievement: Achievement } | null;
};
export type AckResult = Context & { acknowledged: true };
