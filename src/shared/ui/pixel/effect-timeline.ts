import type { Phrase } from "../../cheers";

export const motion = {
  countdown: 3000,
  go: 850,
  knockout: 2100,
  shake: 240,
  reward: 950,
  cheer: 2500,
} as const;

export type EffectEvent = { round: string; id: string } & (
  | { kind: "countdown"; startsAt: number | null }
  | { kind: "knockout"; players: { name: string; x: number; y: number; offscreen?: boolean }[] }
  | { kind: "winner"; name: string; reward?: number }
  | { kind: "cheer"; name: string; phrase: Phrase }
);

export type Cue = 3 | 2 | 1 | "GO!";
export type EffectFrame =
  | { kind: "countdown"; cue: Cue | null; remaining: number | null }
  | { kind: "knockout"; players: Extract<EffectEvent, { kind: "knockout" }>["players"] }
  | { kind: "winner"; name: string; points?: number }
  | { kind: "cheer"; name: string; phrase: Phrase };

export function countdownAt(startsAt: number | null, joinedAt: number, now: number): Cue | null {
  if (startsAt === null || joinedAt > startsAt) return null;
  const left = startsAt - now;
  if (left > motion.countdown || left <= -motion.go) return null;
  if (left <= 0) return "GO!";
  return Math.ceil(left / 1000) as 1 | 2 | 3;
}

export function rewardAt(reward: number | undefined, elapsed: number, reduced: boolean) {
  if (reward === undefined || reward <= 0) return undefined;
  if (reduced || elapsed >= motion.reward) return reward;
  return Math.floor(reward * Math.max(0, elapsed) / motion.reward);
}

// One foreground effect at a time. The host supplies a corrected clock in ms.
export class EffectTimeline {
  private round?: string;
  private seen = new Set<string>();
  private emitted = new Set<Cue | "winner">();
  private active?: { event: EffectEvent; joinedAt: number; settled?: boolean };

  receive(event: EffectEvent, now: number) {
    if (this.round !== event.round) {
      this.round = event.round;
      this.seen.clear();
    }
    if (this.seen.has(event.id)) return false;
    this.seen.add(event.id);
    this.emitted.clear();
    this.active = { event, joinedAt: now };
    return true;
  }

  stop() {
    this.active = undefined;
  }

  sample(now: number, reduced = false): {
    frame: EffectFrame | null;
    sound?: Cue | "winner";
    nextMs?: number;
  } {
    if (!this.active) return { frame: null };
    const { event, joinedAt } = this.active;
    const elapsed = now - joinedAt;
    switch (event.kind) {
      case "countdown": {
        const { startsAt } = event;
        const remaining = startsAt === null ? null : startsAt - now;
        const cue = countdownAt(startsAt, joinedAt, now);
        if (remaining === null) return { frame: { kind: event.kind, cue, remaining } };
        if (remaining <= 0 && !cue) break;
        // Wake on the next boundary. A late callback samples only the current cue.
        const nextMs = cue === "GO!" ? motion.go + remaining
          : remaining - (cue === null ? motion.countdown : (cue - 1) * 1000);
        return {
          frame: { kind: event.kind, cue, remaining },
          sound: cue === null ? undefined : this.once(cue),
          nextMs,
        };
      }
      case "knockout":
      case "cheer": {
        const nextMs = motion[event.kind] - elapsed;
        if (nextMs <= 0) break;
        return { frame: event, nextMs };
      }
      case "winner": {
        if (reduced) this.active.settled = true;
        const points = rewardAt(event.reward, elapsed, !!this.active.settled);
        return {
          frame: { kind: event.kind, name: event.name, points },
          sound: this.once("winner"),
          nextMs: points !== undefined && points !== event.reward
            ? Math.min(32, motion.reward - elapsed) : undefined,
        };
      }
    }
    this.stop();
    return { frame: null };
  }

  private once(cue: Cue | "winner") {
    if (this.emitted.has(cue)) return;
    this.emitted.add(cue);
    return cue;
  }
}
