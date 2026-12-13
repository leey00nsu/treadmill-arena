import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { decodeReplayGzip } from "../../shared/replay/decode-replay";
import { MAX_COLLISION_BYTES, validCollisions } from "../../shared/replay/collisions";
import { MAX_FALL_BYTES, publicFalls } from "../../shared/replay/falls";
import { raceTiming } from "../../shared/replay/timing";
import { getTrackSettings } from "../../shared/replay/track";
import { runRace, type RaceOutput } from "../race-simulation/server";
import { validateResults } from "../race-simulation/validate-results";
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
  const expected = { track: trackConfig, racerIds: replay.racerIds, ...raceTiming(replay.endTick), rankings, eliminations, falls };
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
  const inline = Buffer.from(JSON.stringify(publicFalls(result)));
  if (inline.length <= MAX_FALL_BYTES) return { strongCollisions, falls: inline };

  const marked = Buffer.from(JSON.stringify({ ...publicFalls({ racerIds, endTick, falls }), collisionsExternal: true }));
  if (!collisions || marked.length > MAX_FALL_BYTES) throw new Error("Oversized falls file.");
  const external = Buffer.from(JSON.stringify({ racerIds, endTick, collisions }));
  if (external.length > MAX_COLLISION_BYTES) throw new Error("Oversized collision file.");
  return { strongCollisions, falls: marked, external };
}

async function verifyPublicFile(url: string, expected: Uint8Array, signal: AbortSignal) {
  const response = await fetch(url, {
    redirect: "error", headers: { "Accept-Encoding": "identity" }, signal,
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

export function createPublisher(env: Record<string, string | undefined>, execute = runRace) {
  function required(name: string) {
    const value = env[name];
    if (!value?.trim()) throw new Error("Missing race storage configuration.");
    return value;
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

  async function prepare(job: Preparation, timeoutMs: number, signal: AbortSignal): Promise<Publication> {
    if (!isDeepStrictEqual(job.trackConfig, getTrackSettings(job.input.track))) {
      throw new Error("Track settings changed.");
    }
    const output = await execute(job.input, timeoutMs, signal);
    signal.throwIfAborted();
    const { prepared, falls, external, strongCollisions } = await verifyOutput(job, output);
    signal.throwIfAborted();
    const prefix = `races/${randomUUID()}/`;
    const files = [
      { Key: prefix + "replay.gz", ContentType: "application/gzip", Body: output.replayGzip },
      { Key: prefix + "falls.json", ContentType: "application/json", Body: falls },
    ];
    if (external) files.push({ Key: prefix + "collisions.json", ContentType: "application/json", Body: external });
    await Promise.all(files.map((file) => client.send(
      new PutObjectCommand({ Bucket: bucket, ...file }), { abortSignal: signal },
    )));
    signal.throwIfAborted();
    const urls = files.map(({ Key }) => new URL(Key, publicBase).href);
    await Promise.all(files.map(({ Body }, i) => verifyPublicFile(urls[i], Body, signal)));
    return { replayUrl: urls[0], fallsUrl: urls[1], result: prepared, strongCollisions };
  }

  return { prepare, close: () => client.destroy() };
}
