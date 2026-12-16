import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, truncate, utimes, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { GET } from "../src/app/api/replays/[id]/[file]/route";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { runRaceLoop } from "../src/features/race-lifecycle/loop";
import { inputHash, packRace, unpackRace } from "../src/features/race-lifecycle/preparation";
import { createPublisher } from "../src/features/race-lifecycle/publication";
import { pruneReplayVolume } from "../src/features/race-lifecycle/replay-retention";
import type { Preparation, Publication } from "../src/features/race-lifecycle/store";
import type { RaceInput, RaceOutput } from "../src/features/race-simulation/server";
import { decodeExternalCollisions, type CollisionRow } from "../src/shared/replay/collisions";
import { decodeReplayGzip } from "../src/shared/replay/decode-replay";
import { decodeFalls } from "../src/shared/replay/falls";
import { getTrackSettings } from "../src/shared/replay/track";

const { runRace }: typeof import("../src/features/race-simulation/server") =
  createRequire(import.meta.url)("../out/race/features/race-simulation/server.js");
const input: RaceInput = { entrants: getBaseRacerSeedRows().slice(0, 8), track: "STANDARD", seed: 0 };
const first: Preparation = {
  input, raceId: "race", attempt: 1, trackConfig: getTrackSettings(input.track),
  monotonicDeadline: 4000, expiresAt: new Date(4000),
};
const second: Preparation = { ...first, attempt: 2, monotonicDeadline: 14000, expiresAt: new Date(14000) };
let original: RaceOutput;

async function listen(t: TestContext, handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>) {
  const handlers: Promise<void>[] = [];
  const errors: unknown[] = [];
  const server = createServer((req, res) => {
    handlers.push(handle(req, res).catch(error => {
      errors.push(error);
      res.destroy();
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    });
    await Promise.all(handlers);
    if (errors.length) throw new AggregateError(errors, "HTTP fixture failed");
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return "http://127.0.0.1:" + address.port;
}

// 쓰기·공개 읽기 경로가 다른 저장소에서 외부에 보인 요청과 바이트만 기록한다.
async function storage(t: TestContext, fault?: (request: string, res: ServerResponse) => boolean) {
  const files = new Map<string, Buffer>();
  const requests: string[] = [];
  const endpoint = await listen(t, async (req, res) => {
    const path = new URL(req.url!, "http://localhost").pathname;
    const key = path.split("/").slice(2).join("/");
    const request = req.method + " " + path;
    requests.push(request);
    if (req.method === "PUT") {
      assert.ok(path.startsWith("/bucket/races/"));
      assert.ok(req.headers.authorization);
      assert.equal(req.headers["content-encoding"], undefined);
      const chunks = [];
      try {
        for await (const chunk of req) chunks.push(chunk);
      } catch (error) {
        // 다른 PUT이 먼저 실패하면 아직 읽고 있는 병렬 요청도 취소된다.
        if (!req.complete && req.destroyed && error instanceof Error && "code" in error && error.code === "ECONNRESET") return;
        throw error;
      }
      if (fault?.(request, res)) return;
      files.set(key, Buffer.concat(chunks));
      res.end();
    } else {
      assert.equal(req.method, "GET");
      assert.ok(path.startsWith("/public/races/"));
      assert.equal(req.headers.authorization, undefined);
      if (fault?.(request, res)) return;
      const body = files.get(key);
      assert.ok(body);
      res.write(body.subarray(0, 10));
      res.end(body.subarray(10));
    }
  });
  const env = {
    RACE_S3_ENDPOINT: endpoint, RACE_S3_BUCKET: "bucket", RACE_S3_REGION: "us-east-1",
    RACE_S3_ACCESS_KEY_ID: "test", RACE_S3_SECRET_ACCESS_KEY: "test", RACE_PUBLIC_BASE_URL: endpoint + "/public",
  };
  function publisher(execute: typeof runRace) {
    const instance = createPublisher(env, execute);
    t.after(instance.close);
    return instance.prepare;
  }
  return { publisher, requests, files, env };
}

test.before(async () => {
  original = await runRace(input);
});

test("게시된 두 파일이 같은 출전자와 종료 틱의 워커 원본이고 연장도 관전 시간으로 끝난다", async (t) => {
  const { publisher, files, requests } = await storage(t);
  for (const [seed, endTick, ms] of [[0, 3220, 53667], [52, 5174, 68745], [22, 5400, 70000]]) {
    const trackConfig = getTrackSettings(input.track, "v2");
    const job = { ...first, trackConfig, input: { ...input, trackConfig, seed } };
    const output = await runRace(job.input);
    const prepare = publisher(async () => output);
    const { replayUrl, fallsUrl, result } = await prepare(job, 4000, AbortSignal.timeout(4000));
    const bytes = (url: string) => files.get(new URL(url).pathname.slice("/public/".length))!;
    assert.deepEqual(bytes(replayUrl), Buffer.from(output.replayGzip));
    const replay = await decodeReplayGzip(bytes(replayUrl));
    assert.deepEqual(replay.racerIds, input.entrants.map(({ id }) => id));
    assert.equal(replay.endTick, endTick);
    assert.equal(Math.ceil(replay.viewingDurationSeconds * 1000), ms);
    const published = JSON.parse(bytes(fallsUrl).toString());
    const { collisions, ...prepared } = output.result;
    assert.ok(collisions?.length);
    assert.deepEqual(published, {
      collisions,
      racerIds: replay.racerIds, propIds: replay.racerIds, endTick,
      falls: output.result.falls.map((fall) => ({ ...fall, propId: fall.racerId })),
    });
    const decoded = decodeFalls(published, replay);
    assert.deepEqual(decoded.falls, output.result.falls);
    assert.equal(decoded.collisions?.length, collisions.length);
    // 첫 충격이 레일일 수도 있으므로 실제 레이서끼리 부딪힌 행을 비교한다.
    const index = collisions.findIndex(row => row[2] >= 0);
    assert.ok(index >= 0);
    const [tick, a, b, x, y, z, strength100] = collisions[index];
    assert.deepEqual(decoded.collisions?.[index], {
      tick, racerId: replay.racerIds[a], target: { kind: "racer", racerId: replay.racerIds[b] },
      point: { x: x / 100, y: y / 100, z: z / 100 }, strength100,
    });
    assert.ok(!("propIds" in result) && result.falls.every((fall) => !("propId" in fall)));
    assert.deepEqual(result, prepared);
    for (const url of [replayUrl, fallsUrl]) assert.ok(requests.includes("GET " + new URL(url).pathname));
  }
  assert.equal(files.size, 6);
  assert.equal(requests.length, 12);
});

test("설정·출전 순서·시각·순위·탈락·낙하 또는 Gzip이 어긋난 자료는 PUT 전에 거부한다", async (t) => {
  const { publisher, requests } = await storage(t);
  let output = original;
  const prepare = publisher(async () => output);
  const signal = AbortSignal.timeout(4000);
  await assert.rejects(prepare({ ...first, trackConfig: getTrackSettings("BRAWL") }, 4000, signal));
  const defects: ((data: RaceOutput) => void)[] = [
    (data) => { data.result.track = getTrackSettings("STEEP_INCLINE"); },
    (data) => data.result.racerIds.reverse(),
    (data) => data.result.endTick++,
    (data) => data.result.rankings[0].rank++,
    (data) => data.result.eliminations[0].tick++,
    (data) => data.result.falls.pop(),
    (data) => { Object.assign(data.result.falls[0].samples[0], { padding: " ".repeat(512 * 1024) }); },
    (data) => data.result.collisions!.reverse(),
    (data) => { data.result.collisions = [[1, 0, 8, 1, 2, 3, 150]]; },
    (data) => { data.result.collisions = [[1, 0, 1, 1, 2, 3, 29]]; },
    (data) => {
      // 경기 종료 전이지만 이미 탈락한 레이서와의 충돌은 허용하지 않는다.
      const { racerId, tick } = data.result.eliminations[0];
      const lane = data.result.racerIds.indexOf(racerId);
      const other = lane === 0 ? 1 : 0;
      data.result.collisions = [[tick + 1, Math.min(lane, other), Math.max(lane, other), 1, 2, 3, 150]];
    },
    (data) => data.replayGzip[0]++,
  ];
  for (const defect of defects) {
    output = structuredClone(original);
    defect(output);
    await assert.rejects(prepare(first, 4000, signal));
  }
  assert.deepEqual(requests, []);
});

function observer(initial = first, retry = second) {
  const stop = new AbortController();
  const failed: number[] = [];
  const published: Publication[] = [];
  let calls = 0;
  let now = 0;
  const store: Parameters<typeof runRaceLoop>[0] = {
    async advance() {
      if (++calls === 1) return initial;
      if (calls === 2 && now > initial.monotonicDeadline && now < retry.monotonicDeadline) return retry;
      stop.abort();
      return null;
    },
    async fail(job) {
      failed.push(job.attempt);
      if (job.attempt === 1) return retry;
      stop.abort();
      return null;
    },
    async publish(job, publication) {
      published.push(publication);
      stop.abort();
      return true;
    },
  };
  return {
    stop, failed, published, setTime: (ms: number) => { now = ms; },
    run: (prepare: Parameters<typeof runRaceLoop>[1]) => runRaceLoop(store, prepare, stop.signal, () => now),
  };
}

test("잠금이 풀린 후 재시도 권한을 받으면 커밋 이후 남은 시간만 한 번 계산한다", async () => {
  let now = 11_500;
  const stop = new AbortController();
  const budgets: number[] = [];
  let published = false;
  await runRaceLoop({
    async advance() {
      if (now !== 11_500) {
        stop.abort();
        return null;
      }
      // DB 잠금 대기 1300ms, 시각 확인부터 커밋 응답까지 10ms.
      now = 12_810;
      return second;
    },
    async fail() { throw new Error("예상하지 못한 재시도 실패"); },
    async publish() {
      published = true;
      stop.abort();
      return true;
    },
  }, async (_, budget) => {
    budgets.push(budget);
    now = 13_600;
    return { result: original.result, replayUrl: "replay", fallsUrl: "falls" };
  }, stop.signal, () => now);
  assert.deepEqual(budgets, [1190]);
  assert.equal(published, true);
});

for (const failure of ["워커", "PUT", "GET"]) {
  test(`${failure} 실패 후 같은 입력으로 한 번만 재시도하고 두 번째 자료만 채택한다`, async (t) => {
    const loop = observer();
    const inputs: RaceInput[] = [];
    const { publisher, requests } = await storage(t, (request, res) => {
      if (inputs.length !== 1 || !request.startsWith(failure) || !request.endsWith("/falls.json")) return false;
      res.writeHead(503).end();
      return true;
    });
    const prepare = publisher(async (data) => {
      inputs.push(data);
      if (failure === "워커" && inputs.length === 1) throw new Error("worker failure");
      return original;
    });
    await loop.run(prepare);
    const saved = { ...input, trackConfig: first.trackConfig };
    assert.deepEqual(inputs, [saved, saved]);
    assert.deepEqual(loop.failed, [1]);
    assert.equal(loop.published.length, 1);
    const puts = requests.filter((request) => request.startsWith("PUT"));
    assert.equal(puts.length, failure === "워커" ? 2 : 4);
    assert.equal(new Set(puts).size, puts.length);
    assert.ok(puts.slice(-2).includes("PUT " + new URL(loop.published[0].fallsUrl).pathname.replace("/public/", "/bucket/")));
  });
}

test("두 번 모두 공개 바이트가 손상되면 예약 없이 실패한다", async (t) => {
  const loop = observer();
  const { publisher, requests } = await storage(t, (request, res) => {
    if (!request.startsWith("GET") || !request.endsWith("/replay.gz")) return false;
    const bytes = Buffer.from(original.replayGzip);
    bytes[bytes.length - 1] ^= 1;
    res.end(bytes);
    return true;
  });
  await loop.run(publisher(async () => original));
  assert.deepEqual(loop.failed, [1, 2]);
  assert.equal(loop.published.length, 0);
  assert.equal(requests.filter((r) => r.startsWith("PUT")).length, 4);
});

test("낙하 파일 하나가 멈추면 시한에 전송을 중단하고 남은 시간만 사용한다", { timeout: 20_000 }, async (t) => {
  const loop = observer();
  const budgets: number[] = [];
  const abortedAtClose = Promise.withResolvers<boolean>();
  let firstSignal: AbortSignal | undefined;
  let abortedAfterMs = 0;
  let hanging: ServerResponse | undefined;
  const { publisher, files } = await storage(t, (request, res) => {
    if (hanging || !request.startsWith("GET") || !request.endsWith("/falls.json")) return false;
    hanging = res;
    res.once("close", () => abortedAtClose.resolve(firstSignal?.aborted === true));
    // 올바른 첫 바이트만 보내 검증 실패 없이 실제 전송 기한까지 기다린다.
    res.write(files.get(request.slice("GET /public/".length))!.subarray(0, 1));
    loop.setTime(4001);
    return true;
  });
  const startedAt = performance.now();
  await loop.run(publisher(async (_, budget, signal) => {
    if (!firstSignal) {
      assert.ok(signal);
      firstSignal = signal;
      signal.addEventListener("abort", () => { abortedAfterMs = performance.now() - startedAt; }, { once: true });
    }
    budgets.push(budget!);
    return original;
  }));
  assert.deepEqual(budgets, [4000, 9999]);
  assert.ok(hanging);
  assert.equal(await abortedAtClose.promise, true);
  // 정리 중의 abort와 실제 기한 만료를 구분하고 타이머 반올림만 허용한다.
  assert.ok(abortedAfterMs >= 4000 - 5, `premature abort at ${abortedAfterMs} ms`);
  assert.ok(hanging.destroyed && !hanging.writableEnded);
  assert.deepEqual(loop.failed, []);
  assert.equal(loop.published.length, 1);
});

test("두 번의 기한이 지난 뒤 도착한 성공으로 취소를 번복하지 않는다", async () => {
  const loop = observer(
    { ...first, monotonicDeadline: 10, expiresAt: new Date(10) },
    { ...second, monotonicDeadline: 21, expiresAt: new Date(21) },
  );
  const attempts: number[] = [];
  const pending: PromiseWithResolvers<Publication>[] = [];
  await loop.run(job => {
    attempts.push(job.attempt);
    loop.setTime(job.monotonicDeadline + 1);
    const late = Promise.withResolvers<Publication>();
    pending.push(late);
    return late.promise;
  });
  assert.deepEqual(attempts, [1, 2]);
  assert.deepEqual(loop.published, []);
  assert.deepEqual(loop.failed, []);
  for (const late of pending) late.resolve({ result: original.result, replayUrl: "late", fallsUrl: "late" });
  await Promise.all(pending.map(late => late.promise));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(loop.published, []);
  assert.deepEqual(loop.failed, []);
});

test("종료 신호가 계산 중인 실제 워커를 중단하고 재시도 권한을 소비하지 않는다", async () => {
  const loop = observer();
  const worker = once(process, "worker");
  const done = loop.run(async (job, budget, signal) => {
    await runRace(job.input, budget, signal);
    throw new Error("Unexpected worker completion.");
  });
  const [thread] = await worker;
  const exit = once(thread, "exit");
  loop.stop.abort();
  await Promise.all([done, exit]);
  assert.equal(thread.threadId, -1);
  assert.deepEqual(loop.failed, []);
  assert.deepEqual(loop.published, []);
});

test("충돌 기록이 없는 이전 워커도 두 파일과 기존 레이서 별칭을 그대로 게시한다", async t => {
  const { publisher, files } = await storage(t);
  const legacy = structuredClone(original);
  delete legacy.result.collisions;
  const prepare = publisher(async () => legacy);
  const { result, impactTicks } = await prepare(first, 4000, AbortSignal.timeout(4000));
  assert.deepEqual(impactTicks, []);
  assert.deepEqual(result, legacy.result);
  assert.equal(files.size, 2);
  const json = JSON.parse([...files].find(([key]) => key.endsWith("/falls.json"))![1].toString());
  assert.ok(!("collisions" in json) && !("collisionsExternal" in json));
  assert.deepEqual(json.propIds, result.racerIds);
  assert.deepEqual(decodeFalls(json, result).falls, result.falls);
});

// 첫 탈락 전에 각 틱의 가능한 52쌍을 순서대로 채운다.
function withRows(count: number) {
  const collisions: CollisionRow[] = [];
  for (let tick = 1; tick < original.result.eliminations[0].tick; tick++) {
    for (let a = 0; a < 8; a++) {
      for (let b = -3; b < 8; b++) {
        if (b >= 0 && b <= a) continue;
        collisions.push([tick, a, b, -32768, 32767, -12345, 65535]);
        if (collisions.length === count) return { ...original, result: { ...original.result, collisions } };
      }
    }
  }
  throw new Error("Fixture too large.");
}

for (const count of [4097, 18000]) {
  test(`${count}건을 크기에 맞게 게시하고 전수 복원하며 DB 결과에는 포함하지 않는다`, async t => {
    const { publisher, files } = await storage(t);
    const output = withRows(count);
    const { result, fallsUrl, impactTicks } = await publisher(async () => output)(first, 4000, AbortSignal.timeout(4000));
    assert.deepEqual(impactTicks, Array.from({ length: Math.ceil(count / 52) }, (_, i) => i + 1));
    assert.ok(!("collisions" in result));
    const path = new URL(fallsUrl).pathname.slice("/public/".length);
    const body = files.get(path)!;
    assert.ok(body.byteLength <= 512 * 1024);
    const json = JSON.parse(body.toString());
    assert.deepEqual(json.propIds, result.racerIds);
    const decoded = decodeFalls(json, result);
    let events = decoded.collisions;
    if (count === 4097) {
      assert.equal(files.size, 2);
      assert.deepEqual(json.collisions, output.result.collisions);
    } else {
      assert.equal(files.size, 3);
      assert.ok(!("collisions" in json) && decoded.collisionsExternal);
      const external = files.get(path.replace("falls.json", "collisions.json"))!;
      assert.ok(external.length > 512 * 1024);
      const payload = JSON.parse(external.toString());
      assert.deepEqual(payload, {
        racerIds: result.racerIds, endTick: result.endTick, collisions: output.result.collisions,
      });
      events = decodeExternalCollisions(payload, decoded);
    }
    assert.equal(events?.length, count);
    for (const [i, [tick, a, b]] of output.result.collisions.entries()) {
      assert.deepEqual(events![i], {
        tick, racerId: result.racerIds[a], point: { x: -327.68, y: 327.67, z: -123.45 }, strength100: 65535,
        target: b < 0 ? { kind: ["leftRail", "rightRail", "bumper"][-b - 1] }
          : { kind: "racer", racerId: result.racerIds[b] },
      });
    }
  });
}

test("파일 분리와 관계없이 같은 강도 경계와 틱 중복 제거를 적용한다", async t => {
  const { publisher } = await storage(t);
  for (const count of [4097, 18000]) {
    const output = withRows(count);
    for (const row of output.result.collisions) row[6] = row[0] === 20 ? 600 : row[0] === 50 ? 601 : 599;
    const publication = await publisher(async () => output)(first, 4000, AbortSignal.timeout(4000));
    assert.deepEqual(publication.impactTicks, [20, 50]);
    assert.ok(!("impactTicks" in publication.result));
  }
});

test("별도 충돌 파일의 공개 바이트 하나가 다르면 게시를 거부한다", async t => {
  const { publisher, files } = await storage(t, (request, res) => {
    if (!request.startsWith("GET ") || !request.endsWith("/collisions.json")) return false;
    const bytes = Buffer.from(files.get(request.slice("GET /public/".length))!);
    bytes[bytes.length - 2] ^= 1;
    res.end(bytes);
    return true;
  });
  const prepare = publisher(async () => withRows(18000));
  await assert.rejects(prepare(first, 4000, AbortSignal.timeout(4000)), /Invalid public replay file/);
});

async function volume(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "race-volume-"));
  const env = { RACE_STORAGE_MODE: "volume", RACE_VOLUME_DIR: root };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  t.after(() => rm(root, { recursive: true, force: true }));
  return env;
}

function getFile(id: string, file: string) {
  return GET(new Request("http://localhost/api/replays/" + id + "/" + file), {
    params: Promise.resolve({ id, file }),
  });
}

test("볼륨 모드는 저장 위치와 내부 웹 주소가 명시된 경우에만 실행한다", () => {
  const env = { RACE_STORAGE_MODE: "volume", RACE_INTERNAL_ORIGIN: "http://localhost" };
  for (const RACE_VOLUME_DIR of [undefined, "", ".", "/"]) {
    assert.throws(() => createPublisher({ ...env, RACE_VOLUME_DIR }));
  }
  assert.throws(() => createPublisher({ ...env, RACE_VOLUME_DIR: "/data", RACE_INTERNAL_ORIGIN: undefined }));
  assert.throws(() => createPublisher({ RACE_STORAGE_MODE: "unknown" }));
});

test("볼륨에서 전체 파일을 함께 공개하고 손상된 첫 응답은 버린 뒤 새 UUID로 게시한다", async t => {
  const output = withRows(18000);
  const loop = observer();
  const ids = new Set<string>();
  const requests: string[] = [];
  const endpoint = await listen(t, async (req, res) => {
    const [, api, replays, id, file] = req.url!.split("/");
    assert.equal(api + "/" + replays, "api/replays");
    ids.add(id);
    requests.push(req.url!);
    assert.deepEqual((await readdir(join(env.RACE_VOLUME_DIR, id))).sort(), ["collisions.json", "falls.json", "replay.gz"]);
    const response = await getFile(id, file);
    assert.equal(response.status, 200);
    const body = Buffer.from(await response.arrayBuffer());
    if (ids.size === 1 && file === "collisions.json") body[0] ^= 1;
    res.writeHead(200, Object.fromEntries(response.headers)).end(body);
  });
  // 서버와 진행 중인 요청을 정리한 뒤 임시 볼륨을 삭제하도록 순서대로 등록한다.
  const env = await volume(t);
  const publisher = createPublisher({ ...env, RACE_INTERNAL_ORIGIN: endpoint }, async () => output);
  t.after(publisher.close);
  await loop.run(publisher.prepare);
  assert.deepEqual(loop.failed, [1]);
  assert.equal(loop.published.length, 1);
  assert.equal(ids.size, 2);
  const id = [...ids][1];
  const prefix = `/api/replays/${id}/`;
  assert.equal(loop.published[0].replayUrl, prefix + "replay.gz");
  assert.equal(loop.published[0].fallsUrl, prefix + "falls.json");
  for (const name of ["replay.gz", "falls.json", "collisions.json"]) assert.ok(requests.includes(prefix + name));
  const response = await getFile(id, "replay.gz");
  assert.equal(response.headers.get("content-type"), "application/gzip");
  assert.equal(response.headers.get("content-encoding"), null);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(output.replayGzip));
  const { racerIds, endTick, collisions } = output.result;
  assert.deepEqual(await (await getFile(id, "collisions.json")).json(), { racerIds, endTick, collisions });
  const falls = decodeFalls(await (await getFile(id, "falls.json")).json(), output.result);
  assert.ok(falls.collisionsExternal);
  assert.deepEqual(falls.falls, output.result.falls);
});

test("미완성 경로, 경로 이탈, 링크, 크기 초과와 미등록 파일은 제공하지 않는다", async t => {
  const { RACE_VOLUME_DIR: root } = await volume(t);
  const id = randomUUID();
  const link = randomUUID();
  const tmp = ".tmp-" + randomUUID();
  await mkdir(join(root, id));
  await mkdir(join(root, tmp));
  await symlink(join(root, id), join(root, link));
  await writeFile(join(root, tmp, "falls.json"), "{}");
  await writeFile(join(root, id, "other.json"), "{}");
  await writeFile(join(root, id, "falls.json"), "{}");
  await symlink(join(root, id, "falls.json"), join(root, id, "replay.gz"));
  assert.equal((await getFile(id, "falls.json")).status, 200);
  for (const [dir, file] of [[id, "other.json"], [id, "replay.gz"], [id, "../" + id + "/falls.json"],
    [id, "constructor"], [link, "falls.json"], [tmp, "falls.json"], [id + "/.", "falls.json"]]) {
    assert.equal((await getFile(dir, file)).status, 404);
  }
  await truncate(join(root, id, "falls.json"), 512 * 1024 + 1);
  assert.equal((await getFile(id, "falls.json")).status, 404);
});

test("DB 종료·취소 24시간 경계와 미게시 파일 참조를 재확인하고 링크와 외부 경로는 보존한다", async t => {
  const { RACE_VOLUME_DIR: root } = await volume(t);
  const cutoff = new Date("2026-01-01T00:00:00Z");
  const recent = new Date(cutoff.getTime() + 1);
  const signal = new AbortController().signal;
  async function make(prefix = "", modified = cutoff) {
    const name = prefix + randomUUID();
    const directory = join(root, name);
    await mkdir(directory);
    await writeFile(join(directory, "falls.json"), "{}");
    await utimes(join(directory, "falls.json"), modified, modified);
    await utimes(directory, cutoff, cutoff);
    return name;
  }
  const finished = await make(), cancelled = await make(), early = await make(), active = await make();
  const external = await make(), pending = await make(".tmp-"), orphan = await make(), publishing = await make();
  // 일부 볼륨은 수정 시각을 초 단위로 저장한다. 경기 시각은 위에서 1ms까지 구분한다.
  const fresh = await make(".tmp-", new Date(cutoff.getTime() + 1000));
  const unknown = await make("old-"), linked = await make(), resumed = await make(".tmp-");
  const vanished = await make(".tmp-");
  const extra = await make();
  await writeFile(join(root, extra, "other.json"), "{}");
  await symlink(join(root, active, "falls.json"), join(root, linked, "replay.gz"));
  function ref(id: string, status = "FINISHED", at = cutoff, origin = "") {
    const prefix = origin + "/api/replays/" + id + "/";
    return { status, finishedAt: status === "FINISHED" ? at : null, cancelledAt: status === "CANCELLED" ? at : null,
      replayUrl: prefix + "replay.gz", fallsUrl: prefix + "falls.json" };
  }
  const references = [ref(finished), ref(cancelled, "CANCELLED"), ref(early, "FINISHED", recent),
    ref(active, "RACING"), ref(external, "FINISHED", cutoff, "https://example.org"), ref(linked), ref(extra)];
  const before = (await readdir(root)).sort();
  await assert.rejects(pruneReplayVolume(root, async () => { throw new Error("DB unavailable"); }, signal));
  assert.deepEqual((await readdir(root)).sort(), before);
  let reads = 0;
  await pruneReplayVolume(root, async ids => {
    if (++reads === 1) {
      await rm(join(root, vanished), { recursive: true });
      return { cutoff, references };
    }
    assert.deepEqual(ids.sort(), [finished, cancelled, pending.slice(5), orphan, publishing, resumed.slice(5)].sort());
    await writeFile(join(root, resumed, "replay.gz"), "new");
    return { cutoff, references: [...references, ref(publishing, "LOCKED")] };
  }, signal);
  assert.equal(reads, 2);
  assert.deepEqual((await readdir(root)).sort(), [early, active, external, publishing, fresh, unknown, linked, extra, resumed].sort());
  assert.equal(await readFile(join(root, linked, "replay.gz"), "utf8"), "{}");
});

test("편성 시점의 설정만 워커에 전달하고 미등록 조합은 계산 전에 차단한다", async t => {
  const { publisher, requests } = await storage(t);
  const previous = getTrackSettings("STANDARD", "legacy");
  const current = getTrackSettings("STANDARD");
  let calls = 0;
  const prepare = publisher(async (job, timeout, signal) => {
    calls++;
    assert.deepEqual(job.trackConfig, previous);
    return runRace(job, timeout, signal);
  });
  const signal = AbortSignal.timeout(10000);
  for (const trackConfig of [
    { ...previous, beltFriction: current.beltFriction },
    { ...current, beltFriction: previous.beltFriction },
    { ...current, version: 99 } as unknown as typeof current,
  ]) {
    await assert.rejects(prepare({ ...first, trackConfig }, 4000, signal), /Invalid race track settings/);
  }
  await assert.rejects(prepare({ ...first, input: { ...input, trackConfig: previous } }, 4000, signal));
  assert.equal(calls, 0);
  assert.deepEqual(requests, []);
  const older = getBaseRacerSeedRows("base");
  const entrants = input.entrants.map((r, i) => {
    const { mass, friction, restitution } = older[i];
    return { ...r, mass, friction, restitution };
  });
  const { result } = await prepare({ ...first, input: { ...input, entrants }, trackConfig: previous }, 4000, signal);
  assert.equal(calls, 1);
  assert.deepEqual(result.track, previous);
  assert.equal(result.endTick, 2131);
});

test("베팅 중 한 번 검증한 원본만 복구하여 첫 GET 불일치 뒤 새 경로로 재게시한다", async t => {
  let executions = 0;
  let mismatch = true;
  const { env, requests, files } = await storage(t, (request, res) => {
    if (!mismatch || !request.startsWith("GET") || !request.endsWith("/falls.json")) return false;
    mismatch = false;
    res.end("wrong");
    return true;
  });
  const job = { ...first, token: randomUUID(), monotonicDeadline: 30000 };
  const execute = async () => { executions++; return withRows(18000); };
  const worker = createPublisher(env, execute);
  const signal = AbortSignal.timeout(10000);
  const hash = inputHash(job.raceId, job.input);
  const saved = packRace(hash, await worker.compute(job, 30000, signal));
  await assert.rejects(worker.prepare(job, 30000, signal));
  worker.close();
  assert.deepEqual(requests, []);
  assert.equal(unpackRace(hash, saved.payload.slice(1), saved.checksum), undefined);
  assert.equal(unpackRace(hash, saved.payload, "bad"), undefined);
  assert.equal(unpackRace(inputHash("other", input), saved.payload, saved.checksum), undefined);
  assert.equal(unpackRace(inputHash(job.raceId, { ...input, seed: 1 }), saved.payload, saved.checksum), undefined);
  const restored = unpackRace(hash, saved.payload, saved.checksum);
  assert.ok(restored?.external);
  const incomplete = packRace(hash, { ...restored, external: undefined });
  assert.equal(unpackRace(hash, incomplete.payload, incomplete.checksum), undefined);
  const retry = { ...first, verified: restored, monotonicDeadline: 2000, expiresAt: new Date(2000) };
  const publisher = createPublisher(env, execute);
  t.after(publisher.close);
  const loop = observer(retry, { ...retry, attempt: 2 });
  await loop.run(publisher);
  assert.equal(executions, 1);
  assert.deepEqual(loop.failed, [1]);
  assert.equal(loop.published.length, 1);
  assert.equal(new Set([...files.keys()].map(k => k.split("/")[1])).size, 2);
  assert.equal(files.size, 6);
  for (const [path, bytes] of files) {
    const expected: Uint8Array = path.endsWith("replay.gz") ? Buffer.from(original.replayGzip)
      : path.endsWith("falls.json") ? restored.falls : restored.external;
    assert.deepEqual(bytes, expected);
  }
});

test("종료 신호나 작업 권한 상실 시 응답하지 않는 비공개 워커를 중단한다", async () => {
  for (const shutdown of [false, true]) {
    const stop = new AbortController();
    let calls = 0;
    let aborted = false;
    await runRaceLoop({
      async advance() {
        if (++calls === 1) return { ...first, token: "private" };
        stop.abort();
        return null;
      },
      async active() { return false; },
      async complete() { throw new Error("Unexpected completion"); },
      async fail() { throw new Error("Unexpected retry"); },
      async publish() { throw new Error("Unexpected publication"); },
    }, {
      async compute(_, budget, signal) {
        assert.equal(budget, 4000);
        signal.addEventListener("abort", () => { aborted = true; });
        if (shutdown) stop.abort();
        return new Promise(() => {});
      },
      async prepare() { throw new Error("Unexpected PUT"); },
    }, stop.signal, () => 0);
    assert.equal(aborted, true);
  }
});

test("혼합 참조와 삭제 직전 인계를 보호하고 재시작하면 만료된 디렉터리만 제거한다", async t => {
  const { RACE_VOLUME_DIR: root } = await volume(t);
  const cutoff = new Date("2026-01-01T00:00:00Z");
  const old = new Date(+cutoff - 1);
  const ids = Array.from({ length: 5 }, () => randomUUID());
  const [expired, mixed, other, recent, changed] = ids;
  for (const id of ids) {
    await mkdir(join(root, id));
    await writeFile(join(root, id, "falls.json"), "123");
  }
  const ref = (id: string, at: Date, falls = id) => ({
    status: "FINISHED", finishedAt: at, cancelledAt: null,
    replayUrl: `/api/replays/${id}/replay.gz`, fallsUrl: `/api/replays/${falls}/falls.json`,
  });
  const references = [ref(expired, old), ref(mixed, old), ref(mixed, old, other),
    ref(recent, new Date(+cutoff + 1)), ref(changed, cutoff)];
  const signal = new AbortController().signal;
  const lookup = async () => ({ cutoff, references });
  await assert.rejects(pruneReplayVolume(root, lookup, signal, async () => {
    throw new Error("lost owner");
  }), /lost owner/);
  assert.deepEqual((await readdir(root)).sort(), [...ids].sort());
  let reads = 0;
  const metrics = await pruneReplayVolume(root, async () => ({
    cutoff, references: ++reads === 1 ? references : [...references, ref(changed, new Date(+cutoff + 1))],
  }), signal);
  assert.deepEqual(metrics, { bytes: 15, eligible: 1, protected: { reference: 4, recent: 0, unsafe: 0 } });
  assert.deepEqual((await readdir(root)).sort(), [mixed, other, recent, changed].sort());
});
