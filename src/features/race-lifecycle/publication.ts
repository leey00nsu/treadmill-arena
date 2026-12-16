import { randomUUID } from "node:crypto";
import { mkdir, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { maxImpactTicks } from "../../shared/announcer/planner";
import { decodeReplayGzip } from "../../shared/replay/decode-replay";
import { MAX_COLLISION_BYTES, validCollisions } from "../../shared/replay/collisions";
import { MAX_FALL_BYTES, publicFalls } from "../../shared/replay/falls";
import { raceTiming } from "../../shared/replay/timing";
import { overtimeRate, resolveTrackSettings } from "../../shared/replay/track";
import { runRace, type RaceOutput } from "../race-simulation/server";
import { validateResults } from "../race-simulation/validate-results";
import { checkVolume, replayFiles, replayVolume, type ReplayFile } from "./replay-volume";
import type { VerifiedRace } from "./preparation";
import type { Preparation, Publication } from "./store";

function baseUrl(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error("Invalid race storage URL.");
  }
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.href;
}

async function verifyOutput({ input, trackConfig }: Preparation, { result, replayGzip }: RaceOutput) {
  const replay = await decodeReplayGzip(replayGzip);
  const prepared = { ...result };
  delete prepared.collisions;
  const { racerIds, rankings, eliminations, falls } = prepared;
  const expected = { track: trackConfig, racerIds: replay.racerIds, ...raceTiming(replay.endTick, overtimeRate(trackConfig)), rankings, eliminations, falls };
  if (!isDeepStrictEqual(prepared, expected) || !isDeepStrictEqual(racerIds, input.entrants.map(({ id }) => id))) {
    throw new Error("Inconsistent replay.");
  }
  await validateResults({ models: input.entrants, replay, result });
  // 종료 직전까지 두 명 이상이 남아 있어야 한다. 최대 틱에서는 여럿이 생존할 수 있다.
  if (rankings[1].eliminatedAtTick !== null && rankings[1].eliminatedAtTick !== replay.endTick) {
    throw new Error("Inconsistent finish.");
  }
  return { prepared, ...prepareFalls(result) };
}

export function prepareFalls(
  result: Pick<RaceOutput["result"], "racerIds" | "endTick" | "falls" | "collisions">,
) {
  const { racerIds, endTick, falls, collisions } = result;
  if ("collisions" in result && !validCollisions(collisions, result)) {
    throw new Error("Invalid worker collisions.");
  }
  // Freeze the private counts before choosing the public file layout.
  const strongCollisions = collisions ? Object.fromEntries(racerIds.map(id => [id, 0])) : null;
  if (strongCollisions && collisions) {
    for (const [, a, b, , , , strength100] of collisions) {
      if (strength100 < 600) continue;
      strongCollisions[racerIds[a]]++;
      if (b >= 0) strongCollisions[racerIds[b]]++;
    }
  }
  const impactTicks = maxImpactTicks(collisions);
  const inline = Buffer.from(JSON.stringify(publicFalls(result)));
  if (inline.length <= MAX_FALL_BYTES) return { strongCollisions, impactTicks, falls: inline };

  const marked = Buffer.from(JSON.stringify({ ...publicFalls({ racerIds, endTick, falls }), collisionsExternal: true }));
  if (!collisions || marked.length > MAX_FALL_BYTES) throw new Error("Oversized falls file.");
  const external = Buffer.from(JSON.stringify({ racerIds, endTick, collisions }));
  if (external.length > MAX_COLLISION_BYTES) throw new Error("Oversized collision file.");
  return { strongCollisions, impactTicks, falls: marked, external };
}

async function verifyPublicFile(url: string, expected: Uint8Array, signal: AbortSignal, web?: string) {
  const response = await fetch(url, {
    redirect: "error", headers: { "Accept-Encoding": "identity", ...(web && { "X-Runtime-Web": web }) }, signal,
  });
  const invalid = new Error("Invalid public replay file.");
  if (!response.body) throw invalid;
  const reader = response.body.getReader();
  try {
    const encoding = response.headers.get("content-encoding");
    const length = response.headers.get("content-length");
    if (response.status !== 200 || (encoding && encoding !== "identity")
      || (length !== null && Number(length) !== expected.length)) throw invalid;

    // 길이 헤더가 없는 응답도 원본 크기까지만 대조한다.
    let offset = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const end = offset + value.length;
      if (end > expected.length || Buffer.compare(value, expected.subarray(offset, end)) !== 0) throw invalid;
      offset = end;
    }
    if (offset !== expected.length) throw invalid;
  } finally {
    await reader.cancel();
  }
}

// Read a nonce through the same route and volume as a published replay. Interrupted
// probes use the ordinary UUID layout so orphan retention can collect them.
export async function probeReplay(root: string, origin: string, web: string, signal: AbortSignal) {
  const id = randomUUID();
  const directory = join(root, id);
  const file = join(directory, "falls.json");
  const body = Buffer.from(JSON.stringify(randomUUID()));
  await checkVolume(root);
  await mkdir(directory);
  try {
    await writeFile(file, body, { flag: "wx", signal });
    await verifyPublicFile(new URL(`/api/replays/${id}/falls.json`, origin).href, body, signal, web);
  } finally {
    await unlink(file).catch(() => {});
    await rmdir(directory);
  }
}

type FileData = { name: ReplayFile; body: Uint8Array };

function createStorage(env: Record<string, string | undefined>) {
  function required(name: string) {
    const value = env[name];
    if (!value?.trim()) throw new Error("Missing race storage configuration.");
    return value;
  }

  const root = replayVolume(env);
  if (root) {
    const origin = new URL(baseUrl(required("RACE_INTERNAL_ORIGIN")));
    if (origin.pathname !== "/") throw new Error("Expected an internal web origin.");
    return {
      root,
      close() {},
      async write(files: FileData[], signal: AbortSignal) {
        await checkVolume(root);
        const id = randomUUID();
        const staging = join(root, ".tmp-" + id);
        await mkdir(staging);
        for (const { name, body } of files) {
          await writeFile(join(staging, name), body, { flag: "wx", signal });
        }
        signal.throwIfAborted();
        await rename(staging, join(root, id));
        return { prefix: `/api/replays/${id}/`, verifyBase: origin.href };
      },
    };
  }

  const publicBase = baseUrl(required("RACE_PUBLIC_BASE_URL"));
  const bucket = required("RACE_S3_BUCKET");
  const client = new S3Client({
    endpoint: baseUrl(required("RACE_S3_ENDPOINT")),
    region: required("RACE_S3_REGION"),
    credentials: {
      accessKeyId: required("RACE_S3_ACCESS_KEY_ID"),
      secretAccessKey: required("RACE_S3_SECRET_ACCESS_KEY"),
    },
    forcePathStyle: true,
    maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED",
  });

  return {
    root,
    close: () => client.destroy(),
    async write(files: FileData[], signal: AbortSignal) {
      const prefix = `races/${randomUUID()}/`;
      await Promise.all(files.map(({ name, body }) => client.send(new PutObjectCommand({
        Bucket: bucket, Key: prefix + name, ContentType: replayFiles[name].type, Body: body,
      }), { abortSignal: signal })));
      return { prefix: new URL(prefix, publicBase).href, verifyBase: publicBase };
    },
  };
}

export function createPublisher(env: Record<string, string | undefined>, execute = runRace) {
  const storage = createStorage(env);
  async function compute(job: Preparation, timeoutMs: number, signal: AbortSignal): Promise<VerifiedRace> {
    const trackConfig = resolveTrackSettings(job.input.track, job.trackConfig);
    if (job.input.trackConfig !== undefined && !isDeepStrictEqual(job.input.trackConfig, trackConfig)) {
      throw new Error("Track settings changed.");
    }
    const output = await execute({ ...job.input, trackConfig }, timeoutMs, signal);
    signal.throwIfAborted();
    const { prepared, falls, external, strongCollisions, impactTicks } = await verifyOutput(job, output);
    signal.throwIfAborted();
    return { result: prepared, replay: output.replayGzip, falls, external, strongCollisions, impactTicks };
  }

  async function prepare(job: Preparation, timeoutMs: number, signal: AbortSignal): Promise<Publication> {
    if (job.token) throw new Error("Private preparation cannot be published.");
    // Only legacy rounds combine simulation and publication.
    const { result, replay, falls, external, strongCollisions, impactTicks } =
      job.verified ?? await compute(job, timeoutMs, signal);
    signal.throwIfAborted();
    const files: FileData[] = [
      { name: "replay.gz", body: replay },
      { name: "falls.json", body: falls },
    ];
    if (external) files.push({ name: "collisions.json", body: external });
    const { prefix, verifyBase } = await storage.write(files, signal);
    signal.throwIfAborted();
    await Promise.all(files.map(({ name, body }) =>
      verifyPublicFile(new URL(prefix + name, verifyBase).href, body, signal)));
    signal.throwIfAborted();
    return { replayUrl: prefix + "replay.gz", fallsUrl: prefix + "falls.json", result, strongCollisions, impactTicks };
  }

  return { compute, prepare, close: storage.close, volume: storage.root };
}
