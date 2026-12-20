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

function scores({ category, startsAt, asOf }: RankingQuery) {
  const during = (column: SQL) => sql`${column} between ${startsAt ?? "-infinity"}::timestamptz and ${asOf}::timestamptz`;
  if (category === "cheers") return sql`
    select user_id, count(*) as score, null::int as wins, null::int as losses
    from (
      select user_id from achievement_reaction join members using (user_id) where not golden and ${during(sql`accepted_at`)}
      union all
      select user_id from achievement_reaction join members using (user_id) where golden and ${during(sql`broadcast_at`)}
    ) reactions group by user_id`;
  // The completion primary key is (user_id, achievement_id), fixed on first completion.
  if (category === "achievements") return sql`
    select user_id, count(*) as score, null::int as wins, null::int as losses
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
    select user_id, wins::numeric(50,30) / (wins + losses) as score, wins, losses
    from (
      select b.user_id, count(*) filter (where b.status = 'WON') as wins,
        count(*) filter (where b.status = 'LOST') as losses
      ${decisions} group by b.user_id
    ) totals`;

  return sql`
    select user_id, max(run_length) as score, null::int as wins, null::int as losses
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
  total: number; version: string; mine: boolean | null; visible: boolean;
  rank: number | null; position: number | null; score: number | null; wins: number | null; losses: number | null;
  nickname: string | null; avatar: string | null; title: string | null; ownsAvatar: boolean; ownsTitle: boolean;
};

export async function readRankings(db: Database, query: RankingQuery, viewer: Viewer | null): Promise<Rankings | "changed"> {
  const { category, period, page, startsAt, asOf } = query;
  const offset = (page - 1) * rankingPageSize;
  const eligible = category === "hitRate" ? sql`s.wins + s.losses >= ${minimumDecisions}` : sql`s.score > 0`;
  // Keep the private row outside the window functions. The digest covers every
  // eligible row, including late commits whose event time precedes the cutoff.
  const { rows } = await db.execute<Row>(sql`
    with members as not materialized (select id as user_id from "user" where guest_state = 'member'),
    scores as (${scores(query)}),
    ranked as (
      select s.*, rank() over (order by score desc) as place,
        row_number() over (order by score desc, s.user_id collate "C") as pos
      from scores s left join player_profile p using (user_id)
      where coalesce(p.rankings_public, true) and ${eligible}
    ), summary as (
      select count(*)::int as total, encode(sha256(convert_to(
        json_build_array(${category}::text, ${period}::text, ${asOf}::text,
          json_agg(json_build_array(user_id, score, wins, losses) order by pos))::text, 'UTF8'
      )), 'hex') as version from ranked
    ), selected as (
      select user_id, score, wins, losses, place, pos, false as mine
      from ranked where pos > ${offset} and pos <= ${offset + rankingPageSize}
      union all
      select v.user_id, s.score, s.wins, s.losses, r.place, r.pos, true
      from session v join members using (user_id) left join scores s using (user_id) left join ranked r using (user_id)
      where v.user_id = ${viewer?.user.id ?? null} and v.token = ${viewer?.session.token ?? null}
        and v.expires_at > (statement_timestamp() at time zone 'UTC')
    )
    select summary.*, x.mine, x.place::int as rank, x.pos::int as position, x.score::float8 as score,
      x.wins::int as wins, x.losses::int as losses, coalesce(p.rankings_public, true) as visible,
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
    const { rank, position } = row;
    if (row.mine) {
      result.me = {
        ...record, score, rank, position,
        status: !row.visible ? "private" : score === null ? "empty" : rank === null ? "unranked" : "ranked",
        remaining: category === "hitRate" ? Math.max(0, minimumDecisions - wins - losses) : score ? 0 : 1,
      };
    } else if (rank !== null && score !== null) {
      result.items.push({ ...record, rank, score });
    }
  }
  return result;
}
