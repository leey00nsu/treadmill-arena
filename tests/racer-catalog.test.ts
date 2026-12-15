import assert from "node:assert/strict";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { getBaseRacerCatalog } from "../src/entities/racer/catalog.server";
import { sortGalleryRacers } from "../src/entities/racer/gallery";
import { getRacerGallery, racerReleaseBatches } from "../src/entities/racer/gallery.server";

function catalogRows() {
  return getBaseRacerSeedRows().map((row) => ({
    ...row, totalRaces: 0, totalWins: 0, priorityQueue: false,
  }));
}

function catalogDb(rows: readonly unknown[]) {
  return {
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: async () => rows }),
      }),
    }),
  } as unknown as Parameters<typeof getBaseRacerCatalog>[0];
}

test("the catalog accepts shipped hulls and rejects a persisted coplanar hull", async () => {
  const rows = catalogRows();
  const db = catalogDb(rows);

  // The catalog reads persisted URLs, including externally hosted models and cached legacy paths.
  rows[0].colliderData = getBaseRacerSeedRows("base")[0].colliderData;
  rows[0].glbUrl = "https://cdn.example/props/base/cola-can.glb";
  rows[0].thumbnailUrl = "/props/base/cola-can.png";
  const catalog = await getBaseRacerCatalog(db);
  assert.equal(catalog[0].glbUrl, "https://cdn.example/props/base/cola-can.glb");
  assert.equal(catalog[0].thumbnailUrl, "/props/base/cola-can.png");
  assert.equal(catalog[1].glbUrl, "/racers/arcade-v2/blue-duct-tape.glb");
  assert.equal(catalog[1].thumbnailUrl, "/racers/arcade-v2/blue-duct-tape.png");
  assert.equal(catalog.length, 12);
  assert.deepEqual(catalog[0].colliderData, rows[0].colliderData);

  rows[0].colliderData = {
    version: 1,
    points: [0, 0, 0, 0.75, 0, 0, 0, 0, 0.75, 0.75, 0, 0.75],
  };
  await assert.rejects(getBaseRacerCatalog(db), /READY base racer "cola-can" has an invalid collider/);
});

test("the gallery exposes only public racer fields and ranks, preserving stored asset URLs", async () => {
  const [cola] = await getRacerGallery(catalogDb([{
    ...catalogRows().find(({ id }) => id === "cola-can"),
    glbUrl: "https://cdn.example/props/base/cola-can.glb",
    thumbnailUrl: "/props/base/cola-can.png",
    priorityQueue: true,
    totalRaces: 1,
    totalWins: 0,
    recent: [{ raceId: "private-id", finishedAt: "2026-12-11T10:00:00Z", finalRank: 4 }],
  }]));
  assert.deepEqual(cola, {
    id: "cola-can",
    name: "콜라 캔",
    thumbnailUrl: "/props/base/cola-can.png",
    glbUrl: "https://cdn.example/props/base/cola-can.glb",
    mass: 0.52,
    friction: 0.4,
    restitution: 0.41,
    rollingScore: 76,
    stabilityScore: 43,
    tags: ["#잘구름", "#경량"],
    releaseBatch: 1,
    career: { totalRaces: 1, totalWins: 0, winRate: 0, recentRanks: [4] },
  });
});

test("latest sorts the twelve seed IDs by Korean name within batch one and retains unlisted racers", async () => {
  const rows = catalogRows().reverse();
  assert.deepEqual(new Set(racerReleaseBatches.keys()), new Set(rows.map(({ id }) => id)));
  const gallery = await getRacerGallery(catalogDb(rows));
  assert.ok(gallery.every(({ releaseBatch }) => releaseBatch === 1));
  const [unlisted] = await getRacerGallery(catalogDb([{ ...rows[0], id: "extra", name: "가" }]));
  assert.equal(unlisted.releaseBatch, 0);
  const next = { ...gallery[0], id: "next", name: "하", releaseBatch: 2 };
  const sorted = sortGalleryRacers([unlisted, ...gallery, next], "latest");
  assert.deepEqual(sorted.map(({ id }) => id), [
    "next", "egg", "rubber-duck", "toy-car", "banana", "brick", "watermelon", "smartphone",
    "milk-carton", "blue-duct-tape", "instant-noodle-cup", "cola-can", "tennis-ball", "extra",
  ]);
});

test("gallery sorts by unrounded rate or total wins without mutating the input", async () => {
  const totals = new Map([
    ["egg", [0, 0]],
    ["tennis-ball", [5, 0]],
    ["milk-carton", [2, 1]],
    ["toy-car", [1000, 333]],
    ["brick", [6, 2]],
    ["banana", [3, 1]],
  ]);
  const rows = catalogRows().flatMap((row) => {
    const record = totals.get(row.id);
    return record ? [{ ...row, totalRaces: record[0], totalWins: record[1] }] : [];
  });
  const gallery = Object.freeze(await getRacerGallery(catalogDb(rows)));
  const rate = (id: string) => gallery.find((racer) => racer.id === id)?.career.winRate;
  assert.equal(rate("egg"), null);
  assert.equal(rate("tennis-ball"), 0);
  assert.equal(rate("banana"), 1 / 3);
  assert.equal(rate("toy-car"), 333 / 1000);
  assert.deepEqual(sortGalleryRacers(gallery).map(({ id }) => id), [
    "milk-carton", "banana", "brick", "toy-car", "tennis-ball", "egg",
  ]);
  assert.deepEqual(sortGalleryRacers(gallery, "wins").map(({ id }) => id), [
    "toy-car", "brick", "banana", "milk-carton", "egg", "tennis-ball",
  ]);
  const [racer] = gallery;
  for (const sort of ["winRate", "wins", "latest"] as const) {
    const tied = [{ ...racer, id: "b" }, { ...racer, id: "a" }];
    assert.deepEqual(sortGalleryRacers(tied, sort).map(({ id }) => id), ["a", "b"]);
  }
});
