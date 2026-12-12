import assert from "node:assert/strict";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { getBaseRacerCatalog } from "../src/entities/racer/catalog.server";

test("the catalog accepts shipped hulls and rejects a persisted coplanar hull", async () => {
  const rows = getBaseRacerSeedRows().map((row) => ({
    ...row, totalRaces: 0, totalWins: 0, priorityQueue: false,
  }));
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: async () => rows }),
      }),
    }),
  } as unknown as Parameters<typeof getBaseRacerCatalog>[0];

  // The catalog reads persisted URLs, including externally hosted models and cached legacy paths.
  rows[0].glbUrl = "https://cdn.example/props/base/cola-can.glb";
  rows[0].thumbnailUrl = "/props/base/cola-can.png";
  const catalog = await getBaseRacerCatalog(db);
  assert.equal(catalog[0].glbUrl, "https://cdn.example/props/base/cola-can.glb");
  assert.equal(catalog[0].thumbnailUrl, "/props/base/cola-can.png");
  assert.equal(catalog[1].glbUrl, "/racers/base/blue-duct-tape.glb");
  assert.equal(catalog[1].thumbnailUrl, "/racers/base/blue-duct-tape.png");
  assert.equal(catalog.length, 12);
  assert.deepEqual(catalog[0].colliderData, rows[0].colliderData);

  rows[0].colliderData = {
    version: 1,
    points: [0, 0, 0, 0.75, 0, 0, 0, 0, 0.75, 0.75, 0, 0.75],
  };
  await assert.rejects(getBaseRacerCatalog(db), /READY base racer "cola-can" has an invalid collider/);
});
