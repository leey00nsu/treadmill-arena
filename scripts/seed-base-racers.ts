import { DrizzleQueryError } from "drizzle-orm";
import { DatabaseError } from "pg";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { loadDatabaseUrl } from "./load-db-env";
import { seedBaseRacers } from "./runtime/seed";

async function main() {
  const url = loadDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is required.");

  const { db, close } = createDatabaseConnection(url);
  try {
    await seedBaseRacers(db, "seed");
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  let message = "Verify the PostgreSQL connection and that migrations are applied.";
  if (error instanceof DrizzleQueryError) {
    if (error.cause instanceof DatabaseError) {
      message = `PostgreSQL ${error.cause.code}: ${error.cause.message}`;
    }
  } else if (error instanceof Error && error.message) {
    message = error.message;
  }
  console.error(`Base racer seed failed: ${message}`);
  process.exitCode = 1;
});
