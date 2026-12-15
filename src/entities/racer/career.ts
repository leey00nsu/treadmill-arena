type RacerCareerTotals = { totalRaces: number; totalWins: number };

type FinishedRacerRace = { raceId: string; status: "FINISHED"; finishedAt: Date; finalRank: number | null };

export type RacerRaceResult = FinishedRacerRace | {
  raceId: string;
  status: "BETTING" | "LOCKED" | "RACING" | "CANCELLED";
  finishedAt: Date | null;
  finalRank: number | null;
};

export function projectRacerCareer(
  { totalRaces, totalWins }: RacerCareerTotals,
  results: readonly RacerRaceResult[] = [],
) {
  if (totalRaces === 0) {
    return { totalRaces, totalWins: 0, winRate: null, recentRaces: [] };
  }

  const recentRaces = results
    .filter((race): race is FinishedRacerRace & { finalRank: number } =>
      race.status === "FINISHED" && race.finalRank !== null)
    .sort((a, b) => {
      const byFinishedAt = b.finishedAt.getTime() - a.finishedAt.getTime();
      if (byFinishedAt !== 0) return byFinishedAt;
      if (a.raceId === b.raceId) return 0;
      return a.raceId < b.raceId ? -1 : 1;
    })
    .slice(0, 5)
    .map(({ raceId, finishedAt, finalRank }) => ({
      raceId,
      finishedAt: finishedAt.toISOString(),
      finalRank,
    }));

  return { totalRaces, totalWins, winRate: totalWins / totalRaces, recentRaces };
}
