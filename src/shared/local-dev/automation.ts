import { MAX_SPECTATORS } from "./crowd";

export const activities = { bet: "베팅 5P", cheer: "응원", golden: "황금 확성기 10P", ad: "광고 30P · 모의 승인" };
export const personalities = ["소극형", "보통형", "적극형"] as const;
export const arenaPresets = {
  normal: "일반 경기장 · 30명 / 베팅 20건",
  popular: "인기 경기장 · 80명 / 베팅 60건",
  full: "만원 경기장 · 빈 좌석 채우기",
  cheer: "응원 · 10명",
  golden: "황금 확성기 · 10명",
  ad: "광고 · 10건 모의 승인",
  empty: "빈 경기장 · 가상 관중 전체 퇴장",
};
export const dataPresets = { new: "신규", rich: "부자", broke: "파산", achievement: "업적", ranking: "랭킹" };
export type ArenaPreset = keyof typeof arenaPresets;
export type Activity = keyof typeof activities;
export type Participation = { activity: Activity; count: number; rates: number[]; repeat: boolean; next: boolean };
export type AutomationAction = { action: "automation"; revision: string } & (
  | { op: "preset"; preset: ArenaPreset }
  | ({ op: "start" } & Participation)
  | { op: "pause" | "resume" | "stop" }
);

export function isAutomationRequest(body: Record<string, unknown>, uuid: RegExp) {
  const { revision, op, preset, activity, count, rates, repeat, next } = body;
  if (typeof revision !== "string" || !uuid.test(revision)) return false;
  const fields = Object.keys(body).length;
  if (op === "preset") return fields === 5 && typeof preset === "string" && Object.hasOwn(arenaPresets, preset);
  if (op !== "start") return fields === 4 && (op === "pause" || op === "resume" || op === "stop");
  return fields === 9 && typeof activity === "string" && Object.hasOwn(activities, activity) &&
    typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= (activity === "ad" ? 10 : MAX_SPECTATORS) &&
    typeof repeat === "boolean" && typeof next === "boolean" &&
    Array.isArray(rates) && rates.length === personalities.length &&
    rates.every(n => Number.isInteger(n) && n >= 0 && n <= 100);
}
