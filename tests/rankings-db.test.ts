import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool } from "pg";
import { profileRequest } from "../src/app/api/profile/handler";
import { rankingsRequest } from "../src/app/api/rankings/handler";
import { changeAdminAchievement } from "../src/entities/achievements/admin.server";
import { processPendingAchievements, recordAchievementActivity } from "../src/entities/achievements/store.server";
import { readBets } from "../src/entities/betting/store";
import { createCheerStore } from "../src/features/race-lifecycle/current.server";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { toolsConfig } from "../src/shared/local-dev/database";
import type { RankingCategory, RankingPeriod, Rankings, RankingVisibility } from "../src/shared/rankings";

const url = URL.parse(process.env.RANKINGS_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/rankings_test_[a-f0-9]+$/.test(url.pathname)) {
  throw new Error("RANKINGS_TEST_DATABASE_URL must target an isolated loopback rankings_test_<hex> database.");
}
const oracle = new Pool({ connectionString: url.href, max: 1 });
const app = createDatabaseConnection(url.href);
const origin = "http://localhost:3000";
process.env.BETTER_AUTH_URL = origin;
const month = Date.parse("2026-11-30T15:00:00.000Z");
const week = Date.parse("2026-12-06T15:00:00.000Z");
const now = week + 86400000;
const races = Array.from({ length: 1012 }, () => randomUUID());
const cancelled = randomUUID();
const id = (n: number) => "rk" + String(n).padStart(2, "0");
const accounts = Array.from({ length: 23 }, (_, n) => ({
  user: { id: id(n) }, session: { token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) },
}));
type Login = { user: { id: string }; session: { token: string; expiresAt: Date }; guest?: boolean };

before(async () => {
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000, "PostgreSQL 17 required");
  assert.equal((await oracle.query('select 1 from "user" limit 1')).rowCount, 0, "use a fresh, migrated database");
  for (const { user: { id }, session } of accounts) {
    await oracle.query(`insert into "user"(id,name,email,image,points) values ($1,'private',$2,'private.png',99)`,
      [id, id + "@example.invalid"]);
    await oracle.query("insert into player_profile(user_id,nickname,changed_at) values($1,$2,now())", [id, "관중" + id.slice(2)]);
    await oracle.query(`insert into session(id,user_id,token,expires_at,updated_at)
      values($1,$1,$2,$3::timestamptz at time zone 'UTC',now())`, [id, session.token, session.expiresAt]);
  }
  await oracle.query(`
    insert into collection_equipment(user_id,avatar,title) values('rk01','avatar-cap','title-beast');
    insert into collection_ownership(user_id,item_id) values('rk01','title-beast');
    insert into racers(id,name,normalized_name,status) values ('fixture','fixture','fixture','GENERATING');
  `);
  await oracle.query(`
    insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,attempt,
      attempt_expires_at,published_at,race_starts_at,race_ends_at,replay_url,falls_url,prepared_result,winner_racer_id,finished_at,result_rule,result_reason)
    select race,'FINISHED','STANDARD','{}',1,at_time - interval '60s',at_time,1,
      at_time + interval '4s',at_time,at_time + interval '3s',at_time + interval '5s','/a','/b',
      case when race=$2 then '{"racerIds":["a","b"],"eliminations":[{},{}]}'::jsonb else '{}'::jsonb end,
      case when race<>$2 then 'fixture' end,at_time + interval '5s',
      case when race=$2 then 'VOID_ALL_OUT' else 'RANKED' end,case when race=$2 then 'ALL_OUT' end
    from unnest($1::uuid[]) with ordinality as rounds(race,n)
    cross join lateral (select '2026-11-01'::timestamptz + n * interval '2 minutes' as at_time) times order by n
  `, [races, races[1011]]);
  await oracle.query(`
    insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
    values ($1,'CANCELLED','STANDARD','{}',1,'2026-11-30','2026-11-30 00:01','2026-11-30 00:01:15','PREPARATION_TIMEOUT')
  `, [cancelled]);
  await oracle.query(`
    insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data)
    select id,'fixture',0,'{"name":"fixture"}','{}' from races where id=any($1::uuid[])
  `, [[...races, cancelled]]);
  await seedBets();
  await seedAchievements();
  await seedReactions();
});

after(async () => { await Promise.all([app.close(), oracle.end()]); });

async function request(category: RankingCategory, period: RankingPeriod, viewer: Login | null, previous?: Rankings, at = now) {
  const params = new URLSearchParams({ category, period });
  if (previous) {
    params.set("page", "2");
    params.set("asOf", previous.asOf);
    params.set("version", previous.version);
  }
  const response = await rankingsRequest(new Request(origin + "/api/rankings?" + params), {
    session: async () => viewer, database: () => app.db, now: () => at,
  });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return response;
}

async function board(category: RankingCategory, period: RankingPeriod, viewer: Login | null = null, previous?: Rankings) {
  const response = await request(category, period, viewer, previous);
  assert.equal(response.status, 200);
  return await response.json() as Rankings;
}

async function changed(previous: Rankings) {
  const response = await request(previous.category, previous.period, null, previous);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { code: "RANKINGS_CHANGED" });
}

type Outcome = "WON" | "LOST" | "DRAW" | "REFUNDED" | "PENDING";
async function bets(n: number, outcomes: Outcome[], times: number[] = []) {
  const rows = outcomes.map((status, i) => ({
    race: status === "REFUNDED" ? cancelled : races[i], status,
    payout: { WON: 3, LOST: 0, DRAW: 1, REFUNDED: 1, PENDING: null }[status],
    at: status === "PENDING" ? null : new Date(times[i] ?? week + i).toISOString(),
  }));
  await oracle.query(`
    insert into bets(user_id,race_id,entry_id,amount,status,payout,settled_at)
    select $1,x.race,e.id,1,x.status,x.payout,x.at
    from jsonb_to_recordset($2::jsonb) x(race uuid,status text,payout int,at timestamptz)
    join race_entries e on e.race_id = x.race
  `, [id(n), JSON.stringify(rows)]);
}

async function seedBets() {
  await bets(1, ["WON", ...Array(9).fill("LOST")]);
  await bets(2, [...Array(101).fill("WON"), ...Array(910).fill("LOST")]);
  await bets(3, Array(10).fill("LOST"));
  await bets(4, [...Array(9).fill("WON"), "DRAW", "REFUNDED", "PENDING", "WON"], [...Array(12).fill(week), now + 1]);
  await bets(5, ["WON", "WON", "REFUNDED", "DRAW", "WON", "WON", "LOST", "WON"],
    [week - 2, week - 1, week, week, week, week + 1, week + 1, week + 1]);
  await bets(6, ["WON", "WON", "WON", "WON"], [month - 2, month - 1, month, month + 1]);
  await oracle.query(`update "user" set bet_wins=1, bet_losses=9, max_win_streak=1, current_streak=-9 where id='rk01'`);
  await oracle.query(`update "user" set bet_wins=5, bet_losses=1, max_win_streak=4, current_streak=1 where id='rk05'`);
}

test("승패 수·정확한 승률·기간 경계·통산 최장 연승과 취소를 함께 판정한다", async () => {
  const rate = await board("hitRate", "week", accounts[4]);
  assert.equal(rate.total, 3);
  assert.deepEqual(rate.items.map(r => [r.nickname, r.rank, r.score, r.wins, r.losses]), [
    ["관중01", 1, 0.1, 1, 9], ["관중02", 2, 101 / 1011, 101, 910], ["관중03", 3, 0, 0, 10],
  ]);
  assert.deepEqual(rate.me, { nickname: "관중04", avatar: "default", status: "unranked",
    position: null, rank: null, wins: 9, losses: 0, score: 1, remaining: 1 });
  assert.equal((await board("hitRate", "week", accounts[0])).me?.status, "empty");
  assert.equal((await board("hitRate", "week", accounts[0])).me?.score, null);
  assert.equal((await board("streak", "week", accounts[3])).me?.status, "unranked");
  assert.equal((await board("streak", "week", accounts[5])).me?.score, 2);
  assert.equal((await board("streak", "month", accounts[6])).me?.score, 2);
  assert.equal((await board("streak", "all", accounts[6])).me?.score, 4);
  assert.equal((await board("hitRate", "month", accounts[6])).me?.wins, 2);
  assert.equal((await board("hitRate", "week", accounts[6])).me?.wins, 0);
  const { record } = await readBets(app.db, accounts[5]);
  const lifetime = (await board("hitRate", "all", accounts[5])).me!;
  assert.deepEqual([lifetime.wins, lifetime.losses, lifetime.score], [record.betWins, record.betLosses, record.hitRate]);
  assert.equal((await board("streak", "all", accounts[5])).me?.score, record.maxWinStreak);
});

async function seedAchievements() {
  const { rows: [activity] } = await oracle.query(`
    insert into achievement_activity(user_id,kind,source_id,version,processed_at)
    values('rk01','reaction','fixture',1,now()) returning id
  `);
  for (const [goal, time] of [
    ["old", month - 1], ["monthly", month], ["prior", week - 1], ["weekly", week],
    ["old", week + 1], ["last", now], ["future", now + 1],
  ] as const) {
    await oracle.query(`insert into achievement_completion(user_id,achievement_id,activity_id,version,completed_at)
      values('rk01',$1,$2,1,$3) on conflict do nothing`, [goal, activity.id, new Date(time)]);
  }
}

test("업적은 최초 달성 시각으로 서로 다른 업적만 센다", async () => {
  for (const [period, score] of [["week", 2], ["month", 4], ["all", 5]] as const) {
    const result = await board("achievements", period, accounts[1]);
    assert.deepEqual(result.items, [{ nickname: "관중01", avatar: "avatar-cap", title: "title-beast", rank: 1, score }]);
    assert.equal(result.me?.score, score);
  }
});

async function react(n: number, race: number, kind: "cheer" | "boo" | "golden", time: number, sent?: number) {
  const key = randomUUID();
  const golden = kind === "golden";
  await oracle.query(`
    insert into achievement_reaction(user_id,request_id,race_id,racer_id,kind,golden,phrase,viewing_ms,accepted_at,broadcast_at)
    values ($1,$2,$3,'fixture',$4,$5,$6,0,$7,$8)
  `, [id(n), key, races[race], golden ? "cheer" : kind, golden, golden ? "WIN" : null,
    new Date(time), sent === undefined ? null : new Date(sent)]);
  return key;
}

async function seedReactions() {
  await react(1, 0, "cheer", week);
  await react(1, 1, "boo", week + 1);
  await react(1, 2, "golden", week - 1, week);
  await react(1, 3, "golden", now - 1, now);
  await react(1, 4, "golden", week + 1); // No evidence.
  await react(1, 5, "golden", week + 1, now + 1);
  await react(1, 6, "boo", week - 1);
  await react(1, 7, "cheer", month - 1);
  await react(1, 8, "golden", month - 1, month);
  for (let n = 2; n <= 22; n++) {
    const count = n === 2 ? 4 : n === 3 ? 3 : n <= 19 ? 2 : 1;
    for (let j = 0; j < count; j++) await react(n, j, "cheer", week + j * 3000);
  }
}

test("20위 동점과 지연 송출 반영 전후 페이지 합집합·화면 밖 내 순위가 일치한다", async () => {
  const late = await react(22, 9, "golden", week + 5000);
  const first = await board("cheers", "week", accounts[22]);
  const second = await board("cheers", "week", accounts[22], first);
  const names = Array.from({ length: 22 }, (_, i) => "관중" + id(i + 1).slice(2));
  assert.equal(first.total, 22);
  assert.equal(first.items.length, 20);
  assert.deepEqual(first.items.slice(0, 3).map(r => [r.rank, r.score]), [[1, 4], [1, 4], [3, 3]]);
  assert.deepEqual(first.items.concat(second.items).map(r => r.nickname), names);
  assert.deepEqual(first.items.concat(second.items).slice(19).map(r => r.rank), [20, 20, 20]);
  assert.deepEqual(first.me, { ...second.items[1], status: "ranked", remaining: 0, position: 22 });
  assert.deepEqual(first.me, second.me);
  assert.equal((await board("cheers", "month", accounts[1])).me?.score, 6);
  assert.equal((await board("cheers", "all", accounts[1])).me?.score, 7);

  const record = createCheerStore(() => oracle).recordBroadcast!;
  await record(id(21), late, new Date(week));
  assert.equal((await board("cheers", "week", null, first)).version, first.version);
  await record(id(22), late, new Date(week + 6000));
  await record(id(22), late, new Date(now + 1));
  await changed(first);
  const updated = await board("cheers", "week", accounts[22]);
  const next = await board("cheers", "week", null, updated);
  assert.equal(updated.total, 22);
  assert.equal(updated.me?.rank, 4);
  assert.equal(updated.me?.position, 20);
  assert.deepEqual(updated.items.concat(next.items).map(r => r.nickname), [...names.slice(0, 19), "관중22", "관중20", "관중21"]);
});

async function profile(viewer: Login, change?: { scope: string } & RankingVisibility) {
  const headers = new Headers({ "content-type": "application/json", origin });
  const { scope, ...body } = change ?? {};
  if (scope) headers.set("x-wallet-scope", scope);
  const response = await profileRequest(new Request(origin + "/api/profile", {
    method: change ? "POST" : "GET", headers,
    body: change && JSON.stringify(body),
  }), { session: async () => viewer, database: () => app.db });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return response;
}

test("저장 실패·응답 유실·재시도와 공개 해제 및 복구는 닉네임과 원본 기록을 보존한다", async () => {
  const viewer = accounts[1];
  const initialResponse = await profile(viewer);
  assert.equal(initialResponse.status, 200);
  const initial = await initialResponse.json();
  assert.equal(initial.rankingsPublic, true);
  const off = { scope: initial.scope, rankingsPublic: false };
  const before = await board("cheers", "week");
  const oldBoards = await Promise.all((["hitRate", "streak", "achievements", "cheers"] as const)
    .map(category => board(category, "week", viewer)));
  const original = await readBets(app.db, viewer);
  const unchanged = async () => (await oracle.query(`
    select nickname,changed_at,avatar,title from player_profile join collection_equipment using(user_id)
    where user_id='rk01'`)).rows;
  const appearance = await unchanged();
  assert.equal((await profile(accounts[2], off)).status, 409);
  await oracle.query("alter table player_profile add constraint fixture_reject check (rankings_public)");
  try {
    assert.equal((await profile(viewer, off)).status, 503);
    assert.deepEqual(await (await profile(viewer)).json(), initial);
  } finally {
    await oracle.query("alter table player_profile drop constraint fixture_reject");
  }
  // Discard the committed response. Resolve its outcome with an independent GET.
  await profile(viewer, off);
  assert.deepEqual(await (await profile(viewer)).json(), { ...initial, rankingsPublic: false });
  assert.equal((await profile(viewer, off)).status, 200);
  for (const old of oldBoards) {
    await changed(old);
    const { category } = old;
    const guest = await board(category, "week");
    const own = await board(category, "week", viewer);
    const other = await board(category, "week", accounts[2]);
    assert.equal(guest.me, null);
    assert.equal(own.me?.status, "private");
    assert.equal(own.me?.rank, null);
    assert.equal(own.me?.position, null);
    assert.equal(own.me?.score, old.me?.score);
    assert.equal(guest.total, old.total - 1);
    assert.equal(other.me?.nickname, "관중02");
    assert.deepEqual(guest.items, own.items);
    assert.deepEqual(guest.items, other.items);
    assert.doesNotMatch(JSON.stringify(guest), /관중01|rk01|private|example.invalid|points|userId|requestId|token/);
  }
  const hidden = await board("cheers", "week");
  assert.equal(hidden.total, before.total - 1);
  assert.deepEqual(hidden.items.slice(0, 2).map(r => r.rank), [1, 2]);
  assert.equal((await profile(viewer, { ...off, rankingsPublic: true })).status, 200);
  assert.deepEqual(await board("cheers", "week"), before);
  assert.deepEqual(await readBets(app.db, viewer), original);
  assert.deepEqual(await unchanged(), appearance);
  assert.deepEqual(await (await profile(viewer)).json(), initial);
});

test("해제한 누적 업적은 다음 관련 활동에만 최초 기간으로 1건 돌아온다", async t => {
  const operator = accounts[0], owner = accounts[22], targetId = owner.user.id;
  const prior = process.env.ADMIN_EMAILS;
  t.after(() => {
    if (prior === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prior;
  });
  process.env.ADMIN_EMAILS = operator.user.id + "@example.invalid";
  await oracle.query(`update "user" set role='admin',email_verified=true where id=$1`, [operator.user.id]);
  const login = { user: operator.user, session: { ...operator.session, id: operator.user.id } };
  const toggle = (enabled: boolean) => changeAdminAchievement(app.db, login, {
    targetId, requestId: randomUUID(), reason: "기간 확인", achievementId: "view-rookie", enabled, expectedEnabled: !enabled,
  });
  const score = async (period: RankingPeriod, time: number) => {
    const response = await rankingsRequest(new Request(origin + "/api/rankings?category=achievements&period=" + period), {
      session: async () => owner, database: () => app.db, now: () => time,
    });
    assert.equal(response.status, 200);
    const result: Rankings = await response.json();
    assert.equal(result.items.filter(item => item.nickname === "관중22").length, result.me?.score ? 1 : 0);
    return result.me?.score;
  };
  const first = month - 1;
  const view = (key: number, time: number) => app.db.transaction(tx =>
    recordAchievementActivity(tx, targetId, String(key), { type: "view" }, new Date(time)));
  for (let n = 1; n <= 10; n++) await view(n, first - 10 + n);
  assert.equal((await processPendingAchievements(app.db)).processed, 8);
  assert.equal((await processPendingAchievements(app.db)).processed, 2);
  assert.equal(await score("month", first), 1);
  const off = await toggle(false);
  const next = Math.max(Date.parse(off.occurredAt) + 1000, now);
  assert.equal(await score("all", next), null);
  assert.equal(await view(10, next), false);
  await app.db.transaction(tx => recordAchievementActivity(tx, targetId, "other", { type: "marquee" }, new Date(next)));
  assert.equal((await processPendingAchievements(app.db)).processed, 1);
  assert.equal(await score("month", first), null);
  assert.equal(await score("all", next), null);
  assert.equal(await view(11, next), true);
  assert.equal(await view(11, next), false);
  assert.equal((await processPendingAchievements(app.db)).processed, 1);
  const restored = async () => {
    assert.equal(await score("month", first), 1);
    assert.equal(await score("week", first), 1);
    assert.equal(await score("all", next), 1);
    assert.equal(await score("month", next), null);
    assert.equal(await score("week", next), null);
    const rows = await oracle.query(`select c.completed_at,f.completed_at as original,o.acquired_at
      from achievement_completion c join achievement_first_completion f using(user_id,achievement_id)
      join collection_ownership o using(user_id) where c.user_id=$1`, [targetId]);
    assert.deepEqual(rows.rows, [{ completed_at: new Date(first), original: new Date(first), acquired_at: new Date(first) }]);
  };
  await restored();
  await toggle(false);
  await toggle(true);
  await restored();
});

test("다섯 부문 세 기간에서 페이지 밖 회원과 상위 게스트의 원래 시각·자격을 구분한다", async () => {
  // All-time holdings also include settlements after the cutoff.
  await oracle.query("update player_profile set rankings_public=false");
  const m = Date.parse("2026-09-30T15:00:00Z");
  const w = Date.parse("2026-10-04T15:00:00Z");
  const cutoff = w + 1000;
  const leaders = [m - 1, m, w - 1, ...Array.from({ length: 9 }, (_, i) => w + i)];
  const peers = Array.from({ length: 21 }, (_, i) => "관중" + (30 + i));
  const login = (n: number) => ({ user: { id: id(n) }, session: { token: id(n), expiresAt: new Date(Date.now() + 60000) } });
  for (let n = 30; n <= 54; n++) {
    const state = n === 51 ? "active" : n === 52 ? "held" : n === 53 ? "expired" : "member";
    const times = n < 51 ? [w] : leaders;
    await oracle.query(`insert into "user"(id,name,email,guest_state,guest_last_active_at,guest_return_hash)
      values($1,'private',$2,$3,case when $3 in ('active','held') then now() end,case when $3='held' then 'held' end)`,
    [id(n), id(n) + "@example.invalid", state]);
    await oracle.query("insert into player_profile(user_id,nickname,changed_at) values($1,$2,now())", [id(n), "관중" + n]);
    await oracle.query("insert into session(id,user_id,token,updated_at,expires_at) values($1,$1,$1,now(),now()+interval '1 day')", [id(n)]);
    await bets(n, n < 51 ? ["WON", ...Array(9).fill("LOST")] : Array(12).fill("WON"),
      n < 51 ? Array(10).fill(w) : times);
    const { rows: [activity] } = await oracle.query(`insert into achievement_activity(user_id,kind,source_id,version,processed_at)
      values($1,'reaction','fixture',1,now()) returning id`, [id(n)]);
    for (const [i, at] of times.entries()) {
      await react(n, i, "cheer", at);
      await oracle.query(`insert into achievement_completion(user_id,achievement_id,activity_id,version,completed_at)
        values($1,$2,$3,1,$4)`, [id(n), "test-" + i, activity.id, new Date(at)]);
    }
  }
  const original = async () => (await oracle.query(`select
    (select array_agg(settled_at order by settled_at) from bets where user_id='rk51') as bets,
    (select array_agg(completed_at order by completed_at) from achievement_completion where user_id='rk51') as goals,
    (select array_agg(accepted_at order by accepted_at) from achievement_reaction where user_id='rk51') as cheers`)).rows[0];
  await oracle.query("update player_profile set rankings_public=false where user_id='rk54'");
  // Even an inconsistent stored choice cannot expose held or expired guests.
  await oracle.query("update player_profile set betting_profit_public=true,holdings_public=true where user_id in ('rk52','rk53')");
  const dates = leaders.map(n => new Date(n));
  const points = async (viewer: number, period: RankingPeriod): Promise<Rankings> => {
    const response = await rankingsRequest(new Request(origin + "/api/rankings?category=points&period=" + period), {
      session: async () => login(viewer), database: () => app.db, now: () => cutoff,
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const guest = { ...login(51), guest: true };
  const guestProfile = await (await profile(guest)).json();
  assert.equal(guestProfile.rankingsPublic, false);
  assert.equal((await profile(guest, { scope: guestProfile.scope, rankingsPublic: true })).status, 403);
  for (const stage of ["guest", "member", "hidden"] as const) {
    if (stage === "member") await oracle.query(`update "user" set guest_state='member',guest_last_active_at=null where id='rk51'`);
    if (stage === "hidden") {
      const { scope, rankingsPublic } = await (await profile(login(51))).json();
      assert.equal(rankingsPublic, true);
      assert.equal((await profile(login(51), { scope, rankingsPublic: false })).status, 200);
    }
    const promoted = stage === "member";
    assert.deepEqual(await original(), { bets: dates, goals: dates, cheers: dates });
    const weekly = await points(51, "week"), monthly = await points(51, "month"), lifetime = await points(51, "all");
    assert.deepEqual([weekly.total, monthly.total, lifetime.total], [0, promoted ? 1 : 0, promoted ? 22 : 21]);
    assert.equal((await points(50, "month")).me?.score, -7);
    if (promoted) {
      assert.deepEqual([weekly.me?.score, weekly.me?.remaining, weekly.me?.rank], [18, 1, null]);
      assert.deepEqual([monthly.me?.rank, monthly.me?.score], [1, 22]);
      assert.deepEqual([lifetime.me?.rank, lifetime.me?.position, lifetime.me?.score], [1, 22, 0]);
    } else {
      for (const result of [weekly, monthly, lifetime]) {
        if (stage === "guest") assert.equal(result.me, null);
        else assert.equal(result.me?.status, "private");
      }
    }
    for (const category of ["hitRate", "streak", "achievements", "cheers"] as const) {
      for (const [period, count] of [["week", 9], ["month", 11], ["all", 12]] as const) {
        async function read(viewer: number, first?: Rankings): Promise<Rankings> {
          const params = new URLSearchParams({ category, period });
          if (first) {
            params.set("page", "2");
            params.set("asOf", first.asOf);
            params.set("version", first.version);
          }
          const response = await rankingsRequest(new Request(origin + "/api/rankings?" + params), {
            session: async () => login(viewer), database: () => app.db, now: () => cutoff,
          });
          assert.equal(response.status, 200);
          return response.json();
        }
        const top = promoted && (category !== "hitRate" || count >= 10);
        const first = await read(51);
        const last = await read(50, first);
        const rows = [...first.items, ...last.items];
        const names = top ? ["관중51", ...peers] : peers;
        assert.equal(first.total, names.length);
        assert.equal(last.total, names.length);
        assert.deepEqual(rows.map(r => r.nickname), names);
        assert.deepEqual(rows.map(r => r.rank), names.map((_, i) => top && i ? 2 : 1));
        assert.equal(last.me?.position, names.length);
        assert.equal(last.me?.rank, top ? 2 : 1);
        assert.equal((await read(54)).me?.status, "private");
        if (stage === "guest") assert.equal(first.me, null);
        else if (stage === "hidden") assert.equal(first.me?.status, "private");
        else {
          assert.equal(first.me?.rank, top ? 1 : null);
          assert.equal(first.me?.score, category === "hitRate" ? 1 : count);
          if (category === "hitRate") {
            assert.equal(first.me?.wins, count);
            assert.equal(first.me?.remaining, count === 9 ? 1 : 0);
          }
        }
      }
    }
  }
});

test("기간 수익은 접수·영수증 개수와 관계없이 유효 정산만 합산하며 미달·손실은 본인만 본다", async () => {
  await oracle.query("update player_profile set rankings_public=user_id < 'rk30'");
  const owner = accounts[7];
  // 10→30, 5→0, four offsetting pairs (+1, -1), draw 3→3. The
  // first win was accepted before this month, the last loss settles at asOf.
  await bets(7, ["WON", "LOST", "WON", "LOST", "WON", "LOST", "WON", "LOST", "WON", "LOST",
    "DRAW", "REFUNDED", "PENDING", "WON", "WON", "WON", "WON"],
    [week, week, week, week, week, week, week, week, week, now, week, week, week, week - 1, month, month - 1, now + 1]);
  await oracle.query(`update bets set amount=10,payout=30 where user_id='rk07' and race_id=$1`, [races[0]]);
  await oracle.query(`update bets set amount=5 where user_id='rk07' and race_id=$1`, [races[1]]);
  await oracle.query(`update bets set payout=2 where user_id='rk07' and race_id=any($1::uuid[])`,
    [[2, 4, 6, 8].map(i => races[i])]);
  await oracle.query("update bets set payout=3,amount=3 where user_id='rk07' and status='DRAW'");
  await oracle.query(`insert into bet_receipts(user_id,request_id,race_id,racer_id,all_in,amount,accepted_at)
    select 'rk07',gen_random_uuid(),$1,'fixture',false,5,$2 from generate_series(1,2)`, [races[0], new Date(month - 1)]);
  await bets(8, [...Array(5).fill("WON"), ...Array(5).fill("LOST")]);
  await oracle.query("update bets set payout=2 where user_id='rk08' and status='WON'");
  // Corrupt outcome fixtures on a cancelled and an all-out race must not
  // promote a nine-decision player, even if their bets say WON.
  await oracle.query(`insert into bets(user_id,race_id,entry_id,amount,status,payout,settled_at)
    select 'rk04',race_id,id,10,'WON',30,$1 from race_entries where race_id=$2`, [new Date(week), races[1011]]);
  await oracle.query("update bets set payout=3,status='WON' where user_id='rk04' and race_id=$1", [cancelled]);

  const oldBoards = await Promise.all((["hitRate", "streak", "achievements", "cheers"] as const)
    .map(category => board(category, "week", owner)));
  const { scope } = await (await profile(owner)).json();
  const first = await board("points", "week", owner);
  assert.equal(first.startsAt, new Date(week).toISOString());
  assert.deepEqual(first.items, [{ nickname: "관중07", avatar: "default", score: 15, rank: 1 }]);
  assert.deepEqual(first.me, { ...first.items[0], status: "ranked", position: 1, remaining: 0 });
  const monthly = await board("points", "month", owner);
  assert.equal(monthly.startsAt, new Date(month).toISOString());
  assert.equal(monthly.me?.score, 19);
  const lifetime = await board("points", "all", owner);
  assert.deepEqual([lifetime.total, lifetime.me?.rank, lifetime.me?.score], [6, 1, 100]);
  for (const [n, score, remaining, status] of [[0, null, 10, "empty"], [3, -10, 0, "unranked"],
    [4, 18, 1, "unranked"], [8, 0, 0, "unranked"]] as const) {
    const { me, ...visible } = await board("points", "week", accounts[n]);
    assert.deepEqual({ ...visible, me: null }, { ...first, me: null });
    assert.deepEqual(me, { nickname: "관중0" + n, avatar: "default", status, score, remaining, rank: null, position: null });
  }
  assert.equal((await board("points", "week", { ...owner, session: accounts[6].session })).me, null);
  assert.equal((await board("points", "week", { ...owner, guest: true })).me, null);
  assert.equal((await profile(owner, { scope, rankingsPublic: false })).status, 200);
  for (const previous of [first, monthly, lifetime]) {
    await changed(previous);
    const hidden = await board("points", previous.period, owner);
    assert.deepEqual([hidden.total, hidden.me?.status, hidden.me?.score, hidden.me?.rank, hidden.me?.position],
      [previous.total - 1, "private", previous.me?.score, null, null]);
    assert.ok(!hidden.items.some(item => item.nickname === "관중07"));
  }
  await profile(owner, { scope, rankingsPublic: true });
  for (const previous of [first, monthly, lifetime]) assert.deepEqual(await board("points", previous.period, owner), previous);
  for (const old of oldBoards) assert.deepEqual(await board(old.category, "week", owner), old);
});

test("로컬 합성 승패를 적중률에 반영해도 포인트 수익과 참여 횟수에서 제외한다", async () => {
  await oracle.query(`create schema devtools;
    create view devtools.decisions as
    select 'rk04'::text as user_id,'WON'::text as status,'2026-12-07 00:00+09'::timestamptz as settled_at
    from generate_series(1,12)`);
  const env = process.env;
  assert.ok(url);
  try {
    process.env = {
      ...env, NODE_ENV: "development", DATABASE_URL: url.href, POSTGRES_DB: url.pathname.slice(1),
      POSTGRES_USER: url.username, POSTGRES_PORT: url.port, PORT: "3000", ARENA_LOCAL_TOOLS: "1",
      ARENA_LOCAL_TOOLS_KEY: "a".repeat(64), ARENA_LOCAL_DB_ID: "1:2:3", BETTER_AUTH_URL: "http://127.0.0.1:3000",
      RACE_INTERNAL_ORIGIN: "http://127.0.0.1:3000", RACE_STORAGE_MODE: "volume",
    };
    assert.ok(!!toolsConfig());
    assert.equal((await board("hitRate", "week", accounts[4])).me?.wins, 12);
    const { me } = await board("points", "week", accounts[4]);
    assert.deepEqual([me?.score, me?.remaining, me?.rank], [18, 1, null]);
  } finally {
    process.env = env;
    await oracle.query("drop view devtools.decisions; drop schema devtools");
  }
});

test("보유액은 미정산 원금만 더하고 환불과 지급이 커밋된 시점에 맞춰 읽는다", async () => {
  await oracle.query("update player_profile set rankings_public=false where user_id <> 'rk09'");
  const owner = accounts[9];
  await bets(9, Array(10).fill("LOST"));
  await oracle.query(`update "user" set points=100 where id='rk09'`);
  const { scope } = await (await profile(owner)).json();
  const holdings = async (score: number) => {
    const data = await board("points", "all", owner);
    assert.deepEqual(data.items, [{ nickname: "관중09", avatar: "default", score, rank: 1 }]);
    assert.deepEqual(data.me, { ...data.items[0], position: 1, status: "ranked", remaining: 0 });
    assert.equal(data.total, 1);
    return data;
  };
  const initial = await holdings(100);
  for (const [race, status, payout] of [[cancelled, "REFUNDED", 30], [races[10], "WON", 90]] as const) {
    await oracle.query(`update "user" set points=70,reserved_payout=90 where id='rk09'`);
    await oracle.query(`insert into bets(user_id,race_id,entry_id,amount)
      select 'rk09',race_id,id,30 from race_entries where race_id=$1`, [race]);
    await oracle.query(`insert into bet_receipts(user_id,request_id,race_id,racer_id,all_in,amount,accepted_at)
      select 'rk09',gen_random_uuid(),$1,'fixture',false,10,$2 from generate_series(1,3)`, [race, new Date(week)]);
    assert.deepEqual(await holdings(100), initial);
    const writer = await oracle.connect();
    try {
      await writer.query("begin");
      await writer.query(`update "user" set points=points+$1,reserved_payout=0 where id='rk09'`, [payout]);
      await writer.query(`update bets set status=$1,payout=$2,settled_at=$3 where user_id='rk09' and race_id=$4`,
        [status, payout, new Date(now), race]);
      assert.deepEqual(await holdings(100), initial);
      await writer.query("commit");
    } finally {
      writer.release(true);
    }
    await holdings(status === "REFUNDED" ? 100 : 160);
  }
  const profit = await board("points", "week", owner);
  assert.deepEqual([profit.me?.status, profit.me?.score, profit.me?.rank], ["ranked", 50, 1]);
  await oracle.query(`update "user" set points=170 where id='rk09'`);
  await holdings(170);
  assert.deepEqual(await board("points", "week", owner), profit);
  await profile(owner, { scope, rankingsPublic: false });
});

test("비공개·9경기는 제외하고 프로필 누락 회원과 동점·페이지 경계를 같은 스냅샷으로 조회한다", async () => {
  const viewer = (n: number) => ({ user: { id: id(n) }, session: { token: id(n), expiresAt: new Date(Date.now() + 60000) } });
  await oracle.query(`
    insert into "user"(id,name,email,points)
      select 'rk'||n,'private','rk'||n||'@example.invalid',
        case when n>80 then 2147483647 when n=80 then 0 when n<=61 then 200 else 100 end
      from generate_series(60,83) n;
    insert into player_profile(user_id,nickname,changed_at,rankings_public)
      select 'rk'||n,'관중'||n,now(),n<>81 from generate_series(60,82) n;
    insert into session(id,user_id,token,updated_at,expires_at)
      select id,id,id,now(),now()+interval '1 day' from "user" where id between 'rk60' and 'rk83'`);
  for (let n = 60; n <= 83; n++) await bets(n, Array(n === 82 ? 9 : 10).fill("WON"));
  const read = (n: number, first?: Rankings) => board("points", "all", viewer(n), first);
  const first = await read(80);
  const next = await read(80, first);
  assert.deepEqual([first.total, first.items.length, next.total, next.items.length], [22, 20, 22, 2]);
  const names = ["관객", ...Array.from({ length: 21 }, (_, i) => "관중" + (60 + i))];
  assert.deepEqual([...first.items, ...next.items].map(r => r.nickname), names);
  assert.deepEqual(first.items.slice(0, 4).map(r => [r.rank, r.score]), [[1, 2147483647], [2, 200], [2, 200], [4, 100]]);
  assert.deepEqual(first.me, { nickname: "관중80", avatar: "default", score: 0,
    status: "ranked", rank: 22, position: 22, remaining: 0 });
  assert.deepEqual(next.me, first.me);
  assert.equal((await read(81)).me?.status, "private");
  assert.equal((await read(83)).me?.rank, 1);
  assert.equal((await read(82)).me?.remaining, 1);
  assert.equal((await board("points", "week", viewer(60))).me?.status, "ranked");
  await oracle.query(`update "user" set points=999999 where id='rk81'`);
  assert.deepEqual(await read(80), first);
  const writer = await oracle.connect();
  try {
    await writer.query("begin");
    await writer.query("update player_profile set rankings_public=false where user_id='rk60'");
    assert.deepEqual(await read(80), first);
    assert.deepEqual(await read(80, first), next);
    await writer.query("commit");
  } finally {
    writer.release(true);
  }
  await changed(first);
  const updated = await read(80);
  assert.deepEqual([updated.total, updated.items.length, updated.me?.score, updated.me?.rank, updated.me?.position],
    [21, 20, 0, 21, 21]);
  assert.deepEqual(updated.items.map(r => r.nickname), names.filter(name => name !== "관중60").slice(0, 20));
  assert.equal((await read(60)).me?.status, "private");

  // The tenth settlement changes eligibility after the first-page cutoff.
  const nine = await read(82);
  assert.equal(nine.me?.remaining, 1);
  assert.equal((await request("points", "all", viewer(82), nine, now + 1)).status, 200);
  await oracle.query(`insert into bets(user_id,race_id,entry_id,amount,status,payout,settled_at)
    select 'rk82',race_id,id,1,'LOST',0,$2 from race_entries where race_id=$1`, [races[9], new Date(now + 2)]);
  await oracle.query(`update "user" set points=points-1 where id='rk82'`);
  assert.equal((await request("points", "all", viewer(82), nine, now + 3)).status, 409);
  const fresh = await (await request("points", "all", viewer(82), undefined, now + 3)).json();
  assert.deepEqual([fresh.total, fresh.me.score, fresh.me.rank, fresh.me.remaining], [22, 2147483646, 2, 0]);
  const missing = await (await profile(viewer(83))).json();
  assert.equal(missing.rankingsPublic, true);
  assert.equal((await read(83)).me?.rank, 1);
});

test("8가지 기존 설정에서 세 기간의 금액 순위와 9·10경기 경계는 랭킹 공개만 따른다", async () => {
  await oracle.query("update player_profile set rankings_public=false");
  for (let mask = 0; mask < 9; mask++) {
    const n = 10 + mask;
    await oracle.query(`update player_profile set rankings_public=$2,betting_profit_public=$3,holdings_public=$4
      where user_id=$1`, [id(n), mask >= 4, Boolean(mask & 2), Boolean(mask & 1)]);
    await oracle.query('update "user" set points=$2 where id=$1', [id(n), 200 - mask]);
    await bets(n, Array(mask === 8 ? 9 : 10).fill("WON"));
  }
  for (const period of ["week", "month", "all"] as const) {
    const rows = [14, 15, 16, 17].map((n, i) => ({
      nickname: "관중" + n, avatar: "default", rank: period === "all" ? i + 1 : 1, score: period === "all" ? 196 - i : 20,
    }));
    for (let n = 10; n <= 18; n++) {
      const { total, items, me } = await board("points", period, accounts[n]);
      assert.equal(total, 4);
      assert.deepEqual(items, rows);
      assert.deepEqual([me?.status, me?.rank, me?.position, me?.remaining], [
        n < 14 ? "private" : n === 18 ? "unranked" : "ranked",
        rows[n - 14]?.rank ?? null, n >= 14 && n < 18 ? n - 13 : null, n === 18 ? 1 : 0,
      ]);
    }
  }
});
