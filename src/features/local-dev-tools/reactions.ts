import { CHEER_PHRASES, isPositivePhrase, type Phrase } from "@/shared/cheers";
import type { ReactionAction } from "@/shared/local-dev/reactions";
import { simulationTickAtViewingTime } from "@/shared/replay/timing";
import { overtimeRate } from "@/shared/replay/track";
import type { CurrentRace } from "../race-lifecycle/snapshot";
import { EditError } from "./editor";

export type ReactionCommand = ReactionAction & { requestId: string };
type Sender = { userId: string; key: string; section: "front" | "left" | "right"; bet?: string };
type Delivery = Pick<Sender, "userId" | "key"> & { racerId: string; phrase: Phrase };
type Outcome = "accepted" | "cooldown" | "eliminated" | "closed" | "departed" | "duplicate" | "poor" | "failed";
export type ReactionBatch = {
  command: ReactionCommand; remaining: Delivery[]; due: number;
  result: Record<Outcome, number> & { round: number; requested: number; shortage: number; noBet: number };
};

type Track = Pick<CurrentRace, "status" | "raceStartsAt" | "raceEndsAt" | "endTick" | "eliminations" | "trackConfig"> &
  { entries: { racerId: string }[] };

export function liveRacers(race: Track, now: Date) {
  const { raceStartsAt, raceEndsAt, endTick, eliminations } = race;
  if (race.status !== "RACING" || !raceStartsAt || !raceEndsAt || now < raceStartsAt || now >= raceEndsAt ||
      !endTick || !eliminations) return [];
  const tick = simulationTickAtViewingTime((+now - +raceStartsAt) / 1000, endTick, overtimeRate(race.trackConfig));
  const out = new Set(eliminations.filter(e => e.tick <= tick).map(e => e.racerId));
  return race.entries.map(e => out.has(e.racerId) ? null : e.racerId);
}

const phrases = Object.keys(CHEER_PHRASES) as Phrase[];
const cheers = phrases.filter(isPositivePhrase);
const boos = phrases.filter(p => !isPositivePhrase(p));

export function planReactions(command: ReactionCommand, round: number, lanes: (string | null)[], senders: Sender[],
  random: (limit: number) => number): ReactionBatch {
  const { target, section, count, message } = command;
  const living = lanes.filter(id => id !== null);
  if (!living.length) throw new EditError("진행 중인 경기의 생존 레이서만 선택하세요.");
  const selected = Array.isArray(target) ? target.map(n => lanes[n - 1]) : living;
  if (selected.some(id => !id)) throw new EditError("탈락 또는 미출전 레이서가 있습니다. 대상을 다시 선택하세요.");
  const result = {
    round, requested: count, shortage: 0, noBet: 0, accepted: 0, cooldown: 0, eliminated: 0,
    closed: 0, departed: 0, duplicate: 0, poor: 0, failed: 0,
  };
  const recipients: Omit<Delivery, "phrase">[] = [];
  for (const { userId, key, section: seat, bet } of senders) {
    if (section !== "all" && section !== seat) continue;
    let racerId;
    if (target === "bet") {
      if (!bet) { result.noBet++; continue; }
      if (!living.includes(bet)) { result.eliminated++; continue; }
      racerId = bet;
    } else {
      racerId = target === "random" ? living[random(living.length)] : selected[recipients.length % selected.length]!;
    }
    recipients.push({ userId, key, racerId });
    if (recipients.length === count) break;
  }
  result.shortage = count - recipients.length;
  // Distribute the rounded quota over the actual senders, including small batches.
  const quota = typeof message === "number" ? Math.round(recipients.length * message / 100) : 0;
  const remaining = recipients.map((recipient, i) => {
    if (message === "random") return { ...recipient, phrase: cheers[random(cheers.length)] };
    if (typeof message === "string") return { ...recipient, phrase: message };
    const portion = (n: number) => Math.round(n * quota / recipients.length);
    const choices = portion(i + 1) > portion(i) ? cheers : boos;
    return { ...recipient, phrase: choices[random(choices.length)] };
  });
  return { command, remaining, result, due: 0 };
}

export async function sendReactions(batch: ReactionBatch, active: Map<string, string>, now: () => number,
  send: (delivery: Delivery) => Promise<string>): Promise<ReactionBatch> {
  const { command, due } = batch;
  const result = { ...batch.result };
  const remaining = batch.remaining.filter(item => active.get(item.userId) === item.key);
  result.departed += batch.remaining.length - remaining.length;
  if (now() < due || !remaining.length) return { ...batch, remaining, result };
  const step = remaining.splice(0, command.intervalMs ? 1 : remaining.length);
  // The shared race pool has two connections. Bound simultaneous work even for a full stadium.
  for (let i = 0; i < step.length; i += 2) {
    const codes = await Promise.all(step.slice(i, i + 2).map(send));
    for (const code of codes) {
      switch (code) {
        case "OK": result.accepted++; break;
        case "GOLDEN_ALREADY_USED": result.duplicate++; break;
        case "INSUFFICIENT_POINTS": result.poor++; break;
        case "CHEER_COOLDOWN": result.cooldown++; break;
        case "RACER_UNAVAILABLE": result.eliminated++; break;
        case "INVALID_AUDIENCE": case "LOGIN_REQUIRED": result.departed++; break;
        case "CHEERING_CLOSED": result.closed++; break;
        default: result.failed++;
      }
    }
    if (result.closed) {
      result.closed += step.length - i - codes.length + remaining.length;
      remaining.length = 0;
      break;
    }
  }
  return { command, result, remaining, due: now() + command.intervalMs };
}
