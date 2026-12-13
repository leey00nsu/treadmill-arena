import "server-only";

import { getBaseRacerCatalog } from "./catalog.server";
import type { GalleryRacer } from "./gallery";

export const racerReleaseBatches: ReadonlyMap<string, number> = new Map([
  ["cola-can", 1],
  ["blue-duct-tape", 1],
  ["instant-noodle-cup", 1],
  ["watermelon", 1],
  ["tennis-ball", 1],
  ["egg", 1],
  ["brick", 1],
  ["milk-carton", 1],
  ["smartphone", 1],
  ["banana", 1],
  ["rubber-duck", 1],
  ["toy-car", 1],
]);

type CatalogRacer = Awaited<ReturnType<typeof getBaseRacerCatalog>>[number];

function toGalleryRacer(racer: CatalogRacer): GalleryRacer {
  const { totalRaces, totalWins, winRate, recentRaces } = racer.career;
  return {
    id: racer.id,
    name: racer.name,
    thumbnailUrl: racer.thumbnailUrl,
    glbUrl: racer.glbUrl,
    mass: racer.mass,
    friction: racer.friction,
    restitution: racer.restitution,
    rollingScore: racer.rollingScore,
    stabilityScore: racer.stabilityScore,
    tags: racer.tags,
    releaseBatch: racerReleaseBatches.get(racer.id) ?? 0,
    career: {
      totalRaces,
      totalWins,
      winRate,
      recentRanks: recentRaces.map(({ finalRank }) => finalRank),
    },
  };
}

export async function getRacerGallery(db: Parameters<typeof getBaseRacerCatalog>[0]) {
  const catalog = await getBaseRacerCatalog(db);
  return catalog.map(toGalleryRacer);
}
