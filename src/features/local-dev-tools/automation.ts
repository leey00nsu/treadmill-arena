import type { ArenaPreset, AutomationAction, Participation } from "@/shared/local-dev/automation";
import type { BetOrder } from "@/shared/local-dev/betting";
import type { MarqueeAction } from "@/shared/local-dev/marquee";
import type { ReactionAction } from "@/shared/local-dev/reactions";
import { EditError } from "./editor";

export type AutomationCommand = AutomationAction & { requestId: string };
type Member = { userId: string; sessionId: string };
export type Automation = {
  id: string; preset?: ArenaPreset; settings: Participation; members: Member[];
  paused: boolean; key: string; targets: string[]; anchor: string; next: boolean;
};
type Phase = { id: string; status: string; open: boolean; live: boolean };

export function presetPlan(preset: ArenaPreset, availableSeats: number): { online: number; settings?: Participation } {
  if (preset === "empty" || preset === "full") return { online: preset === "empty" ? 0 : availableSeats };
  const [online, count] = preset === "normal" ? [30, 20] : preset === "popular" ? [80, 60] : [10, 10];
  const activity = preset === "normal" || preset === "popular" ? "bet" : preset;
  return { online, settings: { activity, count, repeat: false, rates: [100, 100, 100], next: false } };
}

// A spectator keeps the same personality across sessions. Draw only when
// reserving a new round, never on a poll, a pause or a resume.
export function reserve(run: Pick<Automation, "id" | "settings" | "members" | "preset">, phase: Phase,
  key: string, draw: (limit: number) => number, repeat = false): Automation {
  const { activity, count, rates, next } = run.settings;
  const eligible = run.members.filter(({ userId }) => draw(100) < rates[parseInt(userId.slice(-8), 16) % rates.length]);
  for (let i = 0; i < Math.min(count, eligible.length); i++) {
    const j = i + draw(eligible.length - i);
    [eligible[i], eligible[j]] = [eligible[j], eligible[i]];
  }
  const expired = activity === "bet" ? !phase.open : activity !== "ad" &&
    !phase.live && phase.status !== "BETTING" && phase.status !== "LOCKED";
  return { id: run.id, settings: run.settings, members: run.members, preset: run.preset, key, paused: false,
    anchor: phase.id, next: repeat || next || expired, targets: eligible.slice(0, count).map(p => p.sessionId) };
}

export function retainMembers(run: Automation, online: Set<string>) {
  const members = run.members.filter(p => online.has(p.sessionId));
  if (!members.length) return;
  return members.length === run.members.length ? run :
    { ...run, members, targets: run.targets.filter(id => online.has(id)) };
}

export function controlAutomation(run: Automation | undefined, op: "pause" | "resume" | "stop") {
  if (!run || (op !== "stop" && run.paused !== (op === "resume"))) {
    throw new EditError("자동 참여 상태가 변경됐습니다. 다시 확인하세요.");
  }
  if (op !== "stop") return { ...run, paused: op === "pause" };
}

export function readiness(run: Automation, phase: Phase, firstAfter?: string) {
  if (run.paused || (run.next && phase.id === run.anchor)) return "wait";
  if (phase.id !== (run.next ? firstAfter : run.anchor)) return "missed";
  switch (run.settings.activity) {
    case "ad": return "ready";
    case "bet": return phase.open ? "ready" : "missed";
    default: return phase.live ? "ready" : phase.status === "BETTING" || phase.status === "LOCKED" ? "wait" : "missed";
  }
}

export function automaticOrder(run: Automation, raceId: string):
  (BetOrder | ReactionAction | Extract<MarqueeAction, { op: "submit" }>) & { requestId: string } {
  const requestId = run.key, count = run.targets.length;
  switch (run.settings.activity) {
    case "bet":
      return { action: "bet", op: "now", requestId, raceId, count, stake: 5,
        distribution: run.preset === "popular" ? { mode: "focus", lane: 1, percent: 80 } : { mode: "random" } };
    case "ad":
      return { action: "marquee", op: "submit", requestId, count, review: "approve", phrase: "cycle", intervalMs: 0 };
    default:
      return { action: "reaction", requestId, raceId, count, section: "all", target: "random", intervalMs: 0,
        ...(run.settings.activity === "golden" ? { op: "golden", message: "random" } : { op: "send", message: 100 }) };
  }
}
