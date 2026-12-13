import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type Client, type PoolClient } from "pg";
import { recordAchievementActivity } from "../../entities/achievements/store.server";
import { lockWallet } from "../../entities/wallet/ledger";
import { CHEER_COOLDOWN_MS } from "../../shared/cheers";
import * as schema from "../../shared/db/schema";
import { readProfile } from "../../entities/player-profile/store";
import { audienceItemId } from "../../entities/collection/catalog";
import type { AudienceProfile } from "./audience";
import { createCheerReceiver, type CheerLogin, type CheerState, type CheerStore } from "./cheers";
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

// 단일 문장의 스냅샷으로 경기, 베팅 참여 계정 수와 금액, 확정 순위를 함께 읽는다. 미편성에도 DB 시각을 반환한다.
export async function readCurrentRace(client: Pick<Pool, "query"> = getPool()): Promise<RaceRead> {
  const { rows } = await client.query<CurrentRace & { serverTime: Date }>(`
    select statement_timestamp() as "serverTime",
      r.id, r.round_number::float8 as "roundNumber", r.status, r.track_config as "trackConfig",
      (select count(distinct b.user_id)::int from bets b where b.race_id = r.id) as "participantCount",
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

// 인증 이후에도 로그아웃·만료가 가능하므로 경기와 같은 스냅샷에서 세션을 다시 확인한다.
async function cheerSnapshot(client: Client | PoolClient, login: CheerLogin, racerId: string): Promise<CheerState> {
  const sampledAt = performance.now();
  const { rows } = await client.query<Omit<CheerState, "sampledAt">>(`
    select statement_timestamp() as "serverTime",
      s.expires_at at time zone 'UTC' as "expiresAt", p.nickname,
      r.id as "raceId", r.status, r.race_starts_at as "raceStartsAt", r.race_ends_at as "raceEndsAt",
      (r.prepared_result ->> 'endTick')::integer as "endTick",
      r.prepared_result -> 'eliminations' as eliminations,
      exists(select 1 from race_entries where race_id=r.id and racer_id=$3) as entered
    from (values (1)) as anchor(n)
    left join session s on s.user_id=$1 and s.token=$2
    left join player_profile p on p.user_id=s.user_id
    left join (select * from races order by round_number desc limit 1) r on true
  `, [login.userId, login.token, racerId]);
  return { ...rows[0], sampledAt };
}

export async function readCheerState(client: Client | PoolClient, login: CheerLogin, racerId: string): Promise<CheerState> {
  let state = await cheerSnapshot(client, login, racerId);
  if (!state.expiresAt || state.expiresAt <= state.serverTime) return state;
  if (state.nickname === null) {
    // The first profile read commits independently. Recheck the race and session after any insert wait.
    await readProfile(drizzle(client), { user: { id: login.userId } });
    state = await cheerSnapshot(client, login, racerId);
  }
  // A logout may have committed while the race snapshot was being read.
  const session = await client.query<{ expiresAt: Date }>(`
    select expires_at at time zone 'UTC' as "expiresAt" from session where user_id=$1 and token=$2
  `, [login.userId, login.token]);
  return { ...state, expiresAt: session.rows[0]?.expiresAt ?? null };
}

export function createCheerStore(pool: () => Pool): CheerStore {
  const { achievementReaction: reactions, races, session } = schema;
  return {
    async transact(login, input, decide) {
      const { userId, token } = login;
      const { requestId, raceId, racerId } = input;
      const client = await pool().connect();
      try {
        return await drizzle(client, { schema }).transaction(async tx => {
          await lockWallet(tx, userId);
          // finish() needs FOR UPDATE. Once FINISHED is visible, all accepted
          // reactions for the race are committed and no new one can enter.
          await tx.select({ id: races.id }).from(races).where(eq(races.id, raceId)).for("share");
          await tx.select({ id: session.id }).from(session)
            .where(and(eq(session.userId, userId), eq(session.token, token))).for("share");
          const [previous] = await tx.select().from(reactions)
            .where(and(eq(reactions.userId, userId), eq(reactions.requestId, requestId)));
          const [latest] = await tx.select({ time: reactions.acceptedAt }).from(reactions)
            .where(eq(reactions.userId, userId)).orderBy(desc(reactions.acceptedAt)).limit(1);
          const state = await readCheerState(client, login, racerId);
          const result = decide(state, previous, latest && latest.time.getTime() + CHEER_COOLDOWN_MS);
          if (result.fresh) {
            const { kind, viewingMs, acceptedAt } = result.fresh;
            const saved = await tx.insert(reactions).values({ userId, requestId, raceId, racerId, kind, viewingMs, acceptedAt });
            if (saved.rowCount !== 1 || !await recordAchievementActivity(
              tx, userId, requestId, { type: "reaction", raceId, kind }, acceptedAt,
            )) throw new Error("Incomplete audience reaction");
          }
          return result;
        });
      } finally {
        client.release();
      }
    },
  };
}

// Only the target connection supplies the account and session. Never use the viewer's cookies.
export async function readAudienceName(client: Client | PoolClient, login: CheerLogin) {
  const current = async () => {
    const start = performance.now();
    const { rows: [row] } = await client.query<{ nickname: string | null; remaining: number }>(`
      select p.nickname,
        extract(epoch from ((s.expires_at at time zone 'UTC') - statement_timestamp()))::float8 * 1000 as remaining
      from session s left join player_profile p on p.user_id=s.user_id
      where s.user_id=$1 and s.token=$2 and s.expires_at > (statement_timestamp() at time zone 'UTC')
    `, [login.userId, login.token]);
    return row && row.remaining > performance.now() - start ? row : undefined;
  };
  const row = await current();
  if (!row) return null;
  if (row.nickname === null) {
    // Sessions issued before automatic naming may still have no profile.
    await readProfile(drizzle(client), { user: { id: login.userId } });
  }
  // Recheck revocation and name changes after any wait on the profile.
  return (await current())?.nickname ?? null;
}

async function currentAudienceName(login: CheerLogin) {
  const client = await getPool().connect();
  try {
    return await readAudienceName(client, login);
  } finally {
    client.release();
  }
}

// The home stream needs only the session and the two equipped items.
async function readAudience(tokens: string[]): Promise<AudienceProfile[]> {
  const { rows } = await getPool().query<AudienceProfile & { ownsAvatar: boolean; ownsTitle: boolean }>(`
    select s.token, s.user_id as "userId",
      extract(epoch from ((s.expires_at at time zone 'UTC') - statement_timestamp()))::float8 * 1000 as "remainingMs",
      e.avatar, e.title, a.item_id is not null as "ownsAvatar", t.item_id is not null as "ownsTitle"
    from session s
    left join collection_equipment e on e.user_id=s.user_id
    left join collection_ownership a on a.user_id=s.user_id and a.item_id=e.avatar
    left join collection_ownership t on t.user_id=s.user_id and t.item_id=e.title
    where s.token=any($1::text[]) and s.expires_at > (statement_timestamp() at time zone 'UTC')
  `, [tokens]);
  return rows.map(row => ({
    userId: row.userId, token: row.token, remainingMs: row.remainingMs,
    avatar: audienceItemId("avatar", row.avatar, row.ownsAvatar) ?? "default",
    title: audienceItemId("title", row.title, row.ownsTitle),
  }));
}

// Next.js 경로별 번들이 같은 Node 프로세스의 구독 집합과 응원 제한 상태를 공유한다.
const runtime = globalThis as typeof globalThis & {
  treadmillArenaRaceFeed?: ReturnType<typeof createRaceFeed>;
  treadmillArenaCheer?: ReturnType<typeof createCheerReceiver>;
};
export const raceFeed = runtime.treadmillArenaRaceFeed ??= createRaceFeed(readCurrentRace, undefined, readAudience, currentAudienceName);
export const receiveCheer = runtime.treadmillArenaCheer ??= createCheerReceiver(
  createCheerStore(getPool), raceFeed.audienceKey, raceFeed.broadcastCheer,
);
