import "server-only";

import { sql, type SQL } from "drizzle-orm";
import type { AdminQuery } from "./query";
import { pointTypes } from "./types";

// Every branch projects a fact, never a source row. Only the ledger branch carries
// amounts. Other facts reference its ID, including settlement and order outcomes.
const action = sql`case when a.id is not null then jsonb_build_object(
  'action', jsonb_build_object('id',a.id,'actorId',a.actor_id,'reason',a.reason,'occurredAt',a.occurred_at,
    'before',coalesce(to_jsonb(a.before_points),to_jsonb(a.before_enabled)),
    'after',coalesce(to_jsonb(a.after_points),to_jsonb(a.after_enabled)))) else '{}'::jsonb end`;

const points = sql`
  select 'ledger:' || l.id, l.created_at, 'points', 'POINTS', l.user_id,
    coalesce(br.race_id,b.race_id,r.id), 'SUCCESS', l.id::text,
    jsonb_build_object('pointType',l.type,'amount',l.amount,'balanceAfter',l.balance_after) || ${action}
  from point_ledger l
  left join admin_action a on a.ledger_id=l.id and a.target_id=l.user_id
  left join bet_receipts br on l.type='BET' and br.user_id=l.user_id and br.request_id::text=l.reference_id
  left join bets b on l.type in ('PAYOUT','REFUND') and b.user_id=l.user_id and b.id::text=l.reference_id
  left join races r on l.type in ('RELIEF','GOLDEN_CHEER','LOCAL_GOLDEN_REFUND') and r.id::text=l.reference_id`;

const raceEvents = (asOf: string) => sql`
  select 'race:' || r.id || ':' || e.kind, e.at, 'race', e.kind, null::text, r.id, e.result, null::text,
    jsonb_strip_nulls(jsonb_build_object('scheduledAt',e.scheduled,'winnerRacerId',e.winner))
  from races r cross join lateral (values
    ('BETTING_OPENED',r.created_at,'SUCCESS',null::timestamptz,null::text),
    ('BETTING_CLOSED',r.betting_closed_at,'SUCCESS',r.betting_ends_at,null),
    ('RACE_STARTED',r.started_at,'SUCCESS',r.race_starts_at,null),
    ('RACE_FINISHED',case when r.status='FINISHED' and r.finished_at <= ${asOf}::timestamptz
      then r.finished_at end,'SUCCESS',null,r.winner_racer_id),
    ('RACE_CANCELLED',r.cancelled_at,r.cancel_reason,null,null)
  ) e(kind,at,result,scheduled,winner) where e.at is not null
  union all
  select 'settlement:' || b.id, b.settled_at, 'race', 'SETTLEMENT', b.user_id, b.race_id,
    b.status, l.id::text, '{}'::jsonb
  from bets b join races r on r.id=b.race_id
  left join point_ledger l on l.user_id=b.user_id and l.reference_id=b.id::text
    and l.type=case when b.status='REFUNDED' then 'REFUND' else 'PAYOUT' end
  where b.settled_at is not null and coalesce(r.finished_at,r.cancelled_at) <= ${asOf}::timestamptz`;

const signups = sql`
  select 'signup:' || id, created_at at time zone 'UTC', 'user', 'SIGNUP', id,
    null::uuid, 'SUCCESS', null::text, '{}'::jsonb from "user"`;

const achievements = sql`
  select 'achievement:' || t.id, t.occurred_at, 'achievement',
    case when t.enabled then 'ACHIEVEMENT_ON' else 'ACHIEVEMENT_OFF' end, t.user_id,
    coalesce(b.race_id,g.race_id,r.id), 'SUCCESS', null::text,
    jsonb_build_object('achievementId',t.achievement_id) || ${action}
  from achievement_transition t
  left join admin_action a on a.id=t.action_id and a.target_id=t.user_id
  left join achievement_activity s on s.id=t.activity_id and s.user_id=t.user_id
  left join bets b on s.kind in ('settlement','refund','all-out-refund') and b.user_id=t.user_id and b.id::text=s.source_id
  left join achievement_reaction g on s.kind='reaction' and g.user_id=t.user_id and g.request_id::text=s.source_id
  left join races r on s.kind in ('view','all-out-view','relief','reaction-result') and r.id::text=s.source_id`;

const usage = sql`
  select 'purchase:' || l.id, l.created_at, 'usage', 'PURCHASE', l.user_id, null::uuid, 'SUCCESS',
    l.id::text, jsonb_build_object('itemId',o.item_id)
  from point_ledger l join collection_ownership o on o.user_id=l.user_id and o.item_id=l.reference_id
  where l.type='COLLECTION_PURCHASE'
  union all
  select 'golden:' || g.race_id || ':' || g.user_id || ':' || e.kind, e.at, 'usage', e.kind,
    g.user_id, g.race_id, 'SUCCESS', l.id::text, jsonb_build_object('racerId',g.racer_id)
  from achievement_reaction g
  cross join lateral (values ('GOLDEN_ACCEPTED',g.accepted_at),('GOLDEN_BROADCAST',g.broadcast_at)) e(kind,at)
  left join point_ledger l on l.type='GOLDEN_CHEER' and l.user_id=g.user_id and l.reference_id=g.race_id::text
  where g.golden and e.at is not null
  union all
  select 'marquee:' || m.id || ':' || e.kind, e.at, 'usage', e.kind, m.user_id, null::uuid,
    'SUCCESS', l.id::text, '{}'::jsonb
  from marquee_order m cross join lateral (values
    ('MARQUEE_ACCEPTED',m.accepted_at),('MARQUEE_STARTED',m.started_at),
    ('MARQUEE_COMPLETED',m.completed_at),('MARQUEE_CANCELLED',m.cancelled_at)
  ) e(kind,at)
  left join point_ledger l on l.user_id=m.user_id and l.reference_id=m.id::text
    and l.type=case when e.kind='MARQUEE_CANCELLED' then 'MARQUEE_REFUND' else 'MARQUEE_PURCHASE' end
  where e.at is not null`;

function sources({ category, pointType, retentionCutoff, asOf }: AdminQuery) {
  const operations = sql`
    select 'operation:' || source_id, occurred_at, case when user_id is null then 'system' else 'user' end,
      kind, user_id, race_id, code, null::text, jsonb_build_object('count',count)
    from operation_event where kind='NICKNAME_CHANGED' or occurred_at > ${retentionCutoff}::timestamptz`;
  if (pointType || category === "points") return points;
  const races = raceEvents(asOf);
  const byCategory = { race: races, user: signups, achievement: achievements, usage, system: operations };
  const parts = category === "user" ? [signups, operations] : category ? [byCategory[category]]
    : [points, races, signups, achievements, usage, operations];
  return sql.join(parts, sql` union all `);
}

export function during(column: SQL, { startsAt, endsBefore, asOf }: AdminQuery["real"]) {
  return sql`${column} >= ${startsAt ?? "-infinity"}::timestamptz
    and ${column} < ${endsBefore ?? "infinity"}::timestamptz and ${column} <= ${asOf}::timestamptz`;
}

export function eventPage(query: AdminQuery) {
  const { category, userId, round, pointType, cursor, limit } = query;
  const game = during(sql`e.occurred_at`, query);
  const real = during(sql`e.occurred_at`, query.real);
  const conditions = [query.asOf === query.real.asOf || pointType || category === "points" ? game
    : sql`case when e.category='system' or e.kind in ('LOGIN','SIGNUP') then ${real} else ${game} end`];
  if (category) conditions.push(sql`e.category=${category}`);
  if (userId) conditions.push(sql`e.user_id=${userId}`);
  if (round) conditions.push(sql`r.daily_round_number=${round}::bigint`);
  if (pointType === "UNKNOWN") {
    const known = Object.keys(pointTypes).filter(type => type !== "UNKNOWN");
    conditions.push(sql`e.detail->>'pointType' not in ${known}`);
  } else if (pointType) conditions.push(sql`e.detail->>'pointType'=${pointType}`);
  if (cursor) conditions.push(sql`(e.occurred_at,e.key collate "C") <
    (${cursor.occurredAt}::timestamptz,${cursor.key}::text)`);

  return sql`
    with events(key,occurred_at,category,kind,user_id,race_id,result,ledger_id,detail) as (${sources(query)})
    select e.key, to_char(e.occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "occurredAt",
      e.category,e.kind,e.user_id as "userId",p.nickname,r.round_number::float8 as "roundNumber",
      to_char(r.round_date,'YYYY-MM-DD') as "roundDate",r.daily_round_number as "dailyRoundNumber",
      e.result,e.ledger_id as "ledgerId",
      e.detail || case when r.result_reason='ALL_OUT' and r.finished_at <= ${query.asOf}::timestamptz
        and (e.kind in ('RACE_FINISHED','SETTLEMENT') or e.detail->>'pointType'='REFUND')
        then jsonb_build_object('resultReason',r.result_reason) else '{}'::jsonb end as detail
    from events e left join player_profile p on p.user_id=e.user_id left join races r on r.id=e.race_id
    where ${sql.join(conditions, sql` and `)}
    order by e.occurred_at desc,e.key collate "C" desc limit ${limit + 1}`;
}
