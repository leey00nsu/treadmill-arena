import type { Collider, World } from "@dimforge/rapier3d-compat";
import { compareCollisions, MIN_STRENGTH, type CollisionRow } from "../../shared/replay/collisions.js";
import type { RacingBody } from "./entrants.js";
import { rotate } from "./geometry.js";
import type { Position } from "./types.js";

type Contact = { impulse: number; point: Position | null };
type Pair = { a: number; b: number; start: number; last: number; peak?: CollisionRow };

function centimeters(meters: number) {
  const value = Math.round(meters * 100);
  return value === 0 ? 0 : value; // JSON 왕복 전에 -0을 0으로 통일한다.
}

// a는 항상 출전 순서가 앞선 레이서다. 매니폴드의 내부 순서만 뒤집힐 수 있다.
export function readContact(world: World, a: Collider, b: Collider): Contact | null {
  let touching = false;
  let impulse = 0;
  let largest = 0;
  let point: Position | null = null;
  world.contactPair(a, b, (manifold, flipped) => {
    const count = manifold.numContacts();
    for (let i = 0; i < count; i++) {
      const normal = manifold.contactImpulse(i);
      if (normal <= 0) {
        if (manifold.contactDist(i) <= 0) touching = true;
        continue;
      }
      touching = true;
      impulse += normal;
      if (normal <= largest) continue;
      const local = flipped ? manifold.localContactPoint2(i) : manifold.localContactPoint1(i);
      if (!local) continue;
      largest = normal;
      const offset = rotate(local, a.rotation());
      const origin = a.translation();
      point = { x: origin.x + offset.x, y: origin.y + offset.y, z: origin.z + offset.z };
    }
  });
  return touching ? { impulse, point } : null;
}

export class CollisionRecorder {
  private readonly pairs = new Map<string, Pair>();
  private readonly rows: CollisionRow[] = [];

  constructor(private readonly masses: number[]) {}

  record(tick: number, a: number, b: number, { impulse, point }: Contact) {
    const key = `${a}:${b}`;
    let pair = this.pairs.get(key);
    if (!pair) {
      pair = { a, b, start: tick, last: tick };
      this.pairs.set(key, pair);
    }
    pair.last = tick;
    if (tick - pair.start >= 3 || !point) return;
    const mass = b < 0 ? this.masses[a]
      : this.masses[a] * this.masses[b] / (this.masses[a] + this.masses[b]);
    const strength = Math.round(impulse / mass * 100);
    if (strength < MIN_STRENGTH || (pair.peak && strength <= pair.peak[6])) return;
    pair.peak = [tick, a, b, centimeters(point.x), centimeters(point.y), centimeters(point.z), strength];
  }

  endTick(tick: number, progress: (number | null)[]) {
    for (const [key, pair] of this.pairs) {
      const exited = progress[pair.a] === null || (pair.b >= 0 && progress[pair.b] === null);
      if (!exited && pair.last === tick) continue;
      if (pair.peak) this.rows.push(pair.peak);
      this.pairs.delete(key);
    }
  }

  finish() {
    for (const pair of this.pairs.values()) {
      if (pair.peak) this.rows.push(pair.peak);
    }
    this.pairs.clear();
    return this.rows.sort(compareCollisions);
  }
}

export function recordContacts(
  world: World, tick: number, entrants: RacingBody[], indices: Map<number, number>, recorder: CollisionRecorder,
) {
  for (const [a, { collider, exitPose }] of entrants.entries()) {
    if (exitPose) continue;
    const candidates = new Map<number, Collider>();
    world.contactPairsWith(collider, other => {
      const b = indices.get(other.handle);
      if (b !== undefined && (b < 0 || a < b)) candidates.set(b, other);
    });
    for (const [b, other] of [...candidates].sort(([i], [j]) => i - j)) {
      const contact = readContact(world, collider, other);
      if (contact) recorder.record(tick, a, b, contact);
    }
  }
}
