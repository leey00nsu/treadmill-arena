import { lstat, opendir, readdir, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Pool } from "pg";
import { checkVolume, isReplayFile, replayId } from "./replay-volume";

type Reference = {
  status: string;
  finishedAt: Date | null;
  cancelledAt: Date | null;
  replayUrl: string;
  fallsUrl: string;
};

// Filesystem candidates are never derived from database paths. Even an external
// or inconsistent URL with the same directory name must block orphan removal.
export async function replayReferences(
  db: Pick<Pool, "query">, ids: string[],
): Promise<{ cutoff: Date; references: Reference[] }> {
  const { rows } = await db.query<Reference & { cutoff: Date }>(`
    select now() - interval '24 hours' as cutoff, r.status, r.finished_at as "finishedAt",
      r.cancelled_at as "cancelledAt", r.replay_url as "replayUrl", r.falls_url as "fallsUrl"
    from (values (1)) as anchor(n)
    left join races r on split_part(r.replay_url, '/', -2) = any($1::text[])
                     or split_part(r.falls_url, '/', -2) = any($1::text[])
  `, [ids]);
  return { cutoff: rows[0].cutoff, references: rows.filter(row => row.status) };
}

type Lookup = (ids: string[]) => ReturnType<typeof replayReferences>;

function referencesFor(references: Reference[], id: string) {
  return references.filter(({ replayUrl, fallsUrl }) =>
    replayUrl.split("/").at(-2) === id || fallsUrl.split("/").at(-2) === id);
}

function expired(ref: Reference, id: string, cutoff: Date) {
  const end = ref.status === "FINISHED" ? ref.finishedAt : ref.status === "CANCELLED" ? ref.cancelledAt : null;
  const prefix = `/api/replays/${id}/`;
  return end && end <= cutoff && ref.replayUrl === prefix + "replay.gz" && ref.fallsUrl === prefix + "falls.json";
}

async function inspect(directory: string, cutoff?: Date) {
  const stat = await lstat(directory);
  if (!stat.isDirectory() || (cutoff && stat.mtimeMs > cutoff.getTime())) return;
  const files = await readdir(directory);
  for (const file of files) {
    if (!isReplayFile(file)) return;
    const entry = await lstat(join(directory, file));
    if (!entry.isFile() || entry.nlink !== 1) return;
    if (cutoff && entry.mtimeMs > cutoff.getTime()) return;
  }
  return files;
}

async function pruneBatch(root: string, names: string[], lookup: Lookup, signal: AbortSignal) {
  const ids = names.map(name => name.replace(/^\.tmp-/, ""));
  const { cutoff, references } = await lookup(ids);
  const candidates = [];
  for (const [i, name] of names.entries()) {
    if (signal.aborted) return;
    const id = ids[i];
    const refs = referencesFor(references, id);
    if (refs.length && (name !== id || !refs.every(ref => expired(ref, id, cutoff)))) continue;
    const directory = join(root, name);
    const orphan = refs.length === 0;
    if (orphan && !await inspect(directory, cutoff).catch(() => undefined)) continue;
    candidates.push({ id, directory, orphan });
  }

  const orphans = candidates.filter(c => c.orphan).map(c => c.id);
  const latest = orphans.length ? (await lookup(orphans)).references : [];
  for (const { id, directory, orphan } of candidates) {
    if (signal.aborted) return;
    if (orphan && referencesFor(latest, id).length) continue;
    // Recheck after the DB round trip. A staging directory can move or gain files.
    const files = await inspect(directory, orphan ? cutoff : undefined).catch(() => undefined);
    if (!files) continue;
    for (const file of files) await unlink(join(directory, file));
    await rmdir(directory);
  }
}

export async function pruneReplayVolume(root: string, lookup: Lookup, signal: AbortSignal) {
  await checkVolume(root);
  const names: string[] = [];
  for await (const entry of await opendir(root)) {
    if (signal.aborted) return;
    if (!entry.isDirectory() || !replayId.test(entry.name.replace(/^\.tmp-/, ""))) continue;
    names.push(entry.name);
    if (names.length === 64) {
      await pruneBatch(root, names, lookup, signal);
      names.length = 0;
      await sleep(1000, undefined, { signal });
    }
  }
  if (names.length && !signal.aborted) await pruneBatch(root, names, lookup, signal);
}
