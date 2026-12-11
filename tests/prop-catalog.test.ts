import assert from "node:assert/strict";
import { test } from "node:test";
import { getBasePropSeedRows } from "../src/entities/prop/base-props";
import { getBasePropCatalog } from "../src/entities/prop/catalog.server";

test("the catalog accepts shipped hulls and rejects a persisted coplanar hull", async () => {
  const rows = getBasePropSeedRows().map((row) => ({
    ...row, totalRaces: 0, totalWins: 0, priorityQueue: false,
  }));
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: async () => rows }),
      }),
    }),
  } as unknown as Parameters<typeof getBasePropCatalog>[0];

  const catalog = await getBasePropCatalog(db);
  assert.equal(catalog.length, 12);
  assert.deepEqual(catalog[0].colliderData, rows[0].colliderData);

  rows[0].colliderData = {
    version: 1,
    points: [0, 0, 0, 0.75, 0, 0, 0, 0, 0.75, 0.75, 0, 0.75],
  };
  await assert.rejects(getBasePropCatalog(db), /READY base prop "cola-can" has an invalid collider/);
});
