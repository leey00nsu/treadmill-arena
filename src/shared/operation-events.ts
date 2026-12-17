import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { localPoolOptions } from "./local-dev/database";
import type { createDatabaseConnection } from "./db/connection";
import { operationEvent } from "./db/schema";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Process = "WEB" | "RUNNER";
type Job = "RACE" | "SETTLEMENT" | "ACHIEVEMENTS" | "SPECTATORS" | "MARQUEE" | "RETENTION";
type SystemEvent = {
  sourceId: string;
  occurredAt: Date;
  count: number;
} & (
  | { kind: "SERVER_STARTED" | "LOG_RECOVERED"; code: Process }
  | { kind: "DB_RETRY" | "DB_RECOVERED"; code: Job }
  | { kind: "PREPARATION_FAILED"; code: "ATTEMPT_1" | "ATTEMPT_2" | "TIMEOUT_1" | "TIMEOUT_2"; raceId: string }
);

export const EVENT_BUFFER_LIMIT = 32;
export const PRUNE_BATCH_SIZE = 500;
const increment = (n: number) => Math.min(n + 1, 2147483647);

export function createOperationRecorder(
  process: Process, write: (batch: SystemEvent[]) => Promise<void>, now = () => new Date(),
) {
  const pending: SystemEvent[] = [];
  const retries = new Map<Job, number>();
  let recoveryId: string | undefined;
  let overflow = 0;
  let writing = false;

  function record(event: SystemEvent) {
    if (pending.length < EVENT_BUFFER_LIMIT) pending.push(event);
    else {
      overflow = increment(overflow);
      recoveryId ??= randomUUID();
    }
  }

  function stamp(count = 1) {
    return { sourceId: randomUUID(), occurredAt: now(), count };
  }

  // One writer. Keep the same keys even if the server committed but the acknowledgement was lost.
  async function flush() {
    if (writing || (!pending.length && !recoveryId)) return;
    writing = true;
    const batch = pending.slice();
    const size = batch.length;
    const lost = overflow;
    const summary = recoveryId;
    if (summary) {
      batch.push({
        kind: "LOG_RECOVERED", code: process, sourceId: summary, occurredAt: now(),
        count: Math.min(size + lost, 2147483647),
      });
    }
    try {
      await write(batch);
      pending.splice(0, size);
      if (summary) {
        overflow -= lost;
        recoveryId = overflow ? randomUUID() : undefined;
      }
    } catch {
      recoveryId ??= randomUUID();
    } finally {
      writing = false;
    }
  }

  return {
    flush,
    get buffered() { return pending.length; },
    started() { record({ ...stamp(), kind: "SERVER_STARTED", code: process }); },
    preparationFailed(raceId: string, attempt: 1 | 2, timeout: boolean) {
      record({ ...stamp(), kind: "PREPARATION_FAILED", raceId, code: timeout ? `TIMEOUT_${attempt}` : `ATTEMPT_${attempt}` });
    },
    database(code: Job, success: boolean) {
      const count = retries.get(code) ?? 0;
      if (!success) {
        if (!count) record({ ...stamp(), kind: "DB_RETRY", code });
        retries.set(code, increment(count));
      } else if (count) {
        record({ ...stamp(count), kind: "DB_RECOVERED", code });
        retries.delete(code);
      }
    },
  };
}

export type OperationRecorder = ReturnType<typeof createOperationRecorder>;

export async function monitorBatch(
  log: OperationRecorder, job: Job, signal: AbortSignal, run: () => Promise<number>,
) {
  try {
    const failures = await run();
    if (!signal.aborted) log.database(job, failures === 0);
  } catch (error) {
    if (!signal.aborted) log.database(job, false);
    throw error;
  }
}

export function openOperationLog(connectionString: string, process: Process) {
  const pool = new Pool({
    ...localPoolOptions(), connectionString, max: 1, connectionTimeoutMillis: 2000, statement_timeout: 2000,
    query_timeout: 3000, allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("운영 기록 DB 연결이 끊어졌습니다."));
  const db = drizzle(pool);
  const recorder = createOperationRecorder(process, async batch => {
    await db.insert(operationEvent).values(batch).onConflictDoNothing({ target: operationEvent.sourceId });
  });
  recorder.started();
  return { recorder, prune: () => pruneOperationEvents(db), close: () => pool.end() };
}

// Use elapsed hours, independent of the connection's local time zone and DST.
export async function pruneOperationEvents(db: Pick<Database, "execute">, now?: Date) {
  const result = await db.execute(sql`
    delete from operation_event where source_id in (
      select source_id from operation_event
      where kind in ('LOGIN','SERVER_STARTED','PREPARATION_FAILED','DB_RETRY','DB_RECOVERED','LOG_RECOVERED')
        and occurred_at <= ${now ? sql`${now.toISOString()}::timestamptz` : sql`statement_timestamp()`} - interval '720 hours'
      order by occurred_at, source_id limit ${PRUNE_BATCH_SIZE} for update skip locked
    )`);
  return result.rowCount;
}
