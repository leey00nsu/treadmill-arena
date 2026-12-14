import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { processPendingAchievements } from "../../entities/achievements/store.server";
import { settlePending } from "../../entities/betting/settlement";
import { tickMarquee } from "../../entities/marquee/timeline";
import * as schema from "../../shared/db/schema";
import { monitorBatch, openOperationLog, PRUNE_BATCH_SIZE, type OperationRecorder } from "../../shared/operation-events";
import { runRaceLoop } from "./loop";
import { createPublisher, probeReplay } from "./publication";
import { pruneReplayVolume, replayReferences } from "./replay-retention";
import { lockRuntime } from "./runtime";
import { localRunner, runtimeId } from "./runtime-config";
import { instance } from "./runtime-health";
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

async function runBatch(connectionString: string, signal: AbortSignal, job: keyof typeof jobs, log: OperationRecorder) {
  const pool = new Pool({
    connectionString, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 2000,
    query_timeout: 3000, idle_in_transaction_session_timeout: 3000,
  });
  pool.on("error", () => console.error(job + " DB 연결이 끊어졌습니다."));
  const db = drizzle(pool, { schema });
  const workerId = randomUUID();
  const localMarquee = (stopping = false) => db.transaction(async tx => {
    if (!(await lockRuntime(tx)).deployment) await tickMarquee(tx, { workerId, stopping });
  });
  try {
    while (!signal.aborted) {
      try {
        if (job === "업적") {
          try {
            await monitorBatch(log, "SPECTATORS", signal, async () => {
              const failed = await processSpectatorActivity(db, signal);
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
            const failed = await settlePending(db, signal);
            if (failed) console.error(`미처리 정산 계정 ${failed}건을 다시 시도합니다.`);
            return failed;
          }
          const { failed, remaining } = await processPendingAchievements(db, signal);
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

async function maintainReplays(connectionString: string, root: string, signal: AbortSignal) {
  const pool = new Pool({
    connectionString, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 2000, query_timeout: 3000,
  });
  pool.on("error", () => console.error("재생 파일 정리 DB 연결이 끊어졌습니다."));
  try {
    while (!signal.aborted) {
      try {
        await pruneReplayVolume(root, ids => replayReferences(pool, ids), signal);
      } catch {
        if (!signal.aborted) console.error("재생 파일 정리를 다음 주기에 다시 시도합니다.");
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
  const publisher = createPublisher(process.env);
  const local = localRunner(process.env);
  const { RUNTIME_VERSION, RACE_INTERNAL_ORIGIN } = process.env;
  const runner = runtimeId(RUNTIME_VERSION) ? instance("runner", RUNTIME_VERSION) : null;
  if (!local && (!runner || !publisher.volume || !RACE_INTERNAL_ORIGIN)) throw new Error("Missing managed configuration.");
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  const log = openOperationLog(connectionString, "RUNNER");
  const maintenance = maintainLog(log, shutdown.signal);
  const replays = publisher.volume && maintainReplays(connectionString, publisher.volume, shutdown.signal);
  let lastAdvance = performance.now();
  let advancing = false;
  const marquee = runner
    ? monitorRuntime(runtimeConnection(connectionString), runner, shutdown.signal, {
      healthy: () => advancing && performance.now() - lastAdvance < 18_000,
      probe: (web, signal) => probeReplay(publisher.volume!, RACE_INTERNAL_ORIGIN!, web, signal),
    })
    : runBatch(connectionString, shutdown.signal, "전광판", log.recorder);
  // Two preparation attempts take at most 14s. Stop advertising readiness when
  // the race loop cannot make progress, even if the separate probe still works.
  const watchdog = setInterval(() => {
    if (performance.now() - lastAdvance > 30_000) {
      console.error("경주 실행기가 응답하지 않습니다.");
      process.exit(1);
    }
  }, 1000);
  const settlements = runBatch(connectionString, shutdown.signal, "정산", log.recorder);
  const achievements = runBatch(connectionString, shutdown.signal, "업적", log.recorder);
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
        const store = createRaceStore(drizzle(client, { schema }), undefined, runner ?? "local");
        await runRaceLoop(store, publisher.prepare, shutdown.signal, undefined, log.recorder, () => {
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
    await Promise.all([settlements, achievements, marquee, maintenance, replays]);
    await log.recorder.flush();
    await log.close();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

main().catch(() => {
  console.error("경주 실행기를 시작하거나 종료할 수 없습니다. 서버 설정을 확인하세요.");
  process.exitCode = 1;
});
