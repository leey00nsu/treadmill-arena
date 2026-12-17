import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { allowRealTimeRunner } from "../../shared/local-dev/clock-db";
import { checkDatabase, localPoolOptions, toolsConfig } from "../../shared/local-dev/database";
import { processPendingAchievements } from "../../entities/achievements/store.server";
import { settlePending } from "../../entities/betting/settlement";
import { tickMarquee } from "../../entities/marquee/timeline";
import * as schema from "../../shared/db/schema";
import { monitorBatch, openOperationLog, PRUNE_BATCH_SIZE, type OperationRecorder } from "../../shared/operation-events";
import { recordRetention, removeOwnedReplay, runRetentionCycle } from "./data-retention";
import { runRaceLoop } from "./loop";
import { createPublisher, probeReplay } from "./publication";
import { pruneReplayVolume, replayReferences } from "./replay-retention";
import { localRunner, runtimeId } from "./runtime-config";
import { ownsRace, type Runner } from "./runtime-owner";
import { monitorRuntime, runtimeConnection } from "./runtime-monitor";
import { processSpectatorActivity } from "./spectator-activity";
import { createRaceStore } from "./store";

// An independent connection and timer keep logging latency outside every race deadline.
async function maintainLog(log: ReturnType<typeof openOperationLog>, signal: AbortSignal) {
  let nextPrune = 0;
  while (!signal.aborted) {
    await log.recorder.flush();
    if (Date.now() >= nextPrune) {
      try {
        const removed = await log.prune();
        log.recorder.database("RETENTION", true);
        nextPrune = Date.now() + (removed === PRUNE_BATCH_SIZE ? 1000 : 60_000);
      } catch {
        log.recorder.database("RETENTION", false);
        nextPrune = Date.now() + 5000;
      }
    }
    await sleep(1000, undefined, { signal }).catch(() => {});
  }
}

const jobs = { "정산": "SETTLEMENT", "업적": "ACHIEVEMENTS", "전광판": "MARQUEE" } as const;

async function runBatch(connectionString: string, signal: AbortSignal, job: keyof typeof jobs, log: OperationRecorder, owner: Runner) {
  const pool = new Pool({
    ...localPoolOptions(), connectionString, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 2000,
    query_timeout: 3000, idle_in_transaction_session_timeout: 3000,
  });
  pool.on("error", () => console.error(job + " DB 연결이 끊어졌습니다."));
  const db = drizzle(pool, { schema });
  // 계정별 커밋마다 권한을 다시 확인한다. 배치 전체를 잠그면 경기 마감이 지연된다.
  const guarded = {
    select: db.select.bind(db), selectDistinct: db.selectDistinct.bind(db),
    selectDistinctOn: db.selectDistinctOn.bind(db),
    transaction: ((work, options) => db.transaction(async tx => {
      if (!await ownsRace(tx, owner)) throw new Error("실행 권한이 변경되었습니다.");
      return work(tx);
    }, options)) as typeof db.transaction,
  };
  const workerId = randomUUID();
  const localMarquee = (stopping = false) => db.transaction(async tx => {
    if (await ownsRace(tx, owner)) await tickMarquee(tx, { workerId, stopping });
  });
  try {
    while (!signal.aborted) {
      try {
        if (!await db.transaction(tx => ownsRace(tx, owner))) {
          await sleep(1000, undefined, { signal }).catch(() => {});
          continue;
        }
        if (job === "업적") {
          try {
            await monitorBatch(log, "SPECTATORS", signal, async () => {
              const failed = await processSpectatorActivity(guarded, signal);
              if (failed) console.error(`관중 활동 처리 실패 ${failed}건을 다시 시도합니다.`);
              return failed;
            });
          } catch {
            if (!signal.aborted) console.error("관중 활동 조회를 다시 시도합니다.");
          }
          if (signal.aborted) break;
        }
        await monitorBatch(log, jobs[job], signal, async () => {
          if (job === "전광판") {
            await localMarquee();
            return 0;
          }
          if (job === "정산") {
            const failed = await settlePending(guarded, signal);
            if (failed) console.error(`미처리 정산 계정 ${failed}건을 다시 시도합니다.`);
            return failed;
          }
          const { failed, remaining } = await processPendingAchievements(guarded, signal);
          if (failed) console.error(`업적 처리 실패 ${failed}건, 미처리 활동 ${remaining}건을 다시 시도합니다.`);
          return failed;
        });
      } catch {
        if (!signal.aborted) console.error(job + " DB 조회를 다시 시도합니다.");
      }
      await sleep(1000, undefined, { signal }).catch(() => {});
    }
  } finally {
    if (job === "전광판") {
      await localMarquee(true)
        .catch(() => console.error("전광판 종료 시각을 저장하지 못했습니다."));
    }
    await pool.end();
  }
}

async function maintainRaces(connectionString: string, signal: AbortSignal, owner: Runner) {
  const pool = new Pool({
    ...localPoolOptions(), connectionString, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 5000,
    query_timeout: 6000, lock_timeout: 40, idle_in_transaction_session_timeout: 3000,
  });
  pool.on("error", () => console.error("경기 정리 DB 연결이 끊어졌습니다."));
  const db = drizzle(pool, { schema });
  let cursor = 0;
  let nextMeasurement = 0;
  try {
    while (!signal.aborted) {
      try {
        const measure = Date.now() >= nextMeasurement;
        const result = await runRetentionCycle(db, owner, signal, cursor, measure);
        cursor = result.cursor;
        if (measure) nextMeasurement = Date.now() + 60_000;
      } catch {
        if (!signal.aborted) console.error("경기 정리 상태를 다음 주기에 다시 확인합니다.");
      }
      await sleep(cursor ? 1000 : 60_000, undefined, { signal }).catch(() => {});
    }
  } finally {
    await pool.end();
  }
}

async function maintainReplays(connectionString: string, root: string, signal: AbortSignal, owner: Runner) {
  const pool = new Pool({
    ...localPoolOptions(), connectionString, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 2000, query_timeout: 3000,
    lock_timeout: 40, idle_in_transaction_session_timeout: 2000,
  });
  pool.on("error", () => console.error("재생 파일 정리 DB 연결이 끊어졌습니다."));
  const db = drizzle(pool, { schema });
  try {
    while (!signal.aborted) {
      let processed = 0;
      try {
        if (await db.transaction(tx => ownsRace(tx, owner))) {
          const metrics = await pruneReplayVolume(root, async ids => {
            if (!await db.transaction(tx => ownsRace(tx, owner))) throw new Error("실행 권한이 변경되었습니다.");
            return replayReferences(pool, ids);
          }, signal, async remove => {
            if (await removeOwnedReplay(db, owner, signal, remove)) processed++;
          });
          await recordRetention(db, owner, signal, "replays", processed, 0, metrics);
        }
      } catch {
        if (!signal.aborted) {
          await recordRetention(db, owner, signal, "replays", processed, 1).catch(() => {});
          console.error("재생 파일 정리를 다음 주기에 다시 시도합니다.");
        }
      }
      await sleep(60_000, undefined, { signal }).catch(() => {});
    }
  } finally {
    await pool.end();
  }
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Missing database configuration.");
  const tools = toolsConfig();
  if (process.env.NODE_ENV === "development" && process.env.ARENA_LOCAL_TOOLS === "1" && !tools) {
    throw new Error("Missing local configuration");
  }
  const publisher = createPublisher(process.env);
  const local = localRunner(process.env);
  const { RUNTIME_VERSION, RACE_INTERNAL_ORIGIN } = process.env;
  const runner = runtimeId(RUNTIME_VERSION) ? {
    role: "runner" as const, version: RUNTIME_VERSION, instanceId: process.env.RUNTIME_RUNNER!,
    session: Number(process.env.RUNTIME_SESSION),
  } : null;
  if (!local && (!runner || !runner.instanceId || !runner.session || !process.env.RUNTIME_WEB || !publisher.volume || !RACE_INTERNAL_ORIGIN)) throw new Error("Missing managed configuration.");
  let modeLock: Client | undefined;
  if (local && !tools && ["127.0.0.1", "localhost", "[::1]"].includes(URL.parse(connectionString)?.hostname ?? "")) {
    modeLock = new Client({ connectionString, connectionTimeoutMillis: 3000, statement_timeout: 3000 });
    modeLock.on("error", () => {
      console.error("로컬 실행 모드 잠금이 끊어져 경주 실행기를 중단합니다.");
      process.exit(1);
    });
    try {
      await modeLock.connect();
      if (!await allowRealTimeRunner(modeLock)) {
        console.error("개발 도구가 실행 중이거나 게임 시차가 남아 있습니다. pnpm dev:tools로 이어가세요. 일반 실행은 별도 DB 또는 전체 초기화 후 사용하세요.");
        throw new Error("Local clock in use");
      }
    } catch (error) {
      await modeLock.end();
      publisher.close();
      throw error;
    }
  }
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const log = openOperationLog(connectionString, "RUNNER");
  const maintenance = maintainLog(log, shutdown.signal);
  const retention = maintainRaces(connectionString, shutdown.signal, runner ?? "local");
  const replays = publisher.volume && maintainReplays(connectionString, publisher.volume, shutdown.signal, runner ?? "local");
  let lastAdvance = performance.now();
  let advancing = false;
  const marquee = runner
    ? monitorRuntime(runtimeConnection(connectionString), runner, shutdown.signal, {
      web: process.env.RUNTIME_WEB!,
      healthy: () => advancing && performance.now() - lastAdvance < 18_000,
      probe: (web, signal) => probeReplay(publisher.volume!, RACE_INTERNAL_ORIGIN!, web, signal),
    })
    : runBatch(connectionString, shutdown.signal, "전광판", log.recorder, "local");
  // Private workers keep checking their lease. Even legacy attempts return within 14s.
  const watchdog = setInterval(() => {
    if (performance.now() - lastAdvance > 30_000) {
      console.error("경주 실행기가 응답하지 않습니다.");
      process.exit(1);
    }
  }, 1000);
  const settlements = runBatch(connectionString, shutdown.signal, "정산", log.recorder, runner ?? "local");
  const achievements = runBatch(connectionString, shutdown.signal, "업적", log.recorder, runner ?? "local");
  try {
    while (!shutdown.signal.aborted) {
      // 순차 실행 전용 연결이다. 트랜잭션 응답이 불확실하면 연결을 버리고 DB에서 다시 읽는다.
      const client = new Client({
        connectionString, connectionTimeoutMillis: 2000, statement_timeout: 2000,
        query_timeout: 3000, idle_in_transaction_session_timeout: 3000,
      });
      client.on("error", () => console.error("경주 DB 연결이 끊어졌습니다."));
      try {
        await client.connect();
        if (tools) await checkDatabase(client, tools);
        const store = createRaceStore(drizzle(client, { schema }), undefined, runner ?? "local");
        await runRaceLoop(store, publisher, shutdown.signal, undefined, log.recorder, () => {
          lastAdvance = performance.now();
          advancing = true;
        });
      } catch {
        if (!shutdown.signal.aborted) {
          log.recorder.database("RACE", false);
          console.error("경주 DB 처리를 다시 시도합니다.");
        }
      } finally {
        advancing = false;
        await client.end();
      }
      if (!shutdown.signal.aborted) await sleep(1000, undefined, { signal: shutdown.signal }).catch(() => {});
    }
  } finally {
    stop();
    clearInterval(watchdog);
    publisher.close();
    await Promise.all([settlements, achievements, marquee, maintenance, retention, replays]);
    await log.recorder.flush();
    await log.close();
    await modeLock?.end();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

main().catch(() => {
  console.error("경주 실행기를 시작하거나 종료할 수 없습니다. 서버 설정을 확인하세요.");
  process.exitCode = 1;
});
