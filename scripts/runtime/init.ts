import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import * as schema from "../../src/shared/db/schema";
import { seedBaseRacers } from "./seed";

async function connect() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error();
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
    client.on("error", () => console.error("초기화 DB 연결이 끊어졌습니다."));
    try {
      await client.connect();
      return client;
    } catch {
      await client.end();
      await sleep(1000);
    }
  }
  throw new Error();
}

let step = "DB 준비";
async function initialize() {
  const client = await connect();
  try {
    const version = await client.query("show server_version_num");
    if (Math.floor(Number(version.rows[0].server_version_num) / 10000) !== 17) throw new Error();

    // 마이그레이션과 시드를 같은 세션에서 직렬화한다. 세션 종료 시 잠금이 해제된다.
    step = "초기화 잠금";
    await client.query("set lock_timeout = '60s'");
    await client.query("select pg_advisory_lock(1734439525, 2)");
    const db = drizzle(client, { schema });
    step = "마이그레이션";
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.info("마이그레이션 완료");
    step = "기본 레이서 시드";
    await seedBaseRacers(db, "initialize");
  } finally {
    await client.end();
  }
}

initialize().catch(() => {
  console.error(`운영 초기화 실패 (${step})`);
  process.exitCode = 1;
});
