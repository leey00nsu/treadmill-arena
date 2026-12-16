import { lstat, opendir, readdir, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Pool } from "pg";
import type { ReplayRetentionMetrics } from "../../shared/db/schema";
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

type Guard = (remove: () => Promise<boolean>) => Promise<void>;

async function inspect(directory: string, cutoff?: Date) {
  try {
    return await readDirectory(directory, cutoff);
  } catch (error) {
    // A staging directory can be renamed or removed by the health check.
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return;
    throw error;
  }
}

async function readDirectory(directory: string, cutoff?: Date) {
  const stat = await lstat(directory);
  if (!stat.isDirectory()) return;
  const files = await readdir(directory);
  let bytes = 0;
  let recent = !!cutoff && stat.mtimeMs > cutoff.getTime();
  let unsafe = false;
  for (const file of files) {
    if (!isReplayFile(file)) {
      unsafe = true;
      continue;
    }
    const entry = await lstat(join(directory, file));
    if (!entry.isFile() || entry.nlink !== 1) unsafe = true;
    else bytes += entry.size;
    if (cutoff && entry.mtimeMs > cutoff.getTime()) recent = true;
  }
  return { files, bytes, recent, unsafe };
}

async function pruneBatch(root: string, names: string[], lookup: Lookup, signal: AbortSignal,
  guard: Guard, metrics: ReplayRetentionMetrics,
) {
  const ids = names.map(name => name.replace(/^\.tmp-/, ""));
  const { cutoff, references } = await lookup(ids);
  const candidates = [];
  for (const [i, name] of names.entries()) {
    signal.throwIfAborted();
    const id = ids[i];
    const refs = referencesFor(references, id);
    const directory = join(root, name);
    const orphan = refs.length === 0;
    const info = await inspect(directory, orphan ? cutoff : undefined);
    metrics.bytes += info?.bytes ?? 0;
    if (!info || info.unsafe) metrics.protected.unsafe++;
    else if (info.recent) metrics.protected.recent++;
    else if (!orphan && (name !== id || !refs.every(ref => expired(ref, id, cutoff)))) metrics.protected.reference++;
    else candidates.push({ id, directory, orphan });
  }

  if (!candidates.length) return;
  const latest = (await lookup(candidates.map(c => c.id))).references;
  for (const { id, directory, orphan } of candidates) {
    signal.throwIfAborted();
    const refs = referencesFor(latest, id);
    if (orphan ? refs.length : !refs.length || !refs.every(ref => expired(ref, id, cutoff))) {
      metrics.protected.reference++;
      continue;
    }
    const info = await inspect(directory, orphan ? cutoff : undefined);
    if (!info || info.unsafe) metrics.protected.unsafe++;
    else if (info.recent) metrics.protected.recent++;
    else {
      for (const file of info.files) {
        await guard(async () => {
          signal.throwIfAborted();
          await unlink(join(directory, file));
          return false; // Only a completed directory counts as a removal.
        });
      }
      await guard(async () => {
        signal.throwIfAborted();
        await rmdir(directory);
        metrics.eligible++;
        return true;
      });
    }
  }
}

export async function pruneReplayVolume(root: string, lookup: Lookup, signal: AbortSignal,
  guard: Guard = async remove => { await remove(); },
) {
  await checkVolume(root);
  const metrics: ReplayRetentionMetrics = { bytes: 0, eligible: 0, protected: { reference: 0, recent: 0, unsafe: 0 } };
  const names: string[] = [];
  for await (const entry of await opendir(root)) {
    signal.throwIfAborted();
    if (!entry.isDirectory() || !replayId.test(entry.name.replace(/^\.tmp-/, ""))) continue;
    names.push(entry.name);
    if (names.length === 64) {
      await pruneBatch(root, names, lookup, signal, guard, metrics);
      names.length = 0;
      await sleep(1000, undefined, { signal });
    }
  }
  if (names.length) await pruneBatch(root, names, lookup, signal, guard, metrics);
  return metrics;
}
