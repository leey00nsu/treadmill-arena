import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { MAX_COLLISION_BYTES } from "../../shared/replay/collisions";
import { MAX_FALL_BYTES } from "../../shared/replay/falls";
import { MAX_REPLAY_BYTES } from "../../shared/replay/format";

export const replayId = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const replayFiles = {
  "replay.gz": { limit: MAX_REPLAY_BYTES + 1024, type: "application/gzip" },
  "falls.json": { limit: MAX_FALL_BYTES, type: "application/json" },
  "collisions.json": { limit: MAX_COLLISION_BYTES, type: "application/json" },
};
export type ReplayFile = keyof typeof replayFiles;

export function replayVolume(env: Record<string, string | undefined>) {
  if (env.RACE_STORAGE_MODE === undefined || env.RACE_STORAGE_MODE === "s3") return null;
  const root = env.RACE_VOLUME_DIR;
  if (env.RACE_STORAGE_MODE !== "volume" || !root || !isAbsolute(root) || resolve(root) === "/") {
    throw new Error("Invalid replay volume configuration.");
  }
  return resolve(root);
}

export async function checkVolume(root: string) {
  if (!(await lstat(root)).isDirectory()) throw new Error("Missing replay volume.");
}

export function isReplayFile(file: string): file is ReplayFile {
  return Object.hasOwn(replayFiles, file);
}

export async function readReplayFile(root: string, id: string, file: string) {
  if (!replayId.test(id) || !isReplayFile(file)) return;
  await checkVolume(root);
  const directory = join(root, id);
  if (!(await lstat(directory)).isDirectory()) return;
  const handle = await open(join(directory, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const { limit, type } = replayFiles[file];
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > limit) return;
    const body = await handle.readFile();
    if (body.length !== stat.size) return;
    return new Response(body, { headers: {
      "Content-Type": type,
      "Content-Length": String(body.length),
      "Cache-Control": "no-store, no-transform",
      "X-Content-Type-Options": "nosniff",
    } });
  } finally {
    await handle.close();
  }
}
