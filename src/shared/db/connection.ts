import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { localPoolOptions } from "../local-dev/database";
import * as schema from "./schema";

// Only business pools identify themselves as a web writer. The supervisor,
// heartbeat and settlement connections have independent ownership checks.
export function webWriteOptions() {
  const web = process.env.RUNTIME_WEB;
  if (!web || process.env.RUNTIME_RUNNER) return {};
  if (!/^[0-9a-f-]{36}$/.test(web)) throw new Error("Invalid runtime web identity");
  return { options: "-c arena.web_id=" + web };
}

export function createDatabaseConnection(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  const pool = new Pool({ ...localPoolOptions(), ...webWriteOptions(), connectionString, connectionTimeoutMillis: 3000 });
  pool.on("error", () => {
    console.error("An idle PostgreSQL connection failed.");
  });

  return {
    db: drizzle(pool, { schema }),
    close: () => pool.end(),
  };
}

let connection: ReturnType<typeof createDatabaseConnection> | undefined;
export function database() {
  return (connection ??= createDatabaseConnection()).db;
}
