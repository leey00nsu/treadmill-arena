import { rankingQuery } from "@/entities/rankings/query";
import { readRankings } from "@/entities/rankings/store.server";
import { database, invalid, json, pointSession } from "../points";

type RankingsApi = {
  session: typeof pointSession;
  database: () => Parameters<typeof readRankings>[0];
  now: () => number;
};

export async function rankingsRequest(request: Request, api: RankingsApi = { session: pointSession, database, now: Date.now }) {
  try {
    const now = api.now();
    const query = rankingQuery(new URL(request.url).searchParams, now);
    if (!query) return invalid();
    if (query === "changed") return json(409, { code: "RANKINGS_CHANGED" });
    const session = await api.session(request.headers);
    const viewer = session && session.session.expiresAt.getTime() > now ? session : null;
    const result = await readRankings(api.database(), query, viewer);
    if (result === "changed") return json(409, { code: "RANKINGS_CHANGED" });
    return json(200, result);
  } catch {
    return json(503, { code: "RANKINGS_UNAVAILABLE" });
  }
}
