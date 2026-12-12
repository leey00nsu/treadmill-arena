import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { DatabaseError } from "pg";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { normalizeRacerName } from "../src/entities/racer/normalize-name";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { racers } from "../src/shared/db/schema";
import { loadDatabaseUrl } from "./load-db-env";

async function requireAsset(assetUrl: string) {
  const path = resolve("public", assetUrl.slice(1));
  const file = await stat(path).catch(() => undefined);
  if (!file?.isFile() || file.size === 0) {
    throw new Error(`Missing, inaccessible, or empty base racer asset: public${assetUrl}.`);
  }
}

async function seedBaseRacers() {
  const rows = getBaseRacerSeedRows();
  await Promise.all(rows.flatMap(({ glbUrl, thumbnailUrl }) => [
    requireAsset(glbUrl),
    requireAsset(thumbnailUrl),
  ]));

  const url = loadDatabaseUrl();
  if (!url) throw new Error("DATABASE_URL is required.");

  const { db, close } = createDatabaseConnection(url);
  let insertedCount: number;
  try {
    insertedCount = await db.transaction(async (tx) => {
      let count = 0;
      for (const racer of rows) {
        const [inserted] = await tx.insert(racers).values(racer)
          .onConflictDoNothing()
          .returning({ id: racers.id });
        if (inserted) {
          count += 1;
          continue;
        }

        const [existing] = await tx.select({
          creatorId: racers.creatorId,
          status: racers.status,
          name: racers.name,
          normalizedName: racers.normalizedName,
        }).from(racers).where(eq(racers.id, racer.id));

        if (!existing) {
          throw new Error(`Base racer name collision for "${racer.id}": normalized name "${racer.normalizedName}" belongs to another ID.`);
        }
        if (
          existing.creatorId !== null ||
          existing.status !== racer.status ||
          existing.normalizedName !== racer.normalizedName ||
          normalizeRacerName(existing.name) !== racer.normalizedName
        ) {
          throw new Error(`Base racer ID collision: "${racer.id}" belongs to a different racer.`);
        }
      }
      return count;
    });
  } finally {
    await close();
  }

  console.log(`Base racers seeded: ${insertedCount} inserted, ${rows.length - insertedCount} kept.`);
}

seedBaseRacers().catch((error: unknown) => {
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
