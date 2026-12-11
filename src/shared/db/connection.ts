import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export function createDatabaseConnection(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error("DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
  pool.on("error", () => {
    console.error("An idle PostgreSQL connection failed.");
  });

  return {
    db: drizzle(pool, { schema }),
    close: () => pool.end(),
  };
}
