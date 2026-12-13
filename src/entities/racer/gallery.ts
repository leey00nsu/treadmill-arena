export type GalleryRacer = {
  id: string;
  name: string;
  thumbnailUrl: string;
  glbUrl: string;
  mass: number;
  friction: number;
  restitution: number;
  rollingScore: number;
  stabilityScore: number;
  tags: string[];
  releaseBatch: number;
  career: {
    totalRaces: number;
    totalWins: number;
    winRate: number | null;
    recentRanks: number[];
  };
};

export type GallerySort = "winRate" | "wins" | "latest";

const koreanNames = new Intl.Collator("ko");

function sortValue(racer: GalleryRacer, sort: GallerySort) {
  switch (sort) {
    case "winRate": return racer.career.winRate ?? -1;
    case "wins": return racer.career.totalWins;
    case "latest": return racer.releaseBatch;
  }
}

export function sortGalleryRacers(racers: readonly GalleryRacer[], sort: GallerySort = "winRate") {
  return [...racers].sort((a, b) => {
    const byValue = sortValue(b, sort) - sortValue(a, sort);
    if (byValue !== 0) return byValue;
    const byName = koreanNames.compare(a.name, b.name);
    if (byName !== 0) return byName;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
}
