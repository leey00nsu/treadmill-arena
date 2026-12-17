import { trackPresets, type TrackPreset } from "../replay/track";

export type Scenario = "normal" | "cancel" | "allOut";
export type Lineup = { track: TrackPreset; lanes: string[]; seed: number; scenario: Scenario };
export type LineupAction = { action: "lineup"; raceId: string } & (
  | { op: "reserve"; lineup: Lineup }
  | { op: "repeat" }
  | { op: "clear"; reservationId: string }
);
export type Reservation = { requestId: string; raceId: string; lineup: Lineup; trackVersion: number };

export function fieldSize(track: TrackPreset, available: number) {
  return track === "BRAWL" ? Math.min(10, available) : 8;
}

export function orderedField<T extends { id: string }>(lineup: Lineup, candidates: readonly T[]) {
  if (lineup.lanes.length !== fieldSize(lineup.track, candidates.length)) return;
  const byId = new Map(candidates.map(candidate => [candidate.id, candidate]));
  const field: T[] = [];
  for (const id of lineup.lanes) {
    const racer = byId.get(id);
    if (!racer) return;
    field.push(racer);
    byId.delete(id);
  }
  return field;
}

export function isLineupRequest(body: Record<string, unknown>, uuid: RegExp) {
  if (typeof body.raceId !== "string" || !uuid.test(body.raceId)) return false;
  const keys = Object.keys(body).length;
  if (body.op === "repeat") return keys === 4;
  if (keys !== 5) return false;
  if (body.op === "clear") return typeof body.reservationId === "string" && uuid.test(body.reservationId);
  const value = body.lineup as Partial<Lineup> | undefined;
  if (body.op !== "reserve" || !value || Object.keys(value).length !== 4) return false;
  const { track, seed, lanes, scenario } = value;
  return track !== undefined && trackPresets.includes(track) &&
    typeof seed === "number" && Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff &&
    (scenario === "normal" || scenario === "cancel" || scenario === "allOut") &&
    Array.isArray(lanes) && lanes.length >= 8 && lanes.length <= fieldSize(track, 10) &&
    new Set(lanes).size === lanes.length && lanes.every(id => typeof id === "string" && /^[a-z0-9-]{1,100}$/.test(id));
}
