import type { Position } from "./format";
import type { RaceSimulationResult } from "./result";

export const MAX_COLLISION_BYTES = 20 * 1024 * 1024;
export const LEFT_RAIL = -1;
export const RIGHT_RAIL = -2;
export const BUMPER = -3;
export const MIN_STRENGTH = 30;

export type CollisionRow = [
  tick: number, a: number, b: number, xCm: number, yCm: number, zCm: number, strength100: number,
];

export type Collision = {
  tick: number;
  racerId: string;
  target: { kind: "racer"; racerId: string } | { kind: "leftRail" | "rightRail" | "bumper" };
  point: Position;
  strength100: number;
};

type Context = Pick<RaceSimulationResult, "racerIds" | "endTick" | "falls">;

export function compareCollisions(a: CollisionRow, b: CollisionRow) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function isIntegerRow(row: unknown): row is CollisionRow {
  if (!Array.isArray(row) || row.length !== 7) return false;
  for (const value of row) {
    if (!Number.isInteger(value)) return false;
  }
  return true;
}

export function validCollisions(rows: unknown, { racerIds, endTick, falls }: Context): rows is CollisionRow[] {
  const count = racerIds.length;
  const pairs = count * (count - 1) / 2 + count * 3;
  if (!Array.isArray(rows) || rows.length > pairs * endTick) return false;
  const last = racerIds.map(id => falls.find(fall => fall.racerId === id)?.startTick ?? endTick);
  let previous: CollisionRow | undefined;
  for (const row of rows) {
    if (!isIntegerRow(row)) return false;
    const [tick, a, b, x, y, z, strength] = row;
    if (tick < 1 || tick > endTick || a < 0 || a >= count || tick > last[a]
      || b < BUMPER || b >= count || (b >= 0 && (b <= a || tick > last[b]))
      || Math.min(x, y, z) < -32768 || Math.max(x, y, z) > 32767
      || strength < MIN_STRENGTH || strength > 65535
      || (previous && compareCollisions(previous, row) >= 0)) return false;
    previous = row;
  }
  return true;
}

export function decodeCollisions(rows: unknown, context: Context): Collision[] {
  if (!validCollisions(rows, context)) return [];
  const { racerIds } = context;
  return rows.map(([tick, a, b, x, y, z, strength100]) => ({
    tick, racerId: racerIds[a], strength100,
    target: b >= 0 ? { kind: "racer", racerId: racerIds[b] }
      : { kind: b === LEFT_RAIL ? "leftRail" : b === RIGHT_RAIL ? "rightRail" : "bumper" },
    point: { x: x / 100, y: y / 100, z: z / 100 },
  }));
}

export function decodeExternalCollisions(value: unknown, context: Context): Collision[] {
  if (!value || typeof value !== "object" || "collisionsExternal" in value
    || !("endTick" in value) || value.endTick !== context.endTick
    || !("racerIds" in value) || !Array.isArray(value.racerIds)
    || value.racerIds.length !== context.racerIds.length
    || value.racerIds.some((id, i) => id !== context.racerIds[i])
    || !("collisions" in value)) return [];
  return decodeCollisions(value.collisions, context);
}
