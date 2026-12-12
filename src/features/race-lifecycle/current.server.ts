import "server-only";

import { Pool } from "pg";
import type { CurrentRace, RaceRead } from "./snapshot";
import { createRaceFeed } from "./stream";

let pool: Pool | undefined;

function getPool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("경기 DB 설정이 없습니다.");
  pool = new Pool({
    connectionString, max: 2, connectionTimeoutMillis: 2000, statement_timeout: 2000,
    query_timeout: 3000, idleTimeoutMillis: 5000, allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("경기 조회 연결이 끊어졌습니다."));
  return pool;
}

// 단일 문장의 스냅샷으로 경기, 실제 베팅액과 확정 순위를 함께 읽는다. 미편성에도 DB 시각을 반환한다.
export async function readCurrentRace(client: Pick<Pool, "query"> = getPool()): Promise<RaceRead> {
  const { rows } = await client.query<CurrentRace & { serverTime: Date }>(`
    select statement_timestamp() as "serverTime",
      r.id, r.round_number::float8 as "roundNumber", r.status, r.track_config as "trackConfig",
      r.total_bet_pool as "totalBetPool", r.betting_ends_at as "bettingEndsAt", r.published_at as "publishedAt",
      r.race_starts_at as "raceStartsAt", r.race_ends_at as "raceEndsAt",
      r.replay_url as "replayUrl", r.falls_url as "fallsUrl",
      (r.prepared_result ->> 'endTick')::integer as "endTick",
      r.prepared_result -> 'eliminations' as eliminations,
      r.winner_racer_id as "winnerRacerId", r.finished_at as "finishedAt",
      r.cancelled_at as "cancelledAt", r.cancel_reason as "cancelReason",
      (select json_agg(json_build_object(
        'racerId', e.racer_id, 'laneIndex', e.lane_index, 'snapshot', e.snapshot,
        'userBetPool', e.user_bet_pool, 'finalRank', e.final_rank, 'eliminatedAtTick', e.eliminated_at_tick, 'eliminatedAtMs', e.eliminated_at_ms
      ) order by e.lane_index) from race_entries e where e.race_id = r.id) as entries
    from (values (1)) as anchor(n)
    left join (select * from races order by round_number desc limit 1) r on true
  `);
  const row = rows[0];
  return { serverTime: row.serverTime, race: row.id ? row : null };
}

export const raceFeed = createRaceFeed(readCurrentRace);
