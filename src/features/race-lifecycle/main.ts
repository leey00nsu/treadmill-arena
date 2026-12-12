import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import * as schema from "../../shared/db/schema";
import { runRaceLoop } from "./loop";
import { createPublisher } from "./publication";
import { createRaceStore } from "./store";

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("Missing database configuration.");
  const publisher = createPublisher(process.env);
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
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
        const store = createRaceStore(drizzle(client, { schema }));
        await runRaceLoop(store, publisher.prepare, shutdown.signal);
      } catch {
        if (!shutdown.signal.aborted) console.error("경주 DB 처리를 다시 시도합니다.");
      } finally {
        await client.end();
      }
      if (!shutdown.signal.aborted) await sleep(1000, undefined, { signal: shutdown.signal }).catch(() => {});
    }
  } finally {
    publisher.close();
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}

main().catch(() => {
  console.error("경주 실행기를 시작하거나 종료할 수 없습니다. 서버 설정을 확인하세요.");
  process.exitCode = 1;
});
