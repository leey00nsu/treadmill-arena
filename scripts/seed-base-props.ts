import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { DrizzleQueryError, eq } from "drizzle-orm";
import { DatabaseError } from "pg";
import { getBasePropSeedRows } from "../src/entities/prop/base-props";
import { normalizePropName } from "../src/entities/prop/normalize-name";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { props } from "../src/shared/db/schema";
import { loadDatabaseUrl } from "./load-db-env";

async function requireAsset(assetUrl: string) {
  const path = resolve("public", assetUrl.slice(1));
  const file = await stat(path).catch(() => undefined);
  if (!file?.isFile() || file.size === 0) {
    throw new Error(`Missing, inaccessible, or empty base prop asset: public${assetUrl}.`);
  }
}

async function seedBaseProps() {
  const rows = getBasePropSeedRows();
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
      for (const prop of rows) {
        const [inserted] = await tx.insert(props).values(prop)
          .onConflictDoNothing()
          .returning({ id: props.id });
        if (inserted) {
          count += 1;
          continue;
        }

        const [existing] = await tx.select({
          creatorId: props.creatorId,
          status: props.status,
          name: props.name,
          normalizedName: props.normalizedName,
        }).from(props).where(eq(props.id, prop.id));

        if (!existing) {
          throw new Error(`Base prop name collision for "${prop.id}": normalized name "${prop.normalizedName}" belongs to another ID.`);
        }
        if (
          existing.creatorId !== null ||
          existing.status !== prop.status ||
          existing.normalizedName !== prop.normalizedName ||
          normalizePropName(existing.name) !== prop.normalizedName
        ) {
          throw new Error(`Base prop ID collision: "${prop.id}" belongs to a different prop.`);
        }
      }
      return count;
    });
  } finally {
    await close();
  }

  console.log(`Base props seeded: ${insertedCount} inserted, ${rows.length - insertedCount} kept.`);
}

seedBaseProps().catch((error: unknown) => {
  let message = "Verify the PostgreSQL connection and that migrations are applied.";
  if (error instanceof DrizzleQueryError) {
    if (error.cause instanceof DatabaseError) {
      message = `PostgreSQL ${error.cause.code}: ${error.cause.message}`;
    }
  } else if (error instanceof Error && error.message) {
    message = error.message;
  }
  console.error(`Base prop seed failed: ${message}`);
  process.exitCode = 1;
});
