import { achievementById, type Achievement } from "../../entities/achievements/catalog.server";
import type { AchievementProgress } from "../../entities/achievements/rules.server";
import { nextBetRecord } from "../../entities/betting/rules";
import type { DataEdit } from "../../shared/local-dev/data";
import { EditError } from "./editor";

// Only counters that a real next event advances. Balance, ownership and
// streaks are derived from the wallet, inventory and decisions respectively.
const counters = new Set([
  "runner-up", "silver", "stairs", "speed", "climber", "ice", "brawl", "classic", "survivor",
  "life-jacket", "bankruptcy", "fifth", "mood-maker", "big-voice", "cheer-captain", "megaphone",
  "cheer-power", "curse", "regular", "golden-voice", "broadcaster", "weekly", "attendance", "hundred-days",
  "view-rookie", "resident", "ghost", "witness",
]);

export function editableCounter(goal: Achievement) {
  return counters.has(goal.id) || goal.category === "fandom";
}

export function prepareProgress(state: AchievementProgress, goal: Achievement, value: number,
  today: string, claimedToday: boolean) {
  if (!editableCounter(goal) || !Number.isInteger(value) || value < 0 || value >= goal.target) {
    throw new EditError("직접 조정 가능한 업적과 목표 미만의 수치를 선택하세요.");
  }
  const { id } = goal;
  const v = state.values;
  if (id === "attendance" || id === "weekly" || id === "hundred-days") {
    if (claimedToday) throw new EditError("오늘 출석을 이미 받았습니다. 신규 계정에서 준비하세요.");
    if (id === "attendance") state.lastDay = value ? Date.parse(today + "T00:00:00Z") / 86400000 - 1 : null;
  }
  if (["view-rookie", "resident", "ghost", "witness"].includes(id)) v.witness = value;
  if (["big-voice", "cheer-captain", "megaphone"].includes(id)) v.megaphone = value;
  v[id] = value;
}

export function preparedResults({ wins, losses, last }: Extract<DataEdit, { mode: "record" }>) {
  const won = "W".repeat(wins), lost = "L".repeat(losses);
  return last === "win" ? lost + won : won + lost;
}

export function prepareRecord(state: AchievementProgress, decisions: readonly { status: "WON" | "LOST" }[]) {
  const record = decisions.reduce((record, row) => nextBetRecord(record, row.status),
    { betWins: 0, betLosses: 0, currentStreak: 0, maxWinStreak: 0 });
  state.record = record;
  const v = state.values;
  v["win-collector"] = Math.min(achievementById.get("win-collector")!.target - 1, record.betWins);
  // Leave awards to real settlement events. Injection itself cannot produce
  // a completed counter that an unrelated event (e.g. a purchase) would unlock.
  for (const id of ["prophet", "burning-dice", "future", "golden-dice", "indicator", "broken-wallet"]) {
    const loss = id === "indicator" || id === "broken-wallet";
    const target = achievementById.get(id)!.target;
    v[id] = Math.min(target - 1, Math.max(0, (loss ? -1 : 1) * record.currentStreak));
  }
  return record;
}
