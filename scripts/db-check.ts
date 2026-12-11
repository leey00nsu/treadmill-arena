import { sql } from "drizzle-orm";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { loadDatabaseUrl } from "./load-db-env";

async function checkDatabase() {
  const url = loadDatabaseUrl();
  if (!url) {
    console.error("DATABASE_URL is required.");
    process.exitCode = 1;
    return;
  }

  const { db, close } = createDatabaseConnection(url);
  try {
    await db.execute(sql`SELECT 1`);
  } finally {
    await close();
  }

  console.log("Database connection OK.");
}

checkDatabase().catch(() => {
  console.error("Database check failed. Verify the PostgreSQL service and connection settings.");
  process.exitCode = 1;
});
