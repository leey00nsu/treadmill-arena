import { createHash } from "node:crypto";
import { VERSION } from "../../shared/replay/format";
import type { RaceInput } from "../race-simulation/types";
import { replayFiles, type ReplayFile } from "./replay-volume";
import type { Publication } from "./store";

export type VerifiedRace = Omit<Publication, "replayUrl" | "fallsUrl"> & {
  replay: Uint8Array;
  falls: Uint8Array;
  external?: Uint8Array;
};

// Bump when the verified result or file layout changes. Inputs always come from
// the ordered, persisted entries (including PostgreSQL's JSONB key ordering).
const format = 1;
export function inputHash(raceId: string, input: RaceInput) {
  return createHash("sha256").update(JSON.stringify([format, VERSION, raceId, input])).digest("hex");
}

function checksum(hash: string, payload: string) {
  return createHash("sha256").update(hash).update(payload).digest("hex");
}

export function packRace(hash: string, data: VerifiedRace) {
  const { replay, falls, external, ...metadata } = data;
  const payload = JSON.stringify({
    format, metadata, replay: Buffer.from(replay).toString("base64"), falls: Buffer.from(falls).toString("base64"),
    external: external && Buffer.from(external).toString("base64"),
  });
  if (Buffer.byteLength(payload) > 32 * 1024 * 1024) throw new Error("Oversized race preparation.");
  return { payload, checksum: checksum(hash, payload) };
}

function file(name: ReplayFile, encoded: string) {
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > replayFiles[name].limit || bytes.toString("base64") !== encoded) {
    throw new Error("Invalid prepared file.");
  }
  return bytes;
}

export function unpackRace(hash: string, payload: string, digest: string): VerifiedRace | undefined {
  if (checksum(hash, payload) !== digest) return;
  try {
    const saved = JSON.parse(payload);
    if (saved.format !== format || !saved.metadata?.result) return;
    const falls = file("falls.json", saved.falls);
    const external = saved.external === undefined ? undefined : file("collisions.json", saved.external);
    if (!!JSON.parse(falls.toString()).collisionsExternal !== !!external) return;
    return { ...saved.metadata, replay: file("replay.gz", saved.replay), falls, external };
  } catch {
    return;
  }
}
