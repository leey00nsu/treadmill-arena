import { sql } from "drizzle-orm";
import { PAYOUT_MULTIPLIERS } from "../../entities/betting/rules";
import { ALL_OUT_AWARD_VERSION } from "../../entities/achievements/catalog.server";
import type { WalletDatabase, WalletTransaction } from "../../entities/wallet/ledger";
import { retentionStatus, type RaceRetentionMetrics, type ReplayRetentionMetrics } from "../../shared/db/schema";
import { ownsRace, type Runner } from "./runtime-owner";

type Database = Pick<WalletDatabase, "execute" | "transaction">;
const batchSize = 10;
const expired = sql`coalesce(r.finished_at, r.cancelled_at) <= now() - interval '168 hours'`;

// Compare the published order and official records before discarding the independent copy.
// jsonb_to_record unpacks the (usually toasted) result once. Never cast untrusted metadata.
const consistent = sql`
  r.track_config->>'preset' = r.track_condition
  and (not (r.track_config ? 'version') or r.track_config->'version' in ('2'::jsonb,'3'::jsonb))
  and not exists (select 1 from race_preparations p where p.race_id = r.id)
  and r.total_bet_pool = (select coalesce(sum(b.amount), 0) from bets b where b.race_id = r.id)
  and not exists (
    select 1 from bets b
    join race_entries placed on placed.race_id = b.race_id and placed.id = b.entry_id
    where b.race_id = r.id and (
      b.payout is distinct from case
        when r.status = 'CANCELLED' or r.result_reason is not null then b.amount
        else floor(b.amount * coalesce((array[${sql.join(PAYOUT_MULTIPLIERS.map(m => sql`${m}::numeric`), sql`, `)}])[placed.final_rank], 0))
      end or (b.status = 'REFUNDED') <> (r.status = 'CANCELLED' or r.result_reason is not null)
      or b.payout > 0 and not exists (
        select 1 from point_ledger l where l.user_id = b.user_id and l.reference_id = b.id::text
          and l.type = case when b.status = 'REFUNDED' then 'REFUND' else 'PAYOUT' end and l.amount = b.payout
      )
    )
  )
  and (select count(*) between 8 and 10 and max(e.lane_index) = count(*) - 1
      and sum(e.user_bet_pool) = r.total_bet_pool
      and bool_and(coalesce(jsonb_typeof(e.snapshot->'name') = 'string'
        and length(e.snapshot->>'name') > 0 and jsonb_typeof(e.collider_data) = 'object', false))
      and case when r.status = 'CANCELLED' then
        r.cancelled_at >= r.betting_ends_at and count(e.final_rank) = 0 and count(e.eliminated_at_tick) = 0
      else
        p.track = r.track_config and p."overtimePlaybackRate" = case
          when r.track_config->>'version' = '3' then '2'::jsonb else '3'::jsonb end
        and p."racerIds" = jsonb_agg(e.racer_id order by e.lane_index)
        and jsonb_typeof(p."endTick") = 'number' and p."endTick"::text ~ '^[1-9][0-9]{0,4}$'
        and p."endTick" <= case when r.track_config->>'version' = '3' then '10800'::jsonb else '5400'::jsonb end
        and case when jsonb_typeof(p.rankings) = 'array' and jsonb_typeof(p.eliminations) = 'array'
          then jsonb_array_length(p.rankings) = count(*) and jsonb_array_length(p.eliminations) = count(e.eliminated_at_tick)
          else false end
        and bool_and(e.eliminated_at_tick is null or (to_jsonb(e.eliminated_at_tick) <= p."endTick"
          and p.eliminations @> jsonb_build_array(jsonb_build_object('racerId', e.racer_id, 'tick', e.eliminated_at_tick))))
        and case when r.result_reason = 'ALL_OUT' then
          count(e.final_rank) = 0 and count(e.eliminated_at_tick) = count(*)
          and bool_and(p.rankings @> jsonb_build_array(jsonb_build_object(
            'racerId', e.racer_id, 'eliminatedAtTick', e.eliminated_at_tick)))
          and count(*) filter (where to_jsonb(e.eliminated_at_tick) = p."endTick") >= 2
        else count(e.final_rank) = count(*) and max(e.final_rank) = count(*)
          and bool_and(coalesce((e.final_rank = 1) = (e.racer_id = r.winner_racer_id)
            and p.rankings->(e.final_rank - 1)->>'racerId' = e.racer_id
            and p.rankings->(e.final_rank - 1)->'rank' = to_jsonb(e.final_rank)
            and p.rankings->(e.final_rank - 1)->'eliminatedAtTick' = coalesce(to_jsonb(e.eliminated_at_tick), 'null'::jsonb), false))
        end
      end
    from race_entries e cross join lateral jsonb_to_record(case when jsonb_typeof(r.prepared_result) = 'object'
      then r.prepared_result else '{}'::jsonb end) p(track jsonb, "overtimePlaybackRate" jsonb,
        "racerIds" jsonb, "endTick" jsonb, rankings jsonb, eliminations jsonb)
    where e.race_id = r.id group by p.track, p."overtimePlaybackRate", p."racerIds", p."endTick", p.rankings, p.eliminations)
`;

// These are the durable source keys used by settlement, cheers and pendingAllOutResults.
// The same mutually exclusive reasons drive the preview and the post-lock decision.
const reason = sql`case
  when r.round_number = (select max(round_number) from races) then 'latest'
  when r.status not in ('FINISHED','CANCELLED') then 'active'
  when not (${expired}) then 'recent'
  when exists (select 1 from bets b where b.race_id = r.id and b.status = 'PENDING') then 'unsettled'
  when exists (select 1 from achievement_reaction g where g.race_id = r.id and g.processed_at is null) then 'reaction'
  when exists (select 1 from achievement_activity a where a.processed_at is null and a.source_id = r.id::text)
    or exists (select 1 from bets b join achievement_activity a on a.user_id = b.user_id and a.source_id = b.id::text
      where b.race_id = r.id and a.processed_at is null)
    or exists (select 1 from achievement_reaction g join achievement_activity a
      on a.user_id = g.user_id and a.source_id = g.request_id::text
      where g.race_id = r.id and a.processed_at is null) then 'activity'
  when r.result_reason = 'ALL_OUT' and (
    exists (select 1 from achievement_activity a where a.kind = 'view' and a.source_id = r.id::text
      and not exists (select 1 from achievement_activity done where done.kind = 'all-out-view'
        and done.source_id = a.source_id and done.user_id = a.user_id))
    or exists (select 1 from bets b join achievement_activity a
        on a.user_id = b.user_id and a.kind = 'refund' and a.source_id = b.id::text
      where b.race_id = r.id and b.status = 'REFUNDED' and a.version < ${ALL_OUT_AWARD_VERSION}
        and not exists (select 1 from achievement_activity done where done.kind = 'all-out-refund'
          and done.user_id = b.user_id and done.source_id = b.id::text))
  ) then 'allOut'
  when (${consistent}) is not true then 'invalid'
  else 'eligible' end`;

export async function measureRaces(db: Pick<Database, "execute">): Promise<RaceRetentionMetrics> {
  const { rows: [row] } = await db.execute<{
    counts: Partial<RaceRetentionMetrics["protected"] & { eligible: number }> | null;
    databaseBytes: number; raceBytes: number; achievementEvidence: number; achievementPending: number; achievementRecent: number;
  }>(sql`
    select pg_database_size(current_database())::float8 as "databaseBytes",
      (pg_total_relation_size('races') + pg_total_relation_size('race_entries'))::float8 as "raceBytes",
      count(*) filter (where processed_at is null)::float8 as "achievementPending",
      count(*) filter (where processed_at > now() - interval '720 hours')::float8 as "achievementRecent",
      count(*) filter (where processed_at <= now() - interval '720 hours')::float8 as "achievementEvidence",
      (select jsonb_object_agg(key, n) from (
        select ${reason} as key, count(*) n from races r where not r.compacted group by 1
      ) reasons) as counts from achievement_activity`);
  const { counts, ...sizes } = row;
  const { eligible = 0, ...protectedCounts } = counts ?? {};
  // The state constraint already requires payload IS NULL. No remaining field is disposable:
  // even the version and source key are used for legacy ALL_OUT recovery and deduplication.
  return { ...sizes, eligible, achievementEligible: 0, protected: {
    latest: 0, active: 0, recent: 0, unsettled: 0, activity: 0, reaction: 0, allOut: 0, invalid: 0, ...protectedCounts,
  } };
}

async function requireOwner(tx: WalletTransaction, owner: Runner, signal: AbortSignal) {
  signal.throwIfAborted();
  if (!await ownsRace(tx, owner)) throw new Error("Retention ownership changed.");
  signal.throwIfAborted();
}

// Never hold the race transition lock over filesystem I/O. The guard runs
// separately for every unlink/rmdir, after the final directory inspection.
export async function removeOwnedReplay(db: Database, owner: Runner, signal: AbortSignal, remove: () => Promise<boolean>) {
  await db.transaction(tx => requireOwner(tx, owner, signal));
  signal.throwIfAborted();
  return remove();
}

async function compactOne(tx: WalletTransaction, id: string, owner: Runner, signal: AbortSignal) {
  const locked = await tx.execute(sql`select id from races where id = ${id} and not compacted for update skip locked`);
  if (!locked.rowCount) return false;
  const entries = await tx.execute(sql`select id from race_entries where race_id = ${id} for update nowait`);
  const { rows: [race] } = await tx.execute(sql`select ${reason} as reason from races r where r.id = ${id}`);
  if (race.reason !== "eligible") return false;

  // Do all heavy reads and writes before acquiring the runtime transition lock.
  // A lost owner rolls back both writes. The FK also rejects a partial update at commit.
  await tx.execute(sql`set constraints race_entries_detail_fk deferred`);
  const changed = await tx.execute(sql`update race_entries set compacted = true,
    collider_data = null, snapshot = jsonb_build_object('name', snapshot->'name') where race_id = ${id}`);
  const updated = await tx.execute(sql`update races set compacted = true,
    archived_end_tick = (prepared_result->>'endTick')::integer, prepared_result = null,
    strong_collisions = null, announcer_plan = null where id = ${id} and not compacted`);
  if (changed.rowCount !== entries.rowCount || updated.rowCount !== 1) throw new Error("Incomplete compaction.");
  await tx.execute(sql`set constraints race_entries_detail_fk immediate`);
  await requireOwner(tx, owner, signal);
  return true;
}

export async function compactBatch(db: Database, owner: Runner, signal: AbortSignal, cursor = 0) {
  const result = { cursor, processed: 0, failures: 0 };
  if (signal.aborted || !await db.transaction(tx => ownsRace(tx, owner))) return result;
  const { rows } = await db.execute<{ id: string; round: number }>(sql`
    select r.id, r.round_number::float8 as round from races r
    where not r.compacted and r.round_number > ${cursor} and ${expired}
      and r.round_number < (select max(round_number) from races)
    order by r.round_number limit ${batchSize}`);
  for (const row of rows) {
    if (signal.aborted) return result;
    // Advance even on contention or malformed input. Wrap only at the end of the scan.
    result.cursor = row.round;
    try {
      if (await db.transaction(tx => compactOne(tx, row.id, owner, signal))) result.processed++;
    } catch {
      result.failures++;
      if (signal.aborted || !await db.transaction(tx => ownsRace(tx, owner))) return result;
    }
  }
  if (rows.length < batchSize) result.cursor = 0;
  return result;
}

export async function recordRetention(db: Database, owner: Runner, signal: AbortSignal,
  job: "races" | "replays", processed: number, failures: number, metrics?: RaceRetentionMetrics | ReplayRetentionMetrics,
) {
  await db.transaction(async tx => {
    await requireOwner(tx, owner, signal);
    const now = sql`clock_timestamp()`;
    const update = {
      attemptedAt: now, processed, failures, ...(failures ? { failedAt: now } : { succeededAt: now }),
      ...(metrics && { metrics, measuredAt: now }),
    };
    await tx.insert(retentionStatus).values({ job, ...update }).onConflictDoUpdate({ target: retentionStatus.job, set: update });
  });
}

// Wall time only. Keep owners and every game/ledger FK intact for late
// settlement, refunds and pending orders. SKIP LOCKED defers active writers.
export async function expireGuests(tx: WalletTransaction) {
  await tx.execute(sql`
    with due as (
      select id from "user" where guest_last_active_at <= statement_timestamp() - interval '2160 hours'
      order by guest_last_active_at limit 100 for update skip locked
    ), expired as (
      update "user" u set guest_state='expired', guest_last_active_at=null,
        guest_return_hash=null, guest_browser_hash=null from due where u.id=due.id returning u.id
    ) delete from session s using expired where s.user_id=expired.id`);
  await tx.execute(sql`delete from guest_flow where session_id in (
    select session_id from guest_flow where expires_at <= statement_timestamp() limit 100 for update skip locked)`);
  await tx.execute(sql`delete from guest_ip_issue where id in (
    select id from guest_ip_issue where issued_at <= statement_timestamp() - interval '60 minutes'
    order by issued_at limit 100 for update skip locked)`);
  await tx.execute(sql`delete from guest_issue where browser_hash in (
    select browser_hash from guest_issue where issued_at <= statement_timestamp() - interval '24 hours'
    limit 100 for update skip locked)`);
}

export async function runRetentionCycle(db: Database, owner: Runner, signal: AbortSignal, cursor: number, measure: boolean) {
  let result = { cursor, processed: 0, failures: 0 };
  let metrics: RaceRetentionMetrics | undefined;
  try {
    if (!await db.transaction(tx => ownsRace(tx, owner))) return result;
    if (measure) await db.transaction(async tx => {
      await requireOwner(tx, owner, signal);
      await expireGuests(tx);
    }).catch(() => { result.failures++; });
    if (measure) metrics = await measureRaces(db).catch(() => { result.failures++; return undefined; });
    const batch = await compactBatch(db, owner, signal, cursor);
    result = { ...batch, failures: result.failures + batch.failures };
  } catch {
    result.failures++;
  }
  if (!signal.aborted) await recordRetention(db, owner, signal, "races", result.processed, result.failures, metrics);
  return result;
}
