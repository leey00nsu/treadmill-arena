import { syncBaseRacers } from "../../src/entities/racer/seed";
import type { createDatabaseConnection } from "../../src/shared/db/connection";

export async function seedBaseRacers(
  db: Pick<ReturnType<typeof createDatabaseConnection>["db"], "transaction">,
  mode: "initialize" | "seed",
) {
  const { inserted, updated, kept } = await db.transaction(tx => syncBaseRacers(tx, mode));
  console.log(`Base racers seeded: ${inserted} inserted, ${updated} updated, ${kept} kept.`);
}
