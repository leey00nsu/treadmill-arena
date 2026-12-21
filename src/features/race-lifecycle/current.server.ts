import "server-only";

import { and, desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type Client, type PoolClient } from "pg";
import { raceTimestamp } from "../../shared/local-dev/clock-db";
import type { RaceClock } from "../../shared/local-dev/clock";
import { localPoolOptions, toolsConfig } from "../../shared/local-dev/database";
import { readMarqueeBroadcast } from "../../entities/marquee/timeline";
import { recordAchievementActivity } from "../../entities/achievements/store.server";
import { changePoints, lockWallet, type WalletDatabase, type WalletTransaction } from "../../entities/wallet/ledger";
import { CHEER_COOLDOWN_MS, GOLDEN_CHEER_PRICE, type CheerStatus, type CheerStatusRequest } from "../../shared/cheers";
import { webWriteOptions } from "../../shared/db/connection";
import * as schema from "../../shared/db/schema";
import { readProfile } from "../../entities/player-profile/store";
import { audienceItemId } from "../../entities/collection/catalog";
import type { AudienceProfile } from "./audience";
import {
  createCheerReceiver, matchesReceipt, replayCheer, type CheerDecision, type CheerLogin, type CheerState, type CheerStore,
} from "./cheers";
import { publicRuntime, type Deployment } from "./runtime";
import { runtimeId } from "./runtime-config";
import type { CurrentRace, RaceRead } from "./snapshot";
import { createRaceFeed } from "./stream";

let pool: Pool | undefined;

function getPool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("경기 DB 설정이 없습니다.");
  pool = new Pool({
    ...localPoolOptions(), ...webWriteOptions(), connectionString, max: 2, connectionTimeoutMillis: 2000, statement_timeout: 2000,
    query_timeout: 3000, idleTimeoutMillis: 5000, allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("경기 조회 연결이 끊어졌습니다."));
  return pool;
}

// Both timestamps and the clock version belong to the race statement snapshot.
function clockFields() {
  return toolsConfig() ? `
    devtools.race_time(statement_timestamp()) as "serverTime",
    (select json_build_object('version',version,'rate',rate,'speed',speed,
      'realMs',real_ms,'raceMs',race_ms,'advancing',advancing,'resetting',resetting,
      'sampleMs',floor(extract(epoch from statement_timestamp())*1000)) from devtools.clock where id=1) as clock`
    : 'statement_timestamp() as "serverTime"';
}

// 단일 문장의 스냅샷으로 경기, 베팅 참여 계정 수와 금액, 확정 순위를 함께 읽는다. 미편성에도 DB 시각을 반환한다.
export async function readCurrentRace(client: Pick<Pool, "query"> = getPool()): Promise<RaceRead> {
  type Pointer = Pick<Deployment, "completedAt" | "targetVersion" | "previousVersion" | "requestedAt">;
  const { rows } = await client.query<CurrentRace & Pointer & {
    serverTime: Date; clock?: RaceClock & { sampleMs: number }; deploymentStatus: Deployment["status"] | null;
  }>(`
    select ${clockFields()},
      d.status as "deploymentStatus", d.completed_at as "completedAt", d.requested_at as "requestedAt",
      d.previous_version as "previousVersion", d.target_version as "targetVersion",
      to_char(r.round_date, 'YYYY-MM-DD') as "roundDate", r.daily_round_number as "dailyRoundNumber",
      r.id, r.round_number::float8 as "roundNumber", r.status, r.track_config as "trackConfig",
      (select count(distinct b.user_id)::int from bets b where b.race_id = r.id) as "participantCount",
      r.total_bet_pool as "totalBetPool", r.betting_ends_at as "bettingEndsAt", r.published_at as "publishedAt",
      r.fixed_start as "fixedStart", r.race_starts_at as "raceStartsAt", r.race_ends_at as "raceEndsAt",
      r.replay_url as "replayUrl", r.falls_url as "fallsUrl",
      case when jsonb_typeof(r.announcer_plan) = 'object' then r.announcer_plan - 'rotation' end as "announcerPlan",
      (r.prepared_result ->> 'endTick')::integer as "endTick",
      r.prepared_result -> 'eliminations' as eliminations,
      r.result_reason as "resultReason", r.winner_racer_id as "winnerRacerId", r.finished_at as "finishedAt",
      r.cancelled_at as "cancelledAt", r.cancel_reason as "cancelReason",
      (select json_agg(json_build_object(
        'racerId', e.racer_id, 'laneIndex', e.lane_index, 'snapshot', e.snapshot,
        'userBetPool', e.user_bet_pool, 'finalRank', e.final_rank, 'eliminatedAtTick', e.eliminated_at_tick, 'eliminatedAtMs', e.eliminated_at_ms
      ) order by e.lane_index) from race_entries e where e.race_id = r.id) as entries
    from (values (1)) as anchor(n)
    left join runtime_state s on s.id = 1
    left join runtime_deployment d on d.request_id = s.request_id
    left join (select * from races order by round_number desc limit 1) r on true
  `);
  const { serverTime, clock, deploymentStatus: status, completedAt, requestedAt, previousVersion, targetVersion, ...row } = rows[0];
  const race = row.id ? row : null;
  // An unbound installation is closed. Local spectators have no deployment lifecycle.
  if (!runtimeId(process.env.RUNTIME_VERSION)) return { serverTime, race, ...(clock && { clock }) };
  const runtime = publicRuntime(status && { status, completedAt, previousVersion, targetVersion });
  return { serverTime, race, runtime, drainStartedAt: status === "DRAINING" ? requestedAt : undefined };
}

// 인증 이후에도 로그아웃·만료가 가능하므로 경기와 같은 스냅샷에서 세션을 다시 확인한다.
async function cheerSnapshot(client: Client | PoolClient, login: CheerLogin, racerId: string): Promise<CheerState> {
  const sampledAt = performance.now();
  const { rows } = await client.query<Omit<CheerState, "sampledAt">>(`
    select ${clockFields()}, statement_timestamp() as "realTime",
      s.expires_at at time zone 'UTC' as "expiresAt", p.nickname,
      r.id as "raceId", r.status, r.race_starts_at as "raceStartsAt", r.race_ends_at as "raceEndsAt",
      (r.prepared_result ->> 'endTick')::integer as "endTick",
      r.prepared_result -> 'eliminations' as eliminations,
      (r.prepared_result ->> 'overtimePlaybackRate')::integer as "overtimePlaybackRate",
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
  if (!state.expiresAt || state.expiresAt <= (state.realTime ?? state.serverTime)) return state;
  if (state.nickname === null) {
    // Recheck the race and session after any wait for profile creation.
    await readProfile(drizzle(client), { user: { id: login.userId } });
    state = await cheerSnapshot(client, login, racerId);
  }
  // A logout may have committed while the race snapshot was being read.
  const session = await client.query<{ expiresAt: Date }>(`
    select expires_at at time zone 'UTC' as "expiresAt" from session where user_id=$1 and token=$2
  `, [login.userId, login.token]);
  return { ...state, expiresAt: session.rows[0]?.expiresAt ?? null };
}

// Both admission and private reconciliation read receipts under the same account lock.
async function cheerHistory(tx: WalletTransaction, { userId, token }: CheerLogin,
  { raceId, requestId }: { raceId: string; requestId?: string }, checkGolden: boolean,
) {
  const { achievementReaction: reactions, session } = schema;
  const owner = eq(reactions.userId, userId);
  const login = and(eq(session.userId, userId), eq(session.token, token));
  const [locked] = await tx.select({ id: session.id }).from(session).where(login).for("share");
  if (!locked) return;
  const [previous] = requestId ? await tx.select().from(reactions)
    .where(and(owner, eq(reactions.requestId, requestId))) : [];
  const [latest] = await tx.select({ time: reactions.acceptedAt }).from(reactions)
    .where(owner).orderBy(desc(reactions.acceptedAt)).limit(1);
  const [golden] = checkGolden ? await tx.select({ id: reactions.requestId }).from(reactions)
    .where(and(owner, eq(reactions.raceId, raceId), eq(reactions.golden, true))) : [];
  const [live] = await tx.select({ id: session.id }).from(session)
    .where(and(login, sql`${session.expiresAt} > (clock_timestamp() at time zone 'UTC')`));
  if (!live) return;
  return { previous, goldenUsed: !!golden, retryAtMs: latest ? latest.time.getTime() + CHEER_COOLDOWN_MS : 0 };
}

export async function readCheerStatus(db: WalletDatabase, login: CheerLogin, input: CheerStatusRequest): Promise<CheerStatus | null> {
  return db.transaction(async tx => {
    await lockWallet(tx, login.userId);
    const history = await cheerHistory(tx, login, input, true);
    if (!history) return null;
    const { goldenUsed, retryAtMs, previous } = history;
    const requestStatus = !input.requestId ? null : !previous ? "missing"
      : matchesReceipt(previous, { ...input, golden: true }) ? "accepted" : "conflict";
    return { goldenUsed, retryAtMs, requestStatus };
  });
}

// Roll back even a lazily allocated profile on a rejected paid action.
class GoldenRejection extends Error {
  constructor(readonly result: CheerDecision) { super(); }
}

export function createCheerStore(pool: () => Pool): CheerStore {
  const { achievementReaction: reactions, races } = schema;
  return {
    async recordBroadcast(userId, requestId, at) {
      await drizzle(pool()).update(reactions).set({
        broadcastAt: toolsConfig() ? sql`greatest(${reactions.acceptedAt}, ${raceTimestamp()})` : at,
      }).where(and(eq(reactions.userId, userId), eq(reactions.requestId, requestId),
        eq(reactions.golden, true), sql`${reactions.broadcastAt} is null`));
    },
    async transact(login, input, decide) {
      const { userId } = login;
      const { requestId, raceId, racerId } = input;
      const client = await pool().connect();
      try {
        return await drizzle(client, { schema }).transaction(async tx => {
          const account = await lockWallet(tx, userId);
          // finish() needs FOR UPDATE. Once FINISHED is visible, all accepted
          // reactions for the race are committed and no new one can enter.
          await tx.select({ id: races.id }).from(races).where(eq(races.id, raceId)).for("share");
          const history = await cheerHistory(tx, login, input, !!input.golden);
          if (!history) return { status: 401, body: { code: "LOGIN_REQUIRED" } };
          if (history.previous) return replayCheer(history.previous, input);

          const [appearance] = input.golden ? await readAudience([login.token], client) : [];
          const state = await readCheerState(client, login, racerId);
          const result = decide(state, undefined, history.retryAtMs);
          if (!result.fresh) {
            if (input.golden) throw new GoldenRejection(result);
            return result;
          }
          const { kind, viewingMs, acceptedAt, golden, phrase } = result.fresh;
          if (input.golden) {
            if (history.goldenUsed) throw new GoldenRejection({ status: 409, body: { code: "GOLDEN_ALREADY_USED" } });
            if (account.points < GOLDEN_CHEER_PRICE) {
              throw new GoldenRejection({ status: 409, body: { code: "INSUFFICIENT_POINTS" } });
            }
            if (!appearance || appearance.userId !== userId) throw new Error("Missing audience appearance");
            result.fresh.appearance = { avatar: appearance.avatar, title: appearance.title };
            const debit = await changePoints(tx, {
              userId, type: "GOLDEN_CHEER", referenceId: raceId, description: "황금 확성기",
              direction: "debit", amount: GOLDEN_CHEER_PRICE, createdAt: acceptedAt,
            });
            if (!debit.applied) throw new Error("Missing golden cheer receipt");
          }
          const saved = await tx.insert(reactions).values({
            userId, requestId, raceId, racerId, kind, viewingMs, acceptedAt, golden, phrase,
          });
          if (saved.rowCount !== 1 || !await recordAchievementActivity(
            tx, userId, requestId, { type: "reaction", raceId, kind, ...(input.golden && { golden: true }) }, acceptedAt,
          )) throw new Error("Incomplete audience reaction");
          return result;
        });
      } catch (error) {
        if (error instanceof GoldenRejection) return error.result;
        throw error;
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
async function readAudience(tokens: string[], client: Pool | PoolClient = getPool()): Promise<AudienceProfile[]> {
  const { rows } = await client.query<AudienceProfile & { ownsAvatar: boolean; ownsTitle: boolean }>(`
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

// Isolate the timeline row lock and its timeouts from the race/audience pool.
let signPool: Pool | undefined;
function readSign() {
  if (!signPool) {
    signPool = new Pool({
      ...localPoolOptions(), connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 2000,
      statement_timeout: 2000, query_timeout: 3000, idleTimeoutMillis: 5000, allowExitOnIdle: true,
    });
    signPool.on("error", () => console.error("전광판 조회 연결이 끊어졌습니다."));
  }
  return readMarqueeBroadcast(drizzle(signPool, { schema }));
}

// Next.js 경로별 번들이 같은 Node 프로세스의 구독 집합과 응원 제한 상태를 공유한다.
const runtime = globalThis as typeof globalThis & {
  treadmillArenaRaceFeed?: ReturnType<typeof createRaceFeed>;
  treadmillArenaCheer?: ReturnType<typeof createCheerReceiver>;
};
export const raceFeed = runtime.treadmillArenaRaceFeed ??= createRaceFeed(readCurrentRace, undefined, readAudience, currentAudienceName, readSign);
export const receiveCheer = runtime.treadmillArenaCheer ??= createCheerReceiver(
  createCheerStore(getPool), raceFeed.audienceKey, raceFeed.broadcastCheer,
);
