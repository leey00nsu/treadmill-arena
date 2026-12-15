import { motion } from "../../shared/ui/pixel/effect-timeline";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import type { AudiencePlacement } from "./audience";
import type { CheerBoard } from "./cheer-board";
import type { ImpactPoint } from "./events";
import type { ArenaFrame } from "./playback";
import { seats } from "./seating";

const STEP_MS = 125;
const JUMP_MS = 4 * STEP_MS;
const still = { lift: 0, pixels: 0, lean: 0, burst: 0 };
export type SpectatorPose = typeof still;

// Stable across camera changes and appearance updates. Mix the window number
// separately so adjacent keys and successive choices do not move in lockstep.
function mix(value: number) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function seedFor(key: string) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return mix(hash);
}

type IdlePose = SpectatorPose & { window: number; kind: "bob" | "lean" | "hop" | "rest" };

export function idleMotion(key: string, at: number): IdlePose {
  const seed = seedFor(key);
  const span = 18 + seed % 13;
  const step = Math.floor(at / STEP_MS) + (seed >>> 8) % span;
  const window = Math.floor(step / span);
  const roll = mix(seed + window) % 100;
  const phase = step % span;
  const beat = 8 + (seed >>> 16) % 5;
  const wave = Math.sin(2 * Math.PI * phase / beat);
  if (roll < 40) return { ...still, window, kind: "bob", pixels: Math.round(2 + wave) };
  if (roll < 65) return { ...still, window, kind: "lean", lean: Math.round(3 * wave) / 20 };
  if (roll < 80) {
    const t = Math.min(1, phase / 4);
    return { ...still, window, kind: "hop", lift: 0.16 * 4 * t * (1 - t) };
  }
  return { ...still, window, kind: "rest" };
}

type Reaction = { kind: "start" | "impact" | "out" | "winner"; start: number };
type Frame = {
  at: number;
  remaining: number | null;
  status: RaceSnapshot["status"];
  allOut?: boolean;
  sample: Pick<ArenaFrame, "complete" | "eliminations"> | null;
  impacts: readonly { tick: number; points: readonly ImpactPoint[] }[];
  occupied: AudiencePlacement["seats"];
  reduced: boolean;
};

// One timeline per race, shared by all views. The first sample after a
// disconnect or graphics retry establishes fresh cursors.
export class SpectatorMotion {
  private at = 0;
  private quiet = false;
  private countdown = false;
  private started = false;
  private announced = false;
  private eliminated?: number;
  private reactions = new Map<string, Reaction>();

  update({ at, remaining, status, allOut, sample, impacts, occupied, reduced }: Frame) {
    this.at = Math.max(this.at, at);
    this.quiet = reduced || status === "CANCELLED";
    if (this.quiet) this.reactions.clear();
    // A departed spectator may never be drawn again.
    for (const [key, reaction] of this.reactions) {
      const duration = reaction.kind === "winner" ? 3 * JUMP_MS : JUMP_MS;
      if (this.at >= reaction.start + duration) this.reactions.delete(key);
    }
    this.countdown = !this.started && remaining !== null && remaining > 0 && remaining <= motion.countdown;
    if (!sample) return;

    const first = this.eliminated === undefined;
    const count = sample.eliminations.length;
    const previous = this.eliminated ?? count;
    this.eliminated = Math.max(previous, count);
    const start = !this.started && remaining !== null && remaining <= 0;
    if (start) this.started = true;
    const winner = status === "RESULT" && !allOut && sample.complete && !this.announced;
    if (winner || (first && status === "RESULT")) this.announced = true;
    if (first || this.quiet) return;

    if (winner || (start && remaining > -motion.go)) {
      const kind = winner ? "winner" : "start";
      const onset = this.at + (winner ? 0 : remaining ?? 0);
      for (const member of occupied) {
        if (!member) continue;
        const delay = seedFor(member.key) % 3 * STEP_MS;
        if (this.at < onset + delay + JUMP_MS) {
          this.reactions.set(member.key, { kind, start: onset + delay });
        }
      }
    }
    if (this.announced) return;

    const react = (key: string, kind: "out" | "impact", tick: number) => {
      if (this.reactions.has(key)) return;
      const delay = mix(seedFor(key) + tick) % 3 * STEP_MS;
      this.reactions.set(key, { kind, start: this.at + delay });
    };
    if (count > previous) {
      const tick = sample.eliminations[count - 1].tick;
      const shuffled = occupied.flatMap(m => m ? [{ key: m.key, order: mix(seedFor(m.key) ^ tick) }] : []);
      shuffled.sort((a, b) => a.order - b.order);
      for (const { key } of shuffled.slice(0, Math.ceil(shuffled.length * 0.4))) react(key, "out", tick);
    }
    for (const { tick, points } of impacts) {
      for (const { level, point } of points) {
        if (level !== "heavy" && level !== "max") continue;
        const nearby = occupied.flatMap((m, i) => m ? [{
          key: m.key, distance: Math.hypot(seats[i].x - point.x, seats[i].z - point.z),
        }] : []);
        nearby.sort((a, b) => a.distance - b.distance);
        for (const seat of nearby.slice(0, Math.min(6, Math.ceil(nearby.length / 3)))) {
          if (seat.distance <= nearby[0].distance + 1.5) react(seat.key, "impact", tick);
        }
      }
    }
  }

  pose(key: string, cheers?: CheerBoard): SpectatorPose {
    if (this.quiet) return still;
    const cheer = cheers?.motion(key, this.at);
    if (cheer) {
      // Do not reveal the tail of an overlapping impact as a third jump.
      this.reactions.delete(key);
      return { ...still, ...cheer };
    }
    const reaction = this.reactions.get(key);
    if (reaction) {
      const step = Math.floor((this.at - reaction.start) / STEP_MS);
      if (step < 0) return still;
      const t = (step % 4) / 4;
      const height = { winner: 0.38, start: 0.32, impact: 0.22, out: 0.28 }[reaction.kind];
      return { ...still, lift: height * 4 * t * (1 - t) };
    }
    if (this.countdown) {
      const step = (Math.floor(this.at / STEP_MS) + seedFor(key)) % 4;
      return { ...still, pixels: [1, 2, 3, 2][step] };
    }
    return idleMotion(key, this.at);
  }
}
