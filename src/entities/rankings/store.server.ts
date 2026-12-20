import "server-only";

import { sql, type SQL } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { toolsConfig } from "@/shared/local-dev/database";
import { minimumDecisions, rankingPageSize, type Rankings } from "@/shared/rankings";
import { hitRate } from "../betting/rules";
import { audienceItemId } from "../collection/catalog";
import { isPublicNickname, publicProfile } from "../player-profile/policy";
import type { RankingQuery } from "./query";

type Database = Pick<ReturnType<typeof createDatabaseConnection>["db"], "execute">;
type Viewer = { user: { id: string }; session: { token: string } };

// bets is unique per (user_id, race_id). Joining historical receipts here
// would multiply both the principal and the number of decisions.
function pointScores(all: boolean, settled: SQL) {
  const valid = sql`from bets b join members using (user_id) join races r on r.id = b.race_id
    where r.status = 'FINISHED' and r.result_reason is null and ${settled}`;
  if (!all) return sql`
    select b.user_id, sum(b.payout::bigint - b.amount)::bigint as score,
      count(*) filter (where b.status in ('WON','LOST')) as decisions
    ${valid} and b.status in ('WON','LOST','DRAW') group by b.user_id`;

  // Current holdings include pending stakes even during a refund. Aggregate
  // those separately so a pending stake is never repeated per settled race.
  return sql`
    select m.user_id, m.points + coalesce(pending.stake, 0) as score, coalesce(d.decisions, 0) as decisions
    from members m
    left join (
      select b.user_id, count(*) as decisions
      ${valid} and b.status in ('WON','LOST') group by b.user_id
    ) d using (user_id)
    left join (
      select user_id, sum(amount) as stake from bets where status = 'PENDING' group by user_id
    ) pending using (user_id)`;
}

function scores({ category, period, startsAt, asOf }: RankingQuery) {
  const during = (column: SQL) => sql`${column} between ${startsAt ?? "-infinity"}::timestamptz and ${asOf}::timestamptz`;
  if (category === "points") return sql`
    select user_id, score, decisions, null::int as wins, null::int as losses
    from (${pointScores(period === "all", period === "all"
      ? sql`b.settled_at is not null` // Match the live wallet in this statement, even on a later page.
      : during(sql`b.settled_at`))}) amounts`;
  if (category === "cheers") return sql`
    select user_id, count(*) as score, null::bigint as decisions, null::int as wins, null::int as losses
    from (
      select user_id from achievement_reaction join members using (user_id) where not golden and ${during(sql`accepted_at`)}
      union all
      select user_id from achievement_reaction join members using (user_id) where golden and ${during(sql`broadcast_at`)}
    ) reactions group by user_id`;
  // The completion primary key is (user_id, achievement_id), fixed on first completion.
  if (category === "achievements") return sql`
    select user_id, count(*) as score, null::bigint as decisions, null::int as wins, null::int as losses
    from achievement_completion join members using (user_id) where ${during(sql`completed_at`)} group by user_id`;

  // The local view interleaves marked preparation rows after the last real
  // decision at edit time, including while the race clock is frozen.
  const local = toolsConfig();
  const order = local ? sql`b.round_number, b.ordinal` : sql`b.settled_at, r.round_number`;
  const decisions = local ? sql`from devtools.decisions b join members using (user_id) where ${during(sql`b.settled_at`)}` : sql`
    from bets b join members using (user_id) join races r on r.id = b.race_id
    where b.status in ('WON','LOST') and r.status <> 'CANCELLED' and r.result_reason is null and ${during(sql`b.settled_at`)}`;
  // 30 decimal places separate distinct ratios even at the integer counter limit.
  if (category === "hitRate") return sql`
    select user_id, wins::numeric(50,30) / (wins + losses) as score, null::bigint as decisions, wins, losses
    from (
      select b.user_id, count(*) filter (where b.status = 'WON') as wins,
        count(*) filter (where b.status = 'LOST') as losses
      ${decisions} group by b.user_id
    ) totals`;

  return sql`
    select user_id, max(run_length) as score, null::bigint as decisions, null::int as wins, null::int as losses
    from (
      select user_id, count(*) filter (where status = 'WON') as run_length
      from (
        select b.user_id, b.status, count(*) filter (where b.status = 'LOST') over (
          partition by b.user_id order by ${order}
        ) as segment
        ${decisions}
      ) runs group by user_id, segment
    ) lengths group by user_id`;
}

type Row = {
  total: number; version: string; mine: boolean | null; visible: boolean; decisions: number | null;
  rank: number | null; position: number | null; score: number | null; wins: number | null; losses: number | null;
  nickname: string | null; avatar: string | null; title: string | null; ownsAvatar: boolean; ownsTitle: boolean;
};

export async function readRankings(db: Database, query: RankingQuery, viewer: Viewer | null): Promise<Rankings | "changed"> {
  const { category, period, page, startsAt, asOf } = query;
  const offset = (page - 1) * rankingPageSize;
  const points = category === "points";
  const consent = period === "all" ? sql`p.holdings_public` : sql`p.betting_profit_public`;
  const visible = points ? sql`coalesce(p.rankings_public and ${consent}, false)` : sql`coalesce(p.rankings_public, true)`;
  const eligible = points ? sql`s.decisions >= ${minimumDecisions} and (${period === "all"} or s.score > 0)`
    : category === "hitRate" ? sql`s.wins + s.losses >= ${minimumDecisions}` : sql`s.score > 0`;
  // Keep the private row outside the window functions. The digest covers every
  // eligible row, including late commits whose event time precedes the cutoff.
  const { rows } = await db.execute<Row>(sql`
    with members as not materialized (select id as user_id, points from "user" where guest_state = 'member'),
    scores as (${scores(query)}),
    ranked as (
      select s.*, rank() over (order by score desc) as place,
        row_number() over (order by score desc, s.user_id collate "C") as pos
      from scores s left join player_profile p using (user_id)
      where ${visible} and ${eligible}
    ), summary as (
      select count(*)::int as total, encode(sha256(convert_to(
        json_build_array(${category}::text, ${period}::text, ${points && period === "all" ? "live" : asOf}::text,
          json_agg(json_build_array(user_id, score, wins, losses) order by pos))::text, 'UTF8'
      )), 'hex') as version from ranked
    ), selected as (
      select user_id, score, wins, losses, decisions, place, pos, false as mine
      from ranked where pos > ${offset} and pos <= ${offset + rankingPageSize}
      union all
      select v.user_id, s.score, s.wins, s.losses, s.decisions, r.place, r.pos, true
      from session v join members using (user_id) left join scores s using (user_id) left join ranked r using (user_id)
      where v.user_id = ${viewer?.user.id ?? null} and v.token = ${viewer?.session.token ?? null}
        and v.expires_at > (statement_timestamp() at time zone 'UTC')
    )
    select summary.*, x.mine, x.place::int as rank, x.pos::int as position, x.score::float8 as score,
      x.wins::int as wins, x.losses::int as losses, x.decisions::float8 as decisions, ${visible} as visible,
      p.nickname, e.avatar, e.title, a.item_id is not null as "ownsAvatar", t.item_id is not null as "ownsTitle"
    from summary left join selected x on true
      left join player_profile p on p.user_id = x.user_id
      left join collection_equipment e on e.user_id = x.user_id
      left join collection_ownership a on a.user_id = x.user_id and a.item_id = e.avatar
      left join collection_ownership t on t.user_id = x.user_id and t.item_id = e.title
    order by x.pos
  `);
  const { version, total } = rows[0];
  if (query.version && query.version !== version) return "changed";
  const result: Rankings = {
    category, period, page, startsAt, asOf, version, total, pageSize: rankingPageSize, items: [], me: null,
  };
  for (const row of rows) {
    if (row.mine === null) continue; // Empty page, summary only.
    const profile = publicProfile({ nickname: isPublicNickname(row.nickname) ? row.nickname : "관객" }, {
      avatar: audienceItemId("avatar", row.avatar, row.ownsAvatar) ?? "default",
      title: audienceItemId("title", row.title, row.ownsTitle),
    });
    const wins = row.wins ?? 0;
    const losses = row.losses ?? 0;
    const record = category === "hitRate" ? { ...profile, wins, losses } : profile;
    const score = category === "hitRate" ? hitRate({ betWins: wins, betLosses: losses }) : row.score;
    if (points && score !== null && !Number.isSafeInteger(score)) throw new Error("Invalid point total");
    const { rank, position } = row;
    if (row.mine) {
      const decisions = row.decisions ?? 0;
      const empty = score === null || (points && period === "all" && decisions === 0);
      result.me = {
        ...record, score, rank, position,
        status: !row.visible ? "private" : empty ? "empty" : rank === null ? "unranked" : "ranked",
        remaining: points ? Math.max(0, minimumDecisions - decisions)
          : category === "hitRate" ? Math.max(0, minimumDecisions - wins - losses) : score ? 0 : 1,
      };
    } else if (rank !== null && score !== null) {
      result.items.push({ ...record, rank, score });
    }
  }
  return result;
}
