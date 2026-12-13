import type { AchievementItem, AchievementList } from "@/entities/achievements/types";

export type Goal = Exclude<AchievementItem, { locked: true }>;
export type Category = "all" | AchievementItem["category"];
export const categories = {
  all: "전체", prediction: "베팅", fandom: "팬덤", track: "물리·트랙", misfortune: "예능",
  audience: "관중", attendance: "출석·관전", collection: "수집", hidden: "히든",
} satisfies Record<Category, string>;
export const states = { all: "모두", earned: "달성", pending: "미달성" };
export const slotCount = 3;

export function filterItems(items: AchievementItem[], category: Category, state: keyof typeof states) {
  return items.filter(item => {
    if (category !== "all" && category !== item.category) return false;
    const earned = "completedAt" in item && !!item.completedAt;
    return state === "all" || (state === "earned") === earned;
  });
}

export function featuredGoals({ items, featured }: Pick<AchievementList, "items" | "featured">) {
  return featured.map(id => items.find((item): item is Goal =>
    "id" in item && item.id === id && !!item.completedAt)).filter(item => item !== undefined);
}

export function percent(value: number) {
  if (value > 0 && value < 0.01) return "0.01% 미만";
  if (value > 99.99 && value < 100) return "99.99% 초과";
  return value.toLocaleString("ko-KR", { maximumFractionDigits: 2 }) + "%";
}
