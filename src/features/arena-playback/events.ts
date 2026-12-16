import { MIN_STRENGTH, type Collision } from "../../shared/replay/collisions";
import { countdownAt, motion, type Cue, type EffectFrame } from "../../shared/ui/pixel/effect-timeline";
import type { ArenaFrame } from "./playback";
import type { RenderedFrame } from "./scene";

type EventInput = Pick<RenderedFrame, "labels" | "view"> & {
  round: number;
  now: number;
  startsAt: number | null;
  pendingThreeAt?: number;
  receivedAt?: number;
  entries: readonly { racerId: string; name: string }[];
  sample: Pick<ArenaFrame, "complete" | "eliminations" | "allOut"> | null;
  winner: string | null;
  first: boolean;
  replayOnly?: boolean;
};

export type BroadcastEffect = {
  key: string;
  frame: EffectFrame;
  quiet?: boolean;
  sound?: Cue | "winner" | "eliminated";
};

// Keep the cue ledger across reconnects, but rebuild the feed from the drawn
// sample. A new scene (including graphics retry) never catches up on old KOs.
export class ArenaEvents {
  private round?: number;
  private joined = 0;
  private count = 0;
  private sampled = false;
  private announced = false;
  private lastCue = Infinity;
  private threeReceivedAt?: number;
  private publishedReceivedAt?: number;
  private active: BroadcastEffect | null = null;
  private until = 0;
  private pendingScope?: string;
  private coinPlayed = false;

  // Only a live pending → confirmed transition for the same account earns
  // a sound. A confirmed balance restored on join is display-only.
  resultSound(sample: EventInput["sample"], now: number, refund?: { scope: string; amount: number | null }) {
    if (refund?.amount === null) this.pendingScope = refund.scope;
    if (!sample?.allOut || !this.sampled) return;
    if (sample.allOut.kind === "allOut") {
      if (this.announced) return;
      this.announced = true;
      if (this.joined < sample.allOut.at && now - sample.allOut.at < 1000) return "all-out";
    } else if (!this.coinPlayed && refund?.amount && this.pendingScope === refund.scope) {
      this.coinPlayed = true;
      return "refund-coin";
    }
  }

  // undefined means no change. null removes the current overlay.
  read(input: EventInput): BroadcastEffect | null | undefined {
    const { round, now, startsAt, pendingThreeAt, receivedAt, entries, sample, labels, view, winner, first, replayOnly } = input;
    const out = sample?.eliminations ?? [];
    const changed = round !== this.round;
    if (changed) {
      this.round = round;
      this.lastCue = Infinity;
      this.announced = false;
      this.coinPlayed = false;
    }
    if (changed || first) {
      if (changed || !replayOnly) {
        this.joined = now;
        this.threeReceivedAt = undefined;
        this.publishedReceivedAt = undefined;
      }
      this.pendingScope = undefined;
      this.sampled = false;
      this.count = out.length;
      this.active = null;
      if (winner) this.announced = true;
    }

    // BETTING의 대기 장면을 그린 뒤에 첫 파일이 도착할 수도 있다.
    if (sample && !this.sampled) {
      this.sampled = true;
      this.count = out.length;
      if (winner) this.announced = true;
    }

    if (sample?.allOut) {
      this.count = out.length;
      if (!this.active) return;
      this.active = null;
      return null;
    }

    if (sample?.complete && view.mode === "winner" && entries[view.lane]?.racerId === winner) {
      if (this.active?.frame.kind === "winner") return;
      const quiet = this.announced;
      this.announced = true;
      this.count = out.length;
      this.active = {
        key: "winner", frame: { kind: "winner", name: entries[view.lane].name },
        quiet, sound: quiet ? undefined : "winner",
      };
      return this.active;
    }

    // Preserve the first authorization across clock samples and a publication
    // that arrives between the THREE boundary and its first rendered frame.
    if (pendingThreeAt !== undefined || startsAt !== null) this.threeReceivedAt ??= receivedAt;
    if (startsAt !== null) this.publishedReceivedAt ??= receivedAt;
    const pending = pendingThreeAt !== undefined && now >= pendingThreeAt && now < pendingThreeAt + 1000;
    const cue = pending ? 3 : countdownAt(startsAt, this.joined, now);
    // A first-frame elimination must not displace GO before it can be
    // painted. Leave the knockout cursor untouched until GO clears.
    if (this.active?.frame.kind === "countdown" && this.active.frame.cue === cue) return;
    // A clock correction cannot revive a skipped or consumed number.
    const seconds = cue === "GO!" ? 0 : cue ?? Infinity;
    const authorized = cue === 3 ? this.threeReceivedAt : this.publishedReceivedAt;
    const late = typeof cue === "number" && authorized !== undefined &&
      authorized > (pending ? pendingThreeAt : startsAt! - cue * 1000);
    if (!late && cue !== null && seconds < this.lastCue && (cue === "GO!" || !out.length)) {
      this.lastCue = seconds;
      const remaining = pending ? pendingThreeAt + 3000 - now : startsAt! - now;
      this.active = {
        key: String(cue), frame: { kind: "countdown", cue, remaining }, sound: cue,
      };
      return this.active;
    }

    if (out.length > this.count) {
      // Events crossing the same frame shake the scene together, including ties.
      const players = out.slice(this.count).map(({ racerId }) => {
        const i = entries.findIndex(entry => entry.racerId === racerId);
        const point = labels[i];
        return { name: entries[i].name, x: point?.x ?? 0, y: point?.y ?? 0, offscreen: !point };
      });
      this.count = out.length;
      this.until = now + motion.knockout;
      this.active = { key: "ko-" + out.at(-1)!.tick, frame: { kind: "knockout", players }, sound: "eliminated" };
      return this.active;
    }
    if (this.active?.frame.kind === "knockout" && now < this.until) return;

    if (this.active || changed || first) {
      this.active = null;
      return null;
    }
  }
}

export function impactLevel(strength100: number) {
  if (strength100 >= 600) return "max";
  if (strength100 >= 350) return "heavy";
  if (strength100 >= 150) return "medium";
  if (strength100 >= MIN_STRENGTH) return "light";
  return null;
}

export type ImpactPoint = {
  point: Collision["point"];
  level: NonNullable<ReturnType<typeof impactLevel>>;
};

type ImpactTick = {
  tick: number;
  points: ImpactPoint[];
  sound: `impact-${ImpactPoint["level"]}` | null;
  shake: boolean;
};

type ImpactSample = Pick<ArenaFrame, "roundNumber" | "tick" | "collisions" | "eliminations">;

// One cursor per mounted scene. A reconnect or graphics retry starts with a
// fresh cursor. Camera changes and late collision files keep the drawn tick.
export class ImpactTimeline {
  private round?: number;
  private through = 0;

  read({ roundNumber, tick, collisions, eliminations }: ImpactSample, reduced: boolean, podium: boolean) {
    const batches: ImpactTick[] = [];
    const previous = this.round === roundNumber ? this.through : tick;
    this.round = roundNumber;
    this.through = Math.max(previous, tick);
    if (podium || tick <= previous || !collisions.length) return batches;

    // Seek by tick, not array index. An external file can replace the empty
    // list mid-race, and a late join can skip hundreds of thousands of rows.
    let i = 0;
    let end = collisions.length;
    while (i < end) {
      const mid = (i + end) >>> 1;
      if (collisions[mid].tick <= previous) i = mid + 1;
      else end = mid;
    }
    while (i < collisions.length && collisions[i].tick <= tick) {
      const time = collisions[i].tick;
      const points: ImpactPoint[] = [];
      let peak = 0;
      do {
        const { strength100, point } = collisions[i++];
        const level = impactLevel(strength100);
        if (level) points.push({ point, level });
        peak = Math.max(peak, strength100);
      } while (i < collisions.length && collisions[i].tick === time);

      const level = impactLevel(peak);
      if (!level) continue;
      const ko = eliminations.some(event => event.tick === time);
      batches.push({
        tick: time, points, sound: ko ? null : `impact-${level}`,
        shake: !ko && !reduced && (level === "heavy" || level === "max"),
      });
    }
    return batches;
  }
}
