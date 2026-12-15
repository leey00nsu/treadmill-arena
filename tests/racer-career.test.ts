import assert from "node:assert/strict";
import { test } from "node:test";
import { projectRacerCareer, type RacerRaceResult } from "../src/entities/racer/career";

test("an unraced racer has zero counters, an uncalculated rate and empty history", () => {
  assert.deepEqual(projectRacerCareer({ totalRaces: 0, totalWins: 0 }), {
    totalRaces: 0,
    totalWins: 0,
    winRate: null,
    recentRaces: [],
  });
});

test("career totals stay independent of the newest five finished results", () => {
  const totals = { totalRaces: 10, totalWins: 3 };
  const at = (minute: string) => new Date(`2026-12-11T10:${minute}:00.000Z`);
  const results: readonly RacerRaceResult[] = [
    { raceId: "r01", status: "FINISHED", finishedAt: at("01"), finalRank: 7 },
    { raceId: "void", status: "FINISHED", finishedAt: at("08"), finalRank: null },
    { raceId: "r08", status: "RACING", finishedAt: at("09"), finalRank: 1 },
    { raceId: "r06", status: "FINISHED", finishedAt: at("04"), finalRank: 6 },
    { raceId: "r02", status: "FINISHED", finishedAt: at("04"), finalRank: 2 },
    { raceId: "r07", status: "FINISHED", finishedAt: at("07"), finalRank: 1 },
    { raceId: "r04", status: "FINISHED", finishedAt: at("05"), finalRank: 4 },
    { raceId: "r05", status: "FINISHED", finishedAt: at("06"), finalRank: 3 },
    { raceId: "r03", status: "FINISHED", finishedAt: at("04"), finalRank: 5 },
    { raceId: "r09", status: "LOCKED", finishedAt: null, finalRank: null },
  ];
  const career = {
    ...totals,
    winRate: 0.3,
    recentRaces: [
      { raceId: "r07", finishedAt: "2026-12-11T10:07:00.000Z", finalRank: 1 },
      { raceId: "r05", finishedAt: "2026-12-11T10:06:00.000Z", finalRank: 3 },
      { raceId: "r04", finishedAt: "2026-12-11T10:05:00.000Z", finalRank: 4 },
      { raceId: "r02", finishedAt: "2026-12-11T10:04:00.000Z", finalRank: 2 },
      { raceId: "r03", finishedAt: "2026-12-11T10:04:00.000Z", finalRank: 5 },
    ],
  };
  assert.deepEqual(projectRacerCareer(totals, results), career);
  assert.deepEqual(results.map(({ raceId }) => raceId), ["r01", "void", "r08", "r06", "r02", "r07", "r04", "r05", "r03", "r09"]);
  assert.deepEqual(projectRacerCareer(totals), { ...career, recentRaces: [] });
});
