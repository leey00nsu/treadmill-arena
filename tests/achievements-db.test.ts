import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { Client, Pool } from "pg";
import { profileRequest } from "../src/app/api/profile/handler";
import { changeAdminAchievement } from "../src/entities/achievements/admin.server";
import { achievementsRequest } from "../src/app/api/achievements/handler";
import { cheerStatusRequest, cheersRequest } from "../src/app/api/races/cheers/handler";
import { createAudience } from "../src/features/race-lifecycle/audience";
import { createRaceFeed } from "../src/features/race-lifecycle/stream";
import { collectionRequest } from "../src/app/api/collection/handler";
import type { AchievementList } from "../src/entities/achievements/types";
import type { SettledPrediction } from "../src/entities/achievements/rules.server";
import { processPendingAchievements, recordAchievementActivity } from "../src/entities/achievements/store.server";
import { settlePending } from "../src/entities/betting/settlement";
import { placeBet, readBets } from "../src/entities/betting/store";
import { updateCollection } from "../src/entities/collection/store";
import { claimDaily, grantRelief } from "../src/entities/wallet/rewards";
import type { CheerEvent } from "../src/shared/cheers";
import { createCheerReceiver } from "../src/features/race-lifecycle/cheers";
import { processSpectatorActivity, recordViewReport } from "../src/features/race-lifecycle/spectator-activity";
import { createCheerStore, readCurrentRace } from "../src/features/race-lifecycle/current.server";
import { raceSnapshot } from "../src/features/race-lifecycle/snapshot";
import { createRaceStore } from "../src/features/race-lifecycle/store";
import { createDatabaseConnection } from "../src/shared/db/connection";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";
import { seedLegacyReceipt } from "./legacy-bet-fixture";

const url = URL.parse(process.env.ACHIEVEMENTS_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/achievements_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback achievements_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const first = createDatabaseConnection(url.href);
const second = createDatabaseConnection(url.href);

before(async () => {
  await oracle.connect();
  await oracle.query("set lock_timeout = '5s'");
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000, "PostgreSQL 17 required");
});

after(async () => {
  await Promise.all([first.close(), second.close(), oracle.end()]);
});

async function account() {
  const id = randomUUID();
  await oracle.query(`
    insert into "user"(id,name,email,points,reserved_payout,bet_wins,bet_losses,current_streak,max_win_streak,last_daily_claim_at)
    values ($1,'Fixture',$2,50,30,70,20,9,18,now())`, [id, id + "@example.invalid"]);
  await oracle.query(`insert into point_ledger(user_id,type,amount,balance_after,reference_id,description)
    values($1,'DAILY',10,50,'2026-01-01','old')`, [id]);
  await oracle.query("insert into collection_equipment(user_id,avatar) values($1,'avatar-cap')", [id]);
  return id;
}

async function walletAndEquipment(id: string) {
  const { rows } = await oracle.query(`
    select u.*,e.avatar,e.title,(select json_agg(l order by l.id) from point_ledger l where l.user_id=u.id) as ledger
    from "user" u join collection_equipment e on e.user_id=u.id where u.id=$1`, [id]);
  return rows;
}

async function snapshot(id: string) {
  const { rows: [row] } = await oracle.query(`
    select (select state from achievement_progress where user_id=$1) as state,
      array(select achievement_id from achievement_completion where user_id=$1 order by 1) as completed,
      array(select item_id from collection_ownership where user_id=$1 order by 1) as owned,
      array(select achievement_id from achievement_notification where user_id=$1 order by 1) as alerts,
      array(select source_id from achievement_activity where user_id=$1 and processed_at is null order by id) as pending`,
  [id]);
  return row;
}

function prediction(rank: 3 | 5): SettledPrediction {
  return {
    type: "settlement", entryId: "pick", entries: [
      { id: "pick", racerId: "egg", finalRank: rank, userBetPool: 10, eliminatedAtTick: 300, strongCollisions: 0 },
      { id: "winner", racerId: "brick", finalRank: 1, userBetPool: 0, eliminatedAtTick: null, strongCollisions: 0 },
    ],
    track: "STANDARD", endTick: 600, overtimePlaybackRate: 3, amount: 10, receipts: [{ allIn: false, amount: 10 }],
    firstEquipment: null, balanceAfter: 50, hasPendingBet: false,
  };
}

async function apiRequest(login: Player | null, scope?: string, body?: unknown, collection = false, db = first.db) {
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const headers = new Headers({ origin, "content-type": "application/json" });
  if (scope) headers.set("X-Wallet-Scope", scope);
  const url = origin + (collection ? "/api/collection" : "/api/achievements");
  const request = new Request(url, { method: body === undefined ? "GET" : "POST", body: JSON.stringify(body), headers });
  const handler = collection ? collectionRequest : achievementsRequest;
  const response = await handler(request, { session: async () => login, database: () => db });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const raw = await response.text();
  if (login) {
    assert.ok(!raw.includes(login.user.id));
    assert.ok(!raw.includes(login.session.token));
  }
  return { status: response.status, data: JSON.parse(raw) };
}

// This is the first test on the freshly migrated database. Include two dormant
// accounts in the denominator and keep the two active sessions independent.
test("private achievement progress, global rates, hidden ownership and ordered featured replacement", async () => {
  const a = await player(50);
  const b = await player(50);
  await player(50);
  await player(50);
  const initial = await apiRequest(a);
  assert.equal(initial.status, 200);
  const scope = initial.data.scope;
  const find = (list: AchievementList, id: string) => {
    const item = list.items.find(entry => "id" in entry && entry.id === id);
    assert.ok(item && "id" in item);
    return item;
  };
  assert.deepEqual(initial.data.overall, { completed: 0, total: 115 });
  assert.equal(find(initial.data, "collector").current, 4);
  assert.equal(find(initial.data, "intuition").earnedPercent, 0);
  const date = new Date("2026-12-13T02:00:00Z");
  const bet = prediction(3);
  bet.entries[0].finalRank = 1;
  bet.entries[1].finalRank = 2;
  await first.db.transaction(async tx => {
    for (let i = 0; i < 5; i++) await recordAchievementActivity(tx, a.user.id, String(i), bet, date);
  });
  assert.equal((await processPendingAchievements(first.db)).processed, 5);
  const list: AchievementList = (await apiRequest(a, scope)).data;
  assert.equal(list.items.length, 115);
  assert.deepEqual(list.overall, { completed: 4, total: 115 });
  assert.equal(Object.keys(list.categories).length, 8);
  assert.deepEqual(list.categories.hidden, { completed: 1, total: 13 });
  assert.deepEqual(list.categories.prediction, { completed: 2, total: 15 });
  assert.ok(list.items.every(goal => "locked" in goal || goal.rewards.length === 1));
  assert.deepEqual(Object.values(list.categories).map(c => c.total), [15, 36, 10, 10, 14, 8, 9, 13]);
  assert.equal(find(list, "future").current, 5);
  assert.equal(find(list, "burning-dice").current, 5);
  assert.equal(find(list, "burning-dice").completedAt, null);
  assert.equal(find(list, "win-collector").current, 5);
  assert.equal(find(list, "prophet").earnedPercent, 25);
  const goal = find(list, "egg-rock");
  assert.equal(goal.earnedPercent, 25);
  assert.equal(goal.condition, "벽돌 출전 경기에서 달걀 우승 적중");
  assert.equal(goal.completedAt, date.toISOString());
  const [reward] = goal.rewards;
  assert.equal(reward.id, "title-egg-rock");
  const locker = (await apiRequest(a, scope, undefined, true)).data;
  assert.deepEqual(locker.extraItems.find((item: { id: string }) => item.id === reward.id), reward);
  assert.deepEqual(locker.equipped, { avatar: "default", title: null });
  const equip = { action: "equip", itemId: reward.id };
  const equipped = await apiRequest(a, scope, equip, true);
  assert.equal(equipped.data.equipped.title, reward.id);
  assert.equal(equipped.data.points, 50);
  assert.equal((await apiRequest(a, scope, { action: "buy", itemId: reward.id, expectedPrice: 1 }, true)).status, 409);
  await processPendingAchievements(first.db);

  const other = (await apiRequest(b)).data;
  assert.equal(find(other, "prophet").earnedPercent, 25);
  assert.equal(find(other, "prophet").current, 0);
  assert.equal(find(other, "prophet").completedAt, null);
  assert.deepEqual(other.items.filter((item: { category: string }) => item.category === "hidden"),
    Array(13).fill({ category: "hidden", locked: true }));
  const probe = await apiRequest(b, other.scope, equip, true);
  assert.deepEqual(probe, await apiRequest(b, other.scope, { ...equip, itemId: "unknown" }, true));
  for (const response of [initial, await apiRequest(null), other, await apiRequest(b, other.scope, undefined, true),
    probe, await apiRequest(b, other.scope, { action: "claim" })]) {
    for (const clue of [goal.id, goal.condition, goal.name, reward.id, reward.appearanceId!]) {
      assert.ok(!JSON.stringify(response).includes(clue), clue);
    }
  }
  const ids = ["prophet", "egg-rock", "intuition"];
  const feature = { action: "feature", ids };
  assert.deepEqual((await apiRequest(a, scope, feature)).data.featured, ids);
  const stored = async () => (await oracle.query(
    "select achievement_id from achievement_featured where user_id=$1 order by slot", [a.user.id],
  )).rows.map(row => row.achievement_id);
  for (const body of [{ ...feature, userId: b.user.id }, { ...feature, ids: ["intuition", "intuition"] },
    { ...feature, ids: ["future"] }, { ...feature, ids: ["secret"] }, { ...feature, ids: [...ids, "classic"] }]) {
    assert.deepEqual(await apiRequest(a, scope, body), { status: 400, data: { code: "INVALID_REQUEST" } });
    assert.deepEqual(await stored(), ids);
  }
  assert.equal((await apiRequest(b, scope, feature)).status, 409);
  assert.equal((await apiRequest(b, other.scope, feature)).status, 400);
  assert.deepEqual(await stored(), ids);
  assert.deepEqual((await apiRequest(b)).data.featured, []);
  for (const order of [["intuition", "prophet", "classic"], ["classic"], [], ids]) {
    assert.equal((await apiRequest(a, scope, { action: "feature", ids: order })).status, 200);
    assert.deepEqual((await apiRequest(a)).data.featured, order);
    assert.deepEqual(await stored(), order);
  }
  await oracle.query("delete from session where user_id=$1", [a.user.id]);
  assert.equal((await apiRequest(a, scope, { action: "feature", ids: [] })).status, 401);
  assert.equal((await apiRequest(a)).status, 401);
  assert.deepEqual(await stored(), ids);
});

test("two claimers share one notification, only the current owner token can acknowledge a reclaimed title", async () => {
  const a = await player(50);
  const b = await player(50);
  const { scope } = (await apiRequest(a)).data;
  const other = (await apiRequest(b)).data.scope;
  await first.db.transaction(async tx => {
    for (let i = 0; i < 5; i++) await recordAchievementActivity(tx, a.user.id, String(i), prediction(5));
  });
  await processPendingAchievements(first.db);
  const claim = { action: "claim" };
  const results = await Promise.all([first, second].map(conn => apiRequest(a, scope, claim, false, conn.db)));
  assert.ok(results.every(r => r.status === 200));
  assert.equal(results.filter(r => r.data.notification === null).length, 1);
  const alert = results.find(r => r.data.notification)!.data.notification;
  assert.equal(alert.achievement.id, "indicator");
  assert.deepEqual(alert.achievement.rewards.map((item: { id: string }) => item.id), ["title-indicator"]);
  assert.ok(Date.parse(alert.claimExpiresAt) > Date.now());
  const ack = { action: "ack", id: alert.id, claimToken: alert.claimToken };
  assert.equal((await apiRequest(b, scope, ack)).status, 409);
  assert.equal((await apiRequest(b, other, ack)).status, 409);
  assert.equal((await apiRequest(b, other, claim)).data.notification, null);
  await oracle.query("update achievement_notification set claimed_at=now()-interval '31 seconds' where id=$1", [alert.id]);
  const retry = (await apiRequest(a, scope, claim)).data.notification;
  assert.equal(retry.id, alert.id);
  assert.notEqual(retry.claimToken, alert.claimToken);
  assert.equal((await apiRequest(a, scope, ack)).status, 409);
  for (let i = 0; i < 2; i++) {
    assert.equal((await apiRequest(a, scope, { ...ack, claimToken: retry.claimToken })).data.acknowledged, true);
  }
  assert.equal((await apiRequest(a, scope, claim)).data.notification, null);
});

test("two workers serialize new facts, without importing past streaks, claims or ledger activity", async () => {
  const id = await account();
  const original = await walletAndEquipment(id);
  await processPendingAchievements(first.db);
  assert.deepEqual(await snapshot(id), { state: null, completed: [], owned: [], alerts: [], pending: [] });

  const record = (connection: typeof first) =>
    connection.db.transaction(tx => recordAchievementActivity(tx, id, "one", prediction(3)));
  assert.deepEqual((await Promise.all([record(first), record(second)])).sort(), [false, true]);

  // Hold the first grant mid-transaction. The other worker must not skip this
  // fact or observe any part of its progress, completion or rewards.
  await oracle.query("begin");
  await oracle.query("lock table collection_ownership in share mode");
  const running = processPendingAchievements(first.db);
  try {
    const deadline = Date.now() + 5000;
    while (true) {
      const { rowCount } = await oracle.query(`select 1 from pg_locks
        where relation='collection_ownership'::regclass and mode='RowExclusiveLock' and not granted`);
      if (rowCount) break;
      assert.ok(Date.now() < deadline, "grant never reached the ownership insert");
      await delay(10);
    }
    assert.equal((await processPendingAchievements(second.db)).processed, 0);
    assert.deepEqual(await snapshot(id), { state: null, completed: [], owned: [], alerts: [], pending: ["one"] });
  } finally {
    await oracle.query("rollback");
    assert.equal((await running).processed, 1);
  }
  assert.equal(await record(second), false);
  await first.db.transaction(async tx => {
    await recordAchievementActivity(tx, id, "two", prediction(5));
    await recordAchievementActivity(tx, id, "three", prediction(3));
  });
  await Promise.all([processPendingAchievements(first.db), processPendingAchievements(second.db)]);
  const result = await snapshot(id);
  assert.deepEqual(result.state.record, { betWins: 2, betLosses: 1, currentStreak: 1, maxWinStreak: 1 });
  assert.equal(result.state.lastDay, null);
  assert.equal(result.state.values.collector, 4);
  assert.equal(result.state.values.fashionista, 1);
  assert.deepEqual(result.completed, ["intuition"]);
  assert.deepEqual(result.alerts, ["intuition"]);
  assert.deepEqual(result.owned, ["title-intuition"]);
  assert.deepEqual(result.pending, []);
  assert.deepEqual(await walletAndEquipment(id), original);
});

// Each call starts a fresh process, with no in-memory cursor or shared pool.
async function runWorker() {
  const { stdout } = await promisify(execFile)(process.execPath, ["--import", "tsx", "-e", `
    const { createDatabaseConnection } = require("./src/shared/db/connection.ts");
    const { processPendingAchievements } = require("./src/entities/achievements/store.server.ts");
    const connection = createDatabaseConnection();
    processPendingAchievements(connection.db).then(result => console.log(JSON.stringify(result)))
      .finally(() => connection.close());
  `], { timeout: 15000 });
  return JSON.parse(stdout);
}

test("failure on the second simultaneous achievement rolls back the whole fact, preserves order and retries after restart", async () => {
  const id = await account();
  const original = await walletAndEquipment(id);
  const bust = { ...prediction(5), balanceAfter: 0 };
  const at = new Date("2026-12-13T15:00:01.234Z");
  await first.db.transaction(async tx => {
    for (let i = 1; i <= 4; i++) await recordAchievementActivity(tx, id, String(i), bust);
  });
  await processPendingAchievements(first.db);
  const prior = await snapshot(id);
  assert.equal(prior.state.record.currentStreak, -4);
  assert.deepEqual(prior.completed, []);
  await first.db.transaction(async tx => {
    await recordAchievementActivity(tx, id, "five", bust, at);
    await recordAchievementActivity(tx, id, "six", { type: "view" });
  });

  await oracle.query(`
    create function reject_second_reward() returns trigger language plpgsql as $$
    begin
      if new.user_id = '${id}' and new.item_id = 'avatar-life-jacket' and exists (
        select from collection_ownership where user_id = new.user_id and item_id = 'title-indicator'
      ) then raise exception 'second reward failed'; end if;
      return new;
    end $$;
    create trigger reject_second before insert on collection_ownership
      for each row execute function reject_second_reward()`);
  try {
    assert.deepEqual(await runWorker(), { processed: 0, failed: 1, remaining: 2 });
    assert.deepEqual(await snapshot(id), { ...prior, pending: ["five", "six"] });
    assert.deepEqual(await walletAndEquipment(id), original);
    const { rows } = await oracle.query(`select attempts, retry_at is not null as retry, payload is not null as retained
      from achievement_activity where user_id=$1 and processed_at is null order by id`, [id]);
    assert.deepEqual(rows, [{ attempts: 1, retry: true, retained: true }, { attempts: 0, retry: false, retained: true }]);
    // Pin the retry horizon to avoid timing assumptions on slow test machines.
    await oracle.query("update achievement_activity set retry_at=now()+interval '1 day' where user_id=$1 and attempts=1", [id]);
    assert.equal((await processPendingAchievements(second.db)).processed, 0);
    assert.deepEqual((await snapshot(id)).pending, ["five", "six"]);
  } finally {
    await oracle.query("drop trigger reject_second on collection_ownership; drop function reject_second_reward()");
  }

  await oracle.query("update achievement_activity set retry_at=now()-interval '1 second' where user_id=$1 and attempts=1", [id]);
  assert.deepEqual(await runWorker(), { processed: 2, failed: 0, remaining: 0 });
  const result = await snapshot(id);
  assert.equal(result.state.record.currentStreak, -5);
  assert.equal(result.state.values.resident, 1);
  assert.equal(result.state.values.collector, 5);
  assert.equal(result.state.values.fashionista, 1);
  assert.deepEqual(result.completed, ["indicator", "life-jacket"]);
  assert.deepEqual(result.owned, ["avatar-life-jacket", "title-indicator"]);
  assert.deepEqual(result.alerts, ["indicator", "life-jacket"]);
  assert.deepEqual(result.pending, []);
  assert.equal(await first.db.transaction(tx => recordAchievementActivity(tx, id, "five", bust)), false);
  await processPendingAchievements(first.db);
  assert.deepEqual(await snapshot(id), result);
  const { rows } = await oracle.query(`
    select c.completed_at, a.source_id, a.version from achievement_completion c
      join achievement_activity a on a.id=c.activity_id where c.user_id=$1`, [id]);
  assert.deepEqual(rows, Array(2).fill({ completed_at: at, source_id: "five", version: 6 }));
  assert.equal((await oracle.query(`
    select 1 from achievement_activity where user_id=$1 and (payload is not null or retry_at is not null)`, [id])).rowCount, 0);
  assert.deepEqual(await walletAndEquipment(id), original);
});

async function player(points: number) {
  const id = randomUUID();
  const session = { token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) };
  await oracle.query('insert into "user"(id,name,email,points) values($1,$1,$2,$3)', [id, id + "@example.invalid", points]);
  await oracle.query("insert into session(id,user_id,token,expires_at,updated_at) values($1,$1,$2,$3,now())",
    [id, session.token, session.expiresAt]);
  return { user: { id }, session };
}
type Player = Awaited<ReturnType<typeof player>>;

async function originals({ user: { id } }: Player) {
  const { rows: [row] } = await oracle.query(`
    select u.points, u.reserved_payout, u.bet_wins, u.bet_losses, u.current_streak, u.max_win_streak,
      (select to_json(e) from collection_equipment e where e.user_id=u.id) as equipment,
      array(select to_json(l) from point_ledger l where l.user_id=u.id order by id) as ledger,
      array(select to_json(o) from collection_ownership o where o.user_id=u.id order by item_id) as owned,
      array(select to_json(b) from bets b where b.user_id=u.id order by id) as bets,
      array(select to_json(a) from achievement_activity a where a.user_id=u.id order by id) as activities
    from "user" u where u.id=$1`, [id]);
  return row;
}

// Lane order deliberately differs from the hand-authored finishing order.
const lanes = ["brick", "banana", "egg", "tennis-ball", "smartphone"];
const finishOrder = ["tennis-ball", "brick", "egg", "banana", "smartphone"];
async function openRound(endTick = 600, rate: 2 | 3 = 3, allOut = false) {
  const raceId = randomUUID();
  const track = getTrackSettings("SLIPPERY", rate === 2 ? "current" : "v2");
  await oracle.query(`insert into racers(id,name,normalized_name,status)
    select id,id,id,'GENERATING' from unnest($1::text[]) t(id) on conflict (id) do nothing`, [lanes]);
  await oracle.query(`insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,result_rule)
    values($1,'BETTING','SLIPPERY',$2,1,now(),now()+interval '60 seconds',$3)`, [raceId, track, allOut ? "VOID_ALL_OUT" : "RANKED"]);
  await oracle.query(`insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data)
    select $1,id,n-1,jsonb_build_object('name',id),'{}' from unnest($2::text[]) with ordinality t(id,n)`, [raceId, lanes]);
  function bet(owner: Player, rank: number, amount: 1 | 5 | 10, requestId = randomUUID()) {
    return first.db.transaction(tx => placeBet(tx, owner, {
      requestId, raceId, racerId: finishOrder[rank - 1], amount, allIn: false,
    }));
  }
  function allIn(owner: Player, rank: number, amount: number) {
    return first.db.transaction(tx => placeBet(tx, owner, {
      requestId: randomUUID(), raceId, racerId: finishOrder[rank - 1], amount, allIn: true,
    }));
  }
  const store = createRaceStore(first.db);
  async function publish(strongCollisions: Record<string, number> | null = null) {
    await oracle.query(`update races set created_at=now()-interval '61 seconds', betting_ends_at=now()-interval '1 second'
      where id=$1`, [raceId]);
    const lease = await store.advance();
    assert.ok(lease && lease.raceId === raceId);
    const rankings = finishOrder.map((racerId, i) => ({
      racerId, rank: i + 1, progressMeters: 8 - i, eliminatedAtTick: [allOut ? endTick : null, endTick, 300, 60, 60][i],
    }));
    const eliminations = rankings.flatMap(({ racerId, eliminatedAtTick: tick, progressMeters }) =>
      tick === null ? [] : [{ racerId, tick, lastValidProgressMeters: progressMeters }]).reverse();
    assert.equal(await store.publish(lease, {
      replayUrl: "/replay.gz", fallsUrl: "/falls.json", strongCollisions,
      result: {
        ...raceTiming(endTick, rate), racerIds: lanes, track, eliminations, falls: [], rankings,
      },
    }), true);
  }
  async function finish() {
    // Move the entire published schedule into the past, preserving all offsets.
    await oracle.query(`update races set created_at=created_at-d, betting_ends_at=betting_ends_at-d,
      attempt_expires_at=attempt_expires_at-d, published_at=published_at-d, race_starts_at=race_starts_at-d,
      race_ends_at=race_ends_at-d from (select race_ends_at-now()+interval '1 second' d from races where id=$1) x
      where id=$1`, [raceId]);
    await store.advance();
  }
  async function cancel() {
    await oracle.query(`update races set status='CANCELLED', cancelled_at=now(), cancel_reason='PREPARATION_FAILED'
      where id=$1`, [raceId]);
  }
  return { raceId, bet, allIn, publish, finish, cancel };
}

async function drain() {
  assert.equal(await settlePending(first.db), 0);
  const result = await processPendingAchievements(second.db);
  assert.equal(result.failed, 0);
  assert.equal(result.remaining, 0);
}

test("only a confirmed outcome uses first owned equipment, final pools, receipts and private racer facts", async () => {
  const a = await player(10);
  const b = await player(10);
  const round = await openRound();
  const outfit = { avatar: "avatar-tennis-regular", title: "title-tennis-fan" };
  await oracle.query(`insert into collection_equipment(user_id,avatar,title) values ($1,$3,$4),($2,$3,$4)`,
    [a.user.id, b.user.id, outfit.avatar, outfit.title]);
  await oracle.query(`insert into collection_ownership(user_id,item_id) values ($1,$2),($1,$3)`,
    [a.user.id, outfit.avatar, outfit.title]);
  const key = randomUUID();
  const receipt = await round.bet(a, 1, 5, key);
  assert.deepEqual(await round.bet(a, 1, 5, key), receipt);
  await updateCollection(first.db, a, { action: "equip", itemId: "avatar-cap" });
  await assert.rejects(round.bet(a, 1, 5), { code: "BET_CHANGED" });
  assert.deepEqual((await originals(a)).bets[0].first_equipment, outfit);
  await seedLegacyReceipt(oracle, a, round.raceId, 5);
  await round.bet(b, 1, 10);
  await round.allIn(await player(20), 2, 20);
  await round.publish({ "tennis-ball": 10, brick: 0 });
  await drain();
  assert.equal((await originals(a)).bets[0].status, "PENDING");
  assert.equal((await snapshot(a.user.id)).state?.values["tennis-fan"], undefined);
  const visible = raceSnapshot(await readCurrentRace(oracle));
  assert.doesNotMatch(JSON.stringify(visible), /winnerRacerId|rankings|strongCollisions|strong_collisions/);
  assert.doesNotMatch(JSON.stringify([receipt, await readBets(first.db, a)]), /firstEquipment|first_equipment|tennis-regular|tennis-fan/);
  await round.finish();
  await drain();
  const { state, completed } = await snapshot(a.user.id);
  assert.equal(state.values["tennis-fan"], 1);
  assert.equal(state.values["tennis-regular"], 1);
  assert.equal(state.values.ice, 1);
  for (const key of ["taste", "rolling", "bulldozer", "underdog"]) assert.ok(completed.includes(key), key);
  assert.ok(!(await snapshot(b.user.id)).completed.includes("taste"));
  assert.doesNotMatch(JSON.stringify(raceSnapshot(await readCurrentRace(oracle))), /strongCollisions|strong_collisions/);
  assert.equal((await originals(a)).bets[0].first_equipment, null);
});

test("all-in is per receipt, 1P third and fourth draw, zero-credit losses require the last pending bet", async () => {
  const small = await player(100);
  const big = await player(100);
  const third = await player(1);
  const fourth = await player(5);
  const lost = await player(10);
  const round = await openRound();
  await round.bet(small, 2, 1);
  await seedLegacyReceipt(oracle, small, round.raceId, 99, true);
  await round.allIn(big, 2, 100);
  await round.bet(third, 3, 1);
  await round.bet(fourth, 4, 5);
  await round.bet(lost, 5, 5);
  await round.publish();
  await round.finish();
  const next = await openRound();
  await next.allIn(lost, 5, 5);
  assert.deepEqual((await originals(lost)).activities, []);
  await drain();
  for (const [owner, status, payout] of [
    [small, "WON", 200], [big, "WON", 200], [third, "DRAW", 1], [fourth, "DRAW", 5],
  ] as const) {
    const row = await originals(owner);
    assert.equal(row.bets[0].status, status);
    assert.equal(row.points, payout);
    assert.equal(row.activities.length, 1);
    const { state, completed } = await snapshot(owner.user.id);
    assert.equal(completed.includes("all-in"), owner === big);
    assert.equal(state.record.currentStreak, status === "WON" ? 1 : 0);
    assert.equal(state.values["brick-regular"], undefined);
  }
  assert.equal((await snapshot(lost.user.id)).state.values["life-jacket"], undefined);
  await next.publish();
  await next.finish();
  await drain();
  const loss = await originals(lost);
  assert.deepEqual(loss.ledger.map((row: { type: string }) => row.type), ["BET", "BET"]);
  assert.equal(loss.points, 0);
  assert.equal(loss.reserved_payout, 0);
  const { state } = await snapshot(lost.user.id);
  assert.equal(state.record.currentStreak, -2);
  assert.equal(state.values["life-jacket"], 1);
  assert.equal(state.values.waterproof, 1);
  assert.equal(state.values["one-second"], 1);
  const cancelled = await openRound();
  await cancelled.allIn(big, 1, 200);
  await cancelled.cancel();
  await drain();
  const refund = await originals(big);
  assert.equal(refund.points, 200);
  assert.equal(refund.ledger.at(-1).type, "REFUND");
  assert.equal(refund.activities.length, 2);
  assert.equal(refund.activities.at(-1).kind, "refund");
  assert.ok(!(await snapshot(big.user.id)).completed.includes("newton-limit"));
  assert.equal((await snapshot(big.user.id)).state.record.currentStreak, 1);
});

async function failActivity(owner: Player, attempt: () => Promise<void>) {
  const prior = await originals(owner);
  await oracle.query(`
    create function reject_activity() returns trigger language plpgsql as $$
    begin raise exception 'forced activity failure'; end $$;
    create trigger reject_activity before insert on achievement_activity
      for each row when (new.user_id='${owner.user.id}') execute function reject_activity()`);
  try {
    await attempt();
    assert.deepEqual(await originals(owner), prior);
  } finally {
    await oracle.query("drop trigger reject_activity on achievement_activity; drop function reject_activity()");
  }
}

test("a failed purchase fact rolls back debit, ownership and auto-equip, then retry buys once", async () => {
  const owner = await player(400);
  const buy = () => updateCollection(first.db, owner, { action: "buy", itemId: "avatar-trophy", expectedPrice: 400 });
  await failActivity(owner, async () => {
    await assert.rejects(buy(), /achievement_activity/);
  });
  assert.equal((await buy()).purchased, true);
  assert.equal((await buy()).purchased, false);
  const row = await originals(owner);
  assert.equal(row.points, 0);
  assert.equal(row.ledger.length, 1);
  assert.equal(row.ledger[0].amount, -400);
  assert.equal(row.equipment.avatar, "avatar-trophy");
  assert.equal(row.owned.length, 1);
  assert.equal(row.activities.length, 1);
  assert.equal(row.activities[0].kind, "purchase");
  await drain();
  const result = await snapshot(owner.user.id);
  assert.deepEqual(result.completed, ["shopper", "vip-customer"]);
  assert.equal(result.state.values.collector, 5);
  assert.equal(result.state.values["life-jacket"], undefined);
});

test("five wins and losses grant titles, seven grant avatars, only a real equipment change counts", async () => {
  const winner = await player(7);
  const loser = await player(7);
  for (let i = 1; i <= 7; i++) {
    const round = await openRound();
    await round.bet(winner, 2, 1);
    await round.bet(loser, 5, 1);
    await round.publish();
    await round.finish();
    if (i < 5) continue;
    await drain();
    await drain();
    for (const [owner, streak, id, avatar] of [
      [winner, i, "prophet", "burning-dice"],
      [loser, -i, "indicator", "broken-wallet"],
    ] as const) {
      const row = await originals(owner);
      assert.equal(row.points, 7 + streak);
      assert.equal(row.equipment, null);
      assert.equal(row.activities.length, i);
      const result = await snapshot(owner.user.id);
      assert.equal(result.state.record.currentStreak, streak);
      assert.equal(result.alerts.filter((key: string) => key === id).length, 1);
      assert.equal(result.alerts.filter((key: string) => key === avatar).length, i === 7 ? 1 : 0);
      assert.equal(result.owned.includes("avatar-" + avatar), i === 7);
      assert.ok(result.owned.includes("title-" + id));
    }
  }
  for (const itemId of ["avatar-broken-wallet", "title-indicator", "title-indicator"]) {
    await updateCollection(first.db, loser, { action: "equip", itemId });
  }
  await drain();
  assert.ok((await snapshot(loser.user.id)).completed.includes("full-set"));
  assert.equal((await originals(loser)).activities.length, 9);
});

async function checkNotifications(owner: Player, scope: string, rewards: string[]) {
  for (const itemId of rewards) {
    const { notification } = (await apiRequest(owner, scope, { action: "claim" })).data;
    assert.deepEqual(notification.achievement.rewards.map((item: { id: string }) => item.id), [itemId]);
    const ack = { action: "ack", id: notification.id, claimToken: notification.claimToken };
    assert.equal((await apiRequest(owner, scope, ack)).status, 200);
  }
  assert.equal((await apiRequest(owner, scope, { action: "claim" })).data.notification, null);
}

test("v1 equipment, ownership dates, featured slot and pending activity survive the split", async () => {
  const owner = await player(50);
  const id = owner.user.id;
  const at = new Date("2026-12-13T01:00:00Z");
  const win = (n: number) => first.db.transaction(tx =>
    recordAchievementActivity(tx, id, String(n), prediction(3), new Date(+at + n * 1000)));
  for (let n = 1; n <= 5; n++) await win(n);
  await drain();
  const { scope } = (await apiRequest(owner)).data;
  const feature = (ids: string[]) => apiRequest(owner, scope, { action: "feature", ids });
  assert.equal((await feature(["prophet"])).status, 200);
  await win(6);
  // Reproduce the old two-item grant, capped progress and an outstanding fact.
  await oracle.query("update achievement_activity set version=1 where user_id=$1", [id]);
  await oracle.query("update achievement_completion set version=1 where user_id=$1", [id]);
  await oracle.query(`update achievement_progress set version=1, state=state #- '{values,burning-dice}'
    #- '{values,golden-dice}' #- '{values,win-collector}' #- '{values,golden-pig}' #- '{values,broken-wallet}'
    where user_id=$1`, [id]);
  await oracle.query(`insert into collection_ownership(user_id,item_id,acquired_at)
    values ($1,'avatar-burning-dice',$2)`, [id, new Date(+at + 5000)]);
  await oracle.query(`insert into collection_equipment(user_id,avatar,title)
    values ($1,'avatar-burning-dice','title-prophet')`, [id]);
  const before = await originals(owner);
  const wallet = await walletAndEquipment(id);
  assert.equal((await feature(["burning-dice"])).status, 400);
  const legacy: AchievementList = (await apiRequest(owner)).data;
  assert.deepEqual(legacy.featured, ["prophet"]);
  assert.deepEqual(legacy.overall, { completed: 2, total: 115 });
  for (const goal of ["burning-dice", "golden-dice", "win-collector"]) {
    assert.ok(legacy.items.some(item => "id" in item && item.id === goal && item.current === 5 && !item.completedAt));
  }
  await drain();
  const six = await snapshot(id);
  assert.equal(six.state.values.collector, 5);
  assert.equal(six.state.values["burning-dice"], 6);
  assert.equal((await oracle.query("select version from achievement_progress where user_id=$1", [id])).rows[0].version, 6);
  assert.equal((await oracle.query(
    "select version from achievement_activity where user_id=$1 and source_id='6'", [id],
  )).rows[0].version, 1);
  assert.deepEqual(six.completed, ["intuition", "prophet"]);
  await win(7);
  await drain();
  assert.equal(await win(7), false);
  await drain();
  assert.deepEqual((await originals(owner)).owned, before.owned);
  assert.deepEqual(await walletAndEquipment(id), wallet);
  const locker = (await apiRequest(owner, scope, undefined, true)).data;
  assert.deepEqual(locker.equipped, { avatar: "avatar-burning-dice", title: "title-prophet" });
  const featured = ["burning-dice", "prophet"];
  assert.deepEqual((await feature(featured)).data.featured, featured);
  const list: AchievementList = (await apiRequest(owner)).data;
  assert.deepEqual(list.featured, featured);
  assert.deepEqual(list.overall, { completed: 3, total: 115 });
  const { rows } = await oracle.query(`select achievement_id, version, completed_at from achievement_completion
    where user_id=$1 order by completed_at`, [id]);
  assert.deepEqual(rows, [
    { achievement_id: "intuition", version: 1, completed_at: new Date(+at + 1000) },
    { achievement_id: "prophet", version: 1, completed_at: new Date(+at + 5000) },
    { achievement_id: "burning-dice", version: 6, completed_at: new Date(+at + 7000) },
  ]);
  await checkNotifications(owner, scope, ["title-intuition", "title-prophet", "avatar-burning-dice"]);
});

test("v2 free cheers and pending facts survive, only the tenth golden cheer grants and notifies", async () => {
  const owner = await player(50);
  const id = owner.user.id;
  const free = { type: "reaction", kind: "cheer", raceId: randomUUID() } as const;
  await first.db.transaction(tx => recordAchievementActivity(tx, id, randomUUID(), free));
  await drain();
  await first.db.transaction(tx => recordAchievementActivity(tx, id, randomUUID(), free));
  await oracle.query("update achievement_activity set version=2 where user_id=$1", [id]);
  await oracle.query("update achievement_completion set version=2 where user_id=$1", [id]);
  await oracle.query("update achievement_progress set version=2 where user_id=$1", [id]);
  await oracle.query(`insert into collection_equipment(user_id,avatar,title)
    values ($1,'avatar-cap','title-first-cheer')`, [id]);
  const before = await walletAndEquipment(id);
  const { scope } = (await apiRequest(owner)).data;
  async function goal() {
    const list: AchievementList = (await apiRequest(owner, scope)).data;
    const item = list.items.find(item => "id" in item && item.id === "golden-voice");
    assert.ok(item && "id" in item);
    return item;
  }
  assert.equal((await goal()).current, 0);
  const golden = (raceId = randomUUID(), requestId = randomUUID(), at?: Date) =>
    first.db.transaction(tx => recordAchievementActivity(tx, id, requestId, { ...free, raceId, golden: true }, at));
  for (let i = 0; i < 9; i++) await golden();
  await processPendingAchievements(first.db);
  await drain();
  const nine = await snapshot(id);
  assert.equal(nine.state.values.megaphone, 11);
  assert.equal((await goal()).current, 9);
  assert.deepEqual(nine.completed, ["first-cheer", "mood-maker"]);
  assert.deepEqual(nine.alerts, nine.completed);
  assert.ok(!nine.owned.includes("title-golden-voice"));

  const race = randomUUID();
  const request = randomUUID();
  const at = new Date();
  assert.equal(await golden(race, request, at), true);
  assert.equal(await golden(race, request, at), false);
  await drain();
  const ten = await goal();
  assert.equal(ten.current, 10);
  assert.equal(ten.completedAt, at.toISOString());
  const granted = await snapshot(id);
  assert.deepEqual(granted.completed, ["first-cheer", "golden-voice", "mood-maker"]);
  assert.deepEqual(granted.alerts, granted.completed);
  assert.deepEqual(granted.owned, ["title-first-cheer", "title-golden-voice", "title-mood-maker"]);
  assert.deepEqual(await walletAndEquipment(id), before);
  assert.equal(await golden(race, request, at), false);
  await golden();
  await drain();
  assert.deepEqual(await goal(), ten);
  const eleven = await snapshot(id);
  assert.equal(eleven.state.values.megaphone, 13);
  assert.deepEqual(eleven.completed, granted.completed);
  assert.deepEqual(eleven.alerts, granted.alerts);
  assert.deepEqual(eleven.owned, granted.owned);
  assert.deepEqual(await walletAndEquipment(id), before);
  const locker = (await apiRequest(owner, scope, undefined, true)).data;
  assert.ok(locker.owned.includes("title-golden-voice"));
  assert.deepEqual(locker.equipped, { avatar: "avatar-cap", title: "title-first-cheer" });
  await checkNotifications(owner, scope, ["title-first-cheer", "title-mood-maker", "title-golden-voice"]);
});

test("a failed settlement fact restores reservations and the original pending bet, retry pays only once", async () => {
  const owner = await player(5);
  const round = await openRound();
  await round.bet(owner, 1, 5);
  await round.publish();
  await round.finish();
  await failActivity(owner, async () => { assert.equal(await settlePending(first.db), 1); });
  await drain();
  await drain();
  const row = await originals(owner);
  assert.equal(row.points, 15);
  assert.equal(row.reserved_payout, 0);
  assert.equal(row.bet_wins, 1);
  assert.equal(row.bets[0].status, "WON");
  assert.equal(row.ledger.length, 2);
  assert.equal(row.ledger[1].amount, 15);
  assert.equal(row.activities.length, 1);
  assert.equal(row.activities[0].source_id, row.bets[0].id);
  assert.equal(row.activities[0].kind, "settlement");
  assert.deepEqual((await snapshot(owner.user.id)).completed, ["intuition"]);
});

test("two consecutive grant failures leave both settlements intact and do not delay a peer", async () => {
  const a = await player(5);
  const b = await player(5);
  const round = await openRound();
  for (const owner of [a, b]) await round.bet(owner, 2, 5);
  await round.publish();
  await round.finish();
  assert.equal(await settlePending(first.db), 0);
  await oracle.query(`
    create function reject_grant() returns trigger language plpgsql as $$
    begin raise exception 'forced grant failure'; end $$;
    create trigger reject_grant before insert on collection_ownership
      for each row when (new.user_id='${a.user.id}') execute function reject_grant()`);
  try {
    for (const processed of [1, 0]) {
      await oracle.query("update achievement_activity set retry_at=now()-interval '1 second' where user_id=$1 and attempts>0", [a.user.id]);
      assert.deepEqual(await processPendingAchievements(first.db), { processed, failed: 1, remaining: 1 });
      assert.deepEqual((await snapshot(b.user.id)).owned, ["title-intuition"]);
      const failed = await snapshot(a.user.id);
      assert.deepEqual(failed.completed, []);
      assert.deepEqual(failed.alerts, []);
      assert.deepEqual(failed.owned, []);
      assert.equal((await originals(a)).activities[0].attempts, 2 - processed);
    }
  } finally {
    await oracle.query("drop trigger reject_grant on collection_ownership; drop function reject_grant()");
  }
  await oracle.query("update achievement_activity set retry_at=now()-interval '1 second' where user_id=$1", [a.user.id]);
  await drain();
  await drain();
  for (const owner of [a, b]) {
    const row = await originals(owner);
    assert.equal(row.points, 10);
    assert.equal(row.reserved_payout, 0);
    assert.equal(row.bet_wins, 1);
    assert.equal(row.activities.length, 1);
    assert.equal(row.ledger.length, 2);
    assert.equal(row.ledger[1].type, "PAYOUT");
    assert.equal(row.ledger[1].amount, 10);
    const result = await snapshot(owner.user.id);
    assert.deepEqual(result.completed, ["intuition"]);
    assert.deepEqual(result.owned, ["title-intuition"]);
    assert.deepEqual(result.alerts, ["intuition"]);
  }
});

test("relief, midnight KST claims and missed days count actual credits once, recovery waits for 100P", async () => {
  const owner = await player(0);
  const { raceId, cancel } = await openRound();
  const relief = () => first.db.transaction(tx => grantRelief(tx, owner, { raceId, reason: "ENTER" },
    async () => ({
      race: { id: raceId, status: "BETTING", bettingEndsAt: new Date(Date.now() + 60000) },
      observer: { raceId, userId: owner.user.id, authenticated: true, active: true }, hasUnsettledBet: false,
    })));
  assert.equal(await relief(), true);
  assert.equal(await relief(), false);
  await cancel();
  const claim = (date: string, instant: string) =>
    first.db.transaction(tx => claimDaily(tx, owner, date, async () => new Date(instant)));
  assert.equal((await claim("2027-01-01", "2027-01-01T14:59:59.999Z")).status, "claimed");
  assert.equal((await claim("2027-01-01", "2027-01-01T15:00:00.000Z")).status, "expired");
  assert.equal((await claim("2027-01-02", "2027-01-01T15:00:00.000Z")).status, "claimed");
  assert.equal((await claim("2027-01-02", "2027-01-02T00:00:00.000Z")).status, "already_claimed");
  await drain();
  const { state } = await snapshot(owner.user.id);
  assert.equal(state.values.attendance, 2);
  assert.equal(state.values.bankruptcy, 1);
  assert.equal(state.values["life-jacket"], undefined);
  for (let day = 4; day <= 10; day++) {
    const date = "2027-01-" + String(day).padStart(2, "0");
    await claim(date, date + "T00:00:00Z");
  }
  await drain();
  const before = await snapshot(owner.user.id);
  assert.equal(before.state.values.attendance, 7);
  assert.equal(before.state.values.phoenix, 91);
  assert.equal(before.state.values["pixel-phoenix"], 91);
  assert.ok(!before.completed.includes("phoenix"));
  await claim("2027-01-11", "2027-01-11T00:00:00Z");
  await drain();
  const result = await snapshot(owner.user.id);
  assert.equal(result.state.values["hundred-days"], 10);
  assert.ok(result.completed.includes("phoenix"));
  assert.ok(!result.completed.includes("pixel-phoenix"));
  assert.ok(result.completed.includes("saver"));
  const row = await originals(owner);
  assert.equal(row.points, 101);
  assert.equal(row.activities.length, 11);
  assert.equal(row.ledger.length, 11);
});

// Shift the whole test schedule together, keeping the actual PostgreSQL clock
// and the production receiver, row locks and finish transaction.
async function atPosition(raceId: string, ms: number) {
  await oracle.query(`update races set status=case when status='LOCKED' then 'RACING' else status end,
    created_at=created_at-d, betting_ends_at=betting_ends_at-d, attempt_expires_at=attempt_expires_at-d,
    published_at=published_at-d, race_starts_at=race_starts_at-d, race_ends_at=race_ends_at-d,
    finished_at=finished_at-d from (select race_starts_at-now()+$2 * interval '1 millisecond' d from races where id=$1) x
    where id=$1`, [raceId, ms]);
}

test("committed reactions survive response retries and a concurrent finish, including a spectator without bets", async t => {
  const spectator = await player(5);
  const bettor = await player(5);
  const round = await openRound(5400);
  const { raceId } = round;
  await round.bet(bettor, 1, 5);
  await round.publish();
  await atPosition(raceId, 61000);
  const pool = new Pool({ connectionString: url!.href });
  t.after(() => pool.end());
  const sent: CheerEvent[] = [];
  const receiver = () => createCheerReceiver(createCheerStore(() => pool),
    (_, proof) => proof === "seat" ? "public" : undefined, event => sent.push(event));
  const receive = receiver();
  const login = (who: Player) => ({ userId: who.user.id, token: who.session.token });
  const request = { raceId, racerId: "tennis-ball", phrase: "WIN", proof: "seat", requestId: randomUUID() };
  const actor = login(spectator);
  const original = await walletAndEquipment(actor.userId);
  assert.equal((await receive(actor, { ...request, proof: "other" })).status, 403);
  assert.equal((await receive(actor, { ...request, racerId: "missing" })).status, 409);
  assert.equal((await receive({ ...actor, token: "old" }, request)).status, 401);
  await oracle.query(`create function reject_cheer() returns trigger language plpgsql as $$
    begin raise exception 'rollback'; end $$;
    create trigger reject_cheer before insert on achievement_activity for each row execute function reject_cheer()`);
  try {
    assert.equal((await receive(actor, request)).status, 503);
    assert.equal(sent.length, 0);
    assert.equal((await oracle.query("select * from achievement_reaction where user_id=$1", [actor.userId])).rowCount, 0);
  } finally {
    await oracle.query("drop trigger reject_cheer on achievement_activity; drop function reject_cheer()");
  }
  const [one, retry] = await Promise.all([receive(actor, request), receiver()(actor, request)]);
  assert.equal(one.status, 200);
  assert.deepEqual(retry, one);
  assert.equal(sent.length, 1);
  assert.equal((await receiver()(actor, { ...request, requestId: randomUUID() })).status, 429);
  assert.equal((await receive(actor, { ...request, phrase: "BOO" })).status, 409);
  assert.equal((await receive(login(bettor), request)).status, 200);
  async function advanceCooldown() {
    await oracle.query("update achievement_reaction set accepted_at=accepted_at-interval '3 seconds' where user_id=$1",
      [actor.userId]);
  }
  for (let i = 1; i < 9; i++) {
    await advanceCooldown();
    assert.equal((await receive(actor, { ...request, requestId: randomUUID() })).status, 200);
  }
  await advanceCooldown();
  assert.equal(await processSpectatorActivity(first.db), 0);
  assert.equal((await snapshot(actor.userId)).pending.length, 9);
  const blocker = await pool.connect();
  const final = { ...request, phrase: "BOO", requestId: randomUUID() };
  await blocker.query("begin");
  await blocker.query("lock table achievement_activity in share mode");
  const last = receive(actor, final);
  let finishing: Promise<void> | undefined;
  try {
    const deadline = Date.now() + 4000;
    while (!(await blocker.query(`select 1 from pg_locks where not granted
      and relation='achievement_activity'::regclass and mode='RowExclusiveLock'`)).rowCount) {
      assert.ok(Date.now() < deadline, "last reaction did not reach the activity insert");
      await delay(10);
    }
    assert.equal(sent.length, 10);
    finishing = round.finish();
    while (!(await blocker.query(`select 1 from pg_stat_activity where datname=current_database()
      and wait_event_type='Lock' and query like 'update races set created_at=%'`)).rowCount) {
      await blocker.query("select pg_stat_clear_snapshot()");
      assert.ok(Date.now() < deadline, "finish did not wait for the acceptance barrier");
      await delay(10);
    }
  } finally {
    await blocker.query("rollback");
    blocker.release();
    await finishing;
  }
  const receipt = await last;
  assert.equal(receipt.status, 200);
  assert.deepEqual(await receiver()(actor, final), receipt);
  assert.equal((await receive(actor, { ...final, requestId: randomUUID() })).status, 409);
  assert.equal(sent.length, 11);
  assert.deepEqual(await Promise.all([processSpectatorActivity(first.db), processSpectatorActivity(second.db)]), [0, 0]);
  await processPendingAchievements(first.db);
  await drain();
  assert.deepEqual(await receiver()(actor, final), receipt);
  assert.equal(sent.length, 11);
  const { state, completed } = await snapshot(actor.userId);
  assert.equal(state.values["cheer-captain"], 9);
  assert.equal(state.values.loudspeaker, 9);
  assert.equal(state.values.regular, 1);
  assert.equal(state.values["cheer-power"], 1);
  assert.equal(state.values.together, undefined);
  assert.equal((await snapshot(bettor.user.id)).state.values.together, 1);
  assert.deepEqual(completed, ["backfire", "first-boo", "first-cheer", "mood-maker"]);
  assert.deepEqual((await oracle.query(`select kind, count(*)::int as n from achievement_reaction
    where user_id=$1 and processed_at is not null group by kind order by kind`, [actor.userId])).rows,
  [{ kind: "boo", n: 1 }, { kind: "cheer", n: 9 }]);
  assert.equal((await originals(spectator)).activities.length, 11);
  assert.deepEqual(await walletAndEquipment(actor.userId), original);
});

test("first visible race writes one activity immediately across tabs and retries, without viewing intervals", async () => {
  const a = await player(5);
  const b = await player(5);
  const expired = await player(5);
  await oracle.query("update session set expires_at=now()-interval '1 second' where user_id=$1", [expired.user.id]);
  assert.deepEqual((await oracle.query(`select to_regclass('achievement_view') as windows,
    to_regclass('achievement_view_session') as sessions`)).rows, [{ windows: null, sessions: null }]);

  function report(owner: Player, raceId: string, db = first.db, closedAt?: number) {
    return recordViewReport(db, { userId: owner.user.id, token: owner.session.token }, raceId, { closedAt });
  }
  async function views(raceId: string) {
    return (await oracle.query(`select user_id, payload from achievement_activity
      where kind='view' and source_id=$1 order by id`, [raceId])).rows;
  }

  const cancelled = await openRound();
  assert.equal(await report(a, cancelled.raceId), 409);
  await cancelled.cancel();
  assert.equal(await report(a, cancelled.raceId), 409);
  assert.deepEqual(await views(cancelled.raceId), []);

  for (const [ticks, position, duration] of [[480, 0, 8000], [600, 5500, 10000], [5400, 61000, 70000]]) {
    const round = await openRound(ticks);
    const { raceId } = round;
    await round.publish();
    assert.equal(await report(a, raceId), 409);
    await atPosition(raceId, position);
    if (position === 0) {
      // The published start has passed but the runner has yet to flip the status.
      await oracle.query("update races set status='LOCKED' where id=$1", [raceId]);
      assert.equal(raceSnapshot(await readCurrentRace(oracle)).status, "RACING");
    }
    assert.equal(await report(expired, raceId), 401);
    assert.equal(await report(a, raceId, first.db, 0), 409);
    assert.deepEqual(await views(raceId), []);
    assert.deepEqual(await Promise.all([report(a, raceId), report(a, raceId.toUpperCase(), second.db)]), [200, 200]);
    const closedAt = (await oracle.query("select clock_timestamp() as at")).rows[0].at.getTime();
    assert.equal(await report(b, raceId, second.db, closedAt), 200);
    assert.equal(await report(a, raceId), 200);
    assert.deepEqual(await views(raceId), [a, b].map(({ user }) => ({
      user_id: user.id, payload: { event: { type: "view" }, owned: [] },
    })));
    await drain();
    assert.equal(await report(a, raceId), 200);
    await atPosition(raceId, duration);
    assert.equal(await report(a, raceId), 409);
    await round.finish();
    assert.equal(await report(b, raceId), 409);
    assert.equal(await processSpectatorActivity(first.db), 0);
    assert.deepEqual(await views(raceId), [a, b].map(({ user }) => ({ user_id: user.id, payload: null })));
  }
  for (const owner of [a, b]) {
    const { state } = await snapshot(owner.user.id);
    assert.equal(state.values["view-rookie"], 3);
    assert.equal(state.values.ghost, 3);
    assert.equal(state.values.resident, 3);
    assert.equal(state.values.witness, 3);
    assert.deepEqual((await originals(owner)).bets, []);
  }
  assert.equal((await snapshot(expired.user.id)).state, null);
});

test("pending stake lowers current savings and cancellation can restore 100P without a prediction", async () => {
  const owner = await player(90);
  const round = await openRound();
  await round.bet(owner, 1, 10);
  const list: AchievementList = (await apiRequest(owner)).data;
  assert.ok(list.items.some(item => "id" in item && item.id === "saver" && item.current === 80));
  await first.db.transaction(tx => claimDaily(tx, owner, "2027-01-02", async () => new Date("2027-01-02T00:00:00Z")));
  await drain();
  await round.cancel();
  await drain();
  assert.ok((await snapshot(owner.user.id)).completed.includes("saver"));
  assert.equal((await originals(owner)).bet_wins, 0);
});

async function goldenRound(t: TestContext, points: number) {
  const round = await openRound(5400);
  await round.publish();
  const { raceId } = round;
  await atPosition(raceId, 1000);
  const pool = new Pool({ connectionString: url!.href });
  t.after(() => pool.end());
  const sent: CheerEvent[] = [];
  const origin = "http://localhost:3000";
  process.env.BETTER_AUTH_URL = origin;
  const scopeOf = (actor: Player) => createHash("sha256").update("wallet:" + actor.session.token).digest("base64url");
  const actor = await player(points);
  const login = { userId: actor.user.id, token: actor.session.token };
  const audience = createAudience(() => 0, async () => [{ ...login, avatar: "default", title: null, remainingMs: 60000 }]);
  const home = audience.join(null, async () => login);
  const tabs = [1, 2].map(() => audience.join(null, async () => login, Date.now()));
  await Promise.all(tabs.map(tab => audience.viewProof(login, tab.proof)));
  await audience.refresh();
  assert.equal(audience.count, 1);
  assert.ok(home.key && tabs.every(tab => tab.key === home.key));
  assert.equal(new Set([home, ...tabs].map(tab => tab.proof)).size, 3);
  assert.equal(audience.audienceKey(login, home.proof), undefined);
  assert.ok(tabs.every(tab => audience.audienceKey(login, tab.proof) === home.key));
  const action = (actor: Player) => ({
    raceId, racerId: "tennis-ball", requestId: randomUUID(), phrase: "PUSH", proof: tabs[0].proof,
    golden: true, expectedPrice: 10, scope: scopeOf(actor),
  });
  async function post(actor: Player, body: unknown, query = false, scope = scopeOf(actor)) {
    const session = async () => actor;
    const request = new Request(origin + "/api/races/cheers" + (query ? "/status" : ""), {
      method: "POST", headers: { origin, "content-type": "application/json", "x-wallet-scope": scope },
      body: JSON.stringify(body),
    });
    // No in-memory receipt or cooldown is shared across receivers.
    const cheer = createCheerReceiver(createCheerStore(() => pool), audience.audienceKey, event => sent.push(event));
    const response = query
      ? await cheerStatusRequest(request, { session, database: () => first.db })
      : await cheersRequest(request, { session, cheer });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return { status: response.status, data: await response.json() };
  }
  function status(actor: Player, request: ReturnType<typeof action>) {
    const { requestId, racerId, phrase, scope } = request;
    return post(actor, { raceId, scope, requestId, racerId, phrase }, true);
  }
  async function reactions(actor: Player) {
    return (await oracle.query(`select request_id, race_id, racer_id, golden, kind, phrase, accepted_at
      from achievement_reaction where user_id=$1 order by accepted_at`, [actor.user.id])).rows;
  }
  return { round, actor, home, tabs, action, post, status, sent, reactions };
}

test("golden cheer serializes two tabs, keeps private confirmation across finish and publishes one public snapshot", async t => {
  const { round, actor, home, tabs, action, post, status, sent, reactions } = await goldenRound(t, 10);
  const id = actor.user.id;
  const other = await player(30);
  const first = action(actor);
  const { raceId, racerId, phrase, scope } = first;
  await oracle.query("insert into collection_equipment(user_id,avatar,title) values($1,'avatar-cap','title-first-cheer')", [id]);
  await oracle.query("insert into collection_ownership(user_id,item_id) values($1,'title-first-cheer')", [id]);
  assert.deepEqual(await post(actor, { raceId, scope }, true),
    { status: 200, data: { goldenUsed: false, retryAtMs: 0, requestStatus: null } });
  assert.equal((await post(actor, { raceId, scope, requestId: first.requestId }, true)).status, 400);
  assert.equal((await status(actor, first)).data.requestStatus, "missing");
  assert.equal((await post(actor, { ...first, proof: home.proof })).status, 403);
  assert.equal((await post(actor, { ...first, racerId: "absent" })).status, 409);
  assert.equal((await post(actor, { ...first, phrase: "BOO" })).status, 400);
  assert.equal((await post(actor, { ...first, expectedPrice: 11 })).data.code, "PRICE_CHANGED");
  const revoked = { ...actor, session: { ...actor.session, token: randomUUID() } };
  const expired = action(revoked);
  assert.equal((await post(revoked, expired)).status, 401);
  assert.equal((await status(revoked, expired)).status, 401);
  assert.deepEqual(await reactions(actor), []);
  assert.equal(sent.length, 0);
  const second = { ...action(actor), proof: tabs[1].proof };
  const results = await Promise.all([post(actor, first), post(actor, second)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429]);
  const index = results.findIndex(r => r.status === 200);
  const winner = [first, second][index];
  const { requestId } = winner;
  const receipt = results[index];
  const { retryAtMs } = receipt.data;
  const accepted = new Date(retryAtMs - 3000);
  assert.deepEqual(await reactions(actor), [
    { request_id: requestId, race_id: raceId, racer_id: racerId, golden: true, kind: "cheer", phrase, accepted_at: accepted },
  ]);
  const saved = await originals(actor);
  assert.equal(saved.points, 0);
  assert.equal(saved.ledger.length, 1);
  const [entry] = saved.ledger;
  assert.deepEqual([entry.type, entry.amount, entry.balance_after, entry.reference_id], ["GOLDEN_CHEER", -10, 0, raceId]);
  assert.equal(saved.activities.length, 1);
  assert.equal(saved.activities[0].source_id, requestId);
  assert.deepEqual(saved.activities[0].payload.event, { type: "reaction", kind: "cheer", raceId, golden: true });
  const { rows: [{ nickname }] } = await oracle.query("select nickname from player_profile where user_id=$1", [id]);
  assert.deepEqual(sent, [{
    raceId, racerId, phrase, golden: true, senderKey: tabs[index].key, nickname,
    avatar: "avatar-cap", title: "title-first-cheer", sequence: 1, serverTime: accepted.toISOString(),
    publicId: createHash("sha256").update(requestId).digest("hex"),
  }]);
  assert.deepEqual(await status(actor, winner), { status: 200, data: { goldenUsed: true, retryAtMs, requestStatus: "accepted" } });
  const conflict = { ...winner, phrase: "WIN" };
  assert.equal((await status(actor, conflict)).data.requestStatus, "conflict");
  assert.equal((await post(actor, conflict)).data.code, "KEY_CONFLICT");
  assert.equal((await post(actor, { raceId, racerId, requestId, phrase, proof: tabs[1].proof })).data.code, "KEY_CONFLICT");
  assert.equal((await status(other, winner)).status, 403);
  assert.equal((await post(other, winner, false, scope)).status, 403);
  assert.equal((await post(other, { ...winner, proof: tabs[1].proof })).data.code, "SESSION_CHANGED");
  assert.equal((await originals(other)).points, 30);
  assert.deepEqual(await reactions(other), []);
  assert.deepEqual(await originals(actor), saved);
  await oracle.query("update achievement_reaction set accepted_at=accepted_at-interval '3 seconds' where user_id=$1", [id]);
  assert.equal((await post(actor, action(actor))).data.code, "GOLDEN_ALREADY_USED");
  assert.equal((await status(actor, winner)).data.retryAtMs, retryAtMs - 3000);
  await oracle.query("update achievement_reaction set accepted_at=$1 where user_id=$2", [accepted, id]);
  await round.finish();
  assert.equal((await post(actor, action(actor))).data.code, "CHEERING_CLOSED");
  assert.equal((await status(actor, winner)).data.requestStatus, "accepted");
  assert.deepEqual(await post(actor, { ...winner, proof: "closed" }), receipt);
  assert.equal(sent.length, 1);
  assert.deepEqual(await originals(actor), saved);

  // The result frame can win the race against the post-commit broadcast.
  const feed = createRaceFeed(() => readCurrentRace(oracle));
  const subscribe = async () => {
    const request = new Request("http://localhost/api/races/events", { signal: AbortSignal.timeout(3000) });
    const reader = (await feed.events(request)).body!.getReader();
    t.after(() => reader.cancel());
    const opening = new TextDecoder().decode((await reader.read()).value);
    assert.match(opening, /"status":"RESULT"/);
    assert.doesNotMatch(opening, /event: cheer/);
    return reader;
  };
  const reader = await subscribe();
  feed.broadcastCheer(sent[0]);
  const frame = new TextDecoder().decode((await reader.read()).value);
  assert.equal(frame, "event: cheer\ndata: " + JSON.stringify(sent[0]) + "\n\n");
  await subscribe();
  await reader.cancel();
});

test("golden and free requests compete under one lock, 9P is rejected without a cooldown", async t => {
  const { round, actor, tabs, action, post, status, sent, reactions } = await goldenRound(t, 9);
  const request = action(actor);
  const { raceId, racerId } = request;
  const original = await originals(actor);
  assert.equal((await post(actor, request)).data.code, "INSUFFICIENT_POINTS");
  assert.deepEqual(await originals(actor), original);
  assert.deepEqual(await reactions(actor), []);
  assert.deepEqual((await status(actor, request)).data, { requestStatus: "missing", goldenUsed: false, retryAtMs: 0 });
  assert.equal(sent.length, 0);
  await oracle.query('update "user" set points=30 where id=$1', [actor.user.id]);
  const free = { raceId, racerId, proof: tabs[1].proof, requestId: randomUUID(), phrase: "BOO" };
  const results = await Promise.all([post(actor, request), post(actor, free)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429]);
  const paid = results[0].status === 200;
  const saved = await originals(actor);
  assert.equal(saved.points, paid ? 20 : 30);
  assert.equal(saved.ledger.length, paid ? 1 : 0);
  assert.equal(saved.activities.length, 1);
  assert.equal(sent.length, 1);
  assert.deepEqual((await reactions(actor)).map(r => r.request_id), [paid ? request.requestId : free.requestId]);
  assert.equal((await status(actor, request)).data.retryAtMs, results[0].data.retryAtMs);
  await round.finish();
});

for (const [table, timing] of [
  ['"user"', "after update of points"], ["point_ledger", "after insert"], ["achievement_activity", "before insert"],
]) {
  test("golden transaction rolls back at " + table + " and same-key retries commit once", async t => {
    const { round, actor, tabs, action, post, status, sent, reactions } = await goldenRound(t, 30);
    const request = action(actor);
    const { raceId, racerId } = request;
    const free = { raceId, racerId, proof: tabs[1].proof, requestId: randomUUID(), phrase: "WIN" };
    assert.equal((await post(actor, free)).status, 200);
    await oracle.query("update achievement_reaction set accepted_at=accepted_at-interval '4 seconds' where user_id=$1",
      [actor.user.id]);
    const original = await originals(actor);
    const previous = await reactions(actor);
    const before = await status(actor, request);
    assert.equal(before.data.retryAtMs, previous[0].accepted_at.getTime() + 3000);
    assert.equal((await post(actor, { ...request, requestId: free.requestId })).data.code, "KEY_CONFLICT");
    sent.length = 0;
    await oracle.query(`create function fail_golden() returns trigger language plpgsql as $$
      begin raise exception 'rollback'; end $$;
      create trigger fail_golden ${timing} on ${table} for each row execute function fail_golden()`);
    try {
      assert.deepEqual(await post(actor, request), { status: 503, data: { code: "CHEER_UNAVAILABLE" } });
      assert.deepEqual(await originals(actor), original);
      assert.deepEqual(await reactions(actor), previous);
      assert.deepEqual(await status(actor, request), before);
      assert.equal(sent.length, 0);
    } finally {
      await oracle.query(`drop trigger fail_golden on ${table}; drop function fail_golden()`);
    }
    const [a, b] = await Promise.all([post(actor, request), post(actor, request)]);
    assert.equal(a.status, 200);
    assert.deepEqual(b, a);
    assert.equal(sent.length, 1);
    const committed = await originals(actor);
    assert.equal(committed.points, 20);
    assert.equal(committed.ledger.length, 1);
    assert.equal(committed.activities.length, 2);
    assert.equal((await reactions(actor)).length, 2);
    await round.finish();
  });
}

test("히든 해제는 대표·알림만 제거하고 재장착과 이후 조건을 충족한 경기의 최초 일시를 보존한다", async t => {
  const operator = await player(0);
  const prior = process.env.ADMIN_EMAILS;
  t.after(() => {
    if (prior === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prior;
  });
  process.env.ADMIN_EMAILS = operator.user.id + "@example.invalid";
  await oracle.query(`update "user" set role='admin',email_verified=true where id=$1`, [operator.user.id]);
  const login = { user: operator.user, session: { ...operator.session, id: operator.user.id } };
  const owner = await player(50), targetId = owner.user.id;
  const toggle = (achievementId: string, enabled: boolean) => changeAdminAchievement(first.db, login, {
    targetId, requestId: randomUUID(), reason: "히든 확인", achievementId, enabled, expectedEnabled: !enabled,
  });
  const win = prediction(3);
  win.entries[0].finalRank = 1;
  win.entries[1].finalRank = 2;
  const date = new Date("2025-11-30T14:59:59.999Z");
  const record = (key: string, at?: Date, event = win) => first.db.transaction(tx =>
    recordAchievementActivity(tx, targetId, key, event, at));
  await record("first", date);
  await drain();
  await toggle("secret", true);
  const outfit = { avatar: "avatar-rainbow-duck", title: "title-egg-rock" };
  const granted: AchievementList = (await apiRequest(owner)).data;
  assert.ok(granted.items.some(item => "id" in item && item.id === "collector" && item.current === 5));
  const { scope } = granted;
  const equip = async (itemId: string) => {
    assert.equal((await apiRequest(owner, scope, { action: "equip", itemId }, true)).status, 200);
  };
  await equip(outfit.avatar);
  await equip(outfit.title);
  await drain();
  const ids = ["secret", "intuition", "egg-rock"];
  assert.equal((await apiRequest(owner, scope, { action: "feature", ids })).status, 200);
  const original = await originals(owner);
  await toggle("secret", false);
  const off = await toggle("egg-rock", false);
  const disabled = await snapshot(targetId);
  assert.deepEqual(disabled.completed, ["full-set", "intuition"]);
  assert.deepEqual(disabled.alerts, disabled.completed);
  const list: AchievementList = (await apiRequest(owner)).data;
  assert.deepEqual(list.featured, ["intuition"]);
  assert.equal(list.categories.hidden.completed, 0);
  assert.ok(list.items.some(item => "id" in item && item.id === "arcade" && item.current === 2));
  assert.equal((await apiRequest(owner, scope, { action: "feature", ids })).status, 400);
  assert.deepEqual(await originals(owner), original);
  const locker = async () => (await apiRequest(owner, scope, undefined, true)).data;
  assert.deepEqual((await locker()).equipped, outfit);
  const profile = await profileRequest(new Request("http://localhost:3000/api/profile"), {
    session: async () => owner, database: () => first.db,
  });
  assert.equal(profile.status, 200);
  const { avatar, title } = (await profile.json()).publicProfile;
  assert.deepEqual({ avatar, title }, outfit);
  await equip("default");
  await apiRequest(owner, scope, { action: "clearTitle" }, true);
  assert.deepEqual((await locker()).equipped, { avatar: "default", title: null });
  await equip(outfit.avatar);
  await equip(outfit.title);
  assert.deepEqual((await locker()).equipped, outfit);
  await drain();

  assert.equal(await record("first"), false);
  // Even a newly delivered source with a pre-OFF occurrence is not a new win.
  await record("late", new Date(Date.parse(off.occurredAt) - 1000));
  await record("loss", undefined, prediction(5));
  await drain();
  assert.deepEqual((await snapshot(targetId)).completed, disabled.completed);
  const next = new Date(Date.parse(off.occurredAt) + 1000);
  assert.equal(await record("next", next), true);
  assert.equal(await record("next", next), false);
  await drain();
  const restored = await snapshot(targetId);
  assert.deepEqual(restored.completed, ["egg-rock", "full-set", "intuition"]);
  assert.deepEqual(restored.alerts, restored.completed);
  assert.deepEqual((await originals(owner)).owned, original.owned);
  assert.deepEqual((await locker()).equipped, outfit);
  const current: AchievementList = (await apiRequest(owner)).data;
  assert.deepEqual(current.featured, ["intuition"]);
  assert.ok(current.items.some(item => "id" in item && item.id === "egg-rock" && item.completedAt === date.toISOString()));
  const transitions = await oracle.query(`select enabled,occurred_at from achievement_transition
    where user_id=$1 and achievement_id='egg-rock' order by id`, [targetId]);
  assert.deepEqual(transitions.rows, [
    { enabled: true, occurred_at: date }, { enabled: false, occurred_at: new Date(off.occurredAt) },
    { enabled: true, occurred_at: next },
  ]);
  const other = await player(50);
  await oracle.query("insert into collection_ownership(user_id,item_id) values($1,$2)", [other.user.id, outfit.avatar]);
  const otherScope = (await apiRequest(other)).data.scope;
  assert.ok(!(await apiRequest(other, otherScope, undefined, true)).data.owned.includes(outfit.avatar));
  assert.equal((await apiRequest(other, otherScope, { action: "equip", itemId: outfit.avatar }, true)).status, 400);
});

test("연장 9초 경계에서 편성 배속과 우승 적중을 보존하고 관전 70초 뒤에도 응원할 수 있다", async t => {
  const pool = new Pool({ connectionString: url!.href });
  t.after(() => pool.end());
  for (const [rate, tick, qualifies] of [
    [2, 4679, false], [2, 4680, true], [2, 4681, true], [2, 10800, true],
    [3, 4680, false], [3, 5219, false], [3, 5220, true], [3, 5221, true],
  ] as const) {
    const winner = await player(10);
    const second = await player(10);
    const round = await openRound(tick, rate);
    await round.bet(winner, 1, 10);
    await round.bet(second, 2, 10);
    await round.publish();
    if (tick === 10800) {
      await atPosition(round.raceId, 100_000);
      const receive = createCheerReceiver(createCheerStore(() => pool), () => "seat", () => {});
      const response = await receive({ userId: winner.user.id, token: winner.session.token }, {
        raceId: round.raceId, racerId: "tennis-ball", phrase: "WIN", proof: "seat", requestId: randomUUID(),
      });
      assert.equal(response.status, 200);
      const { rows: [reaction] } = await oracle.query(
        "select viewing_ms from achievement_reaction where user_id=$1", [winner.user.id]);
      assert.ok(reaction.viewing_ms >= 100_000 && reaction.viewing_ms < 120_000);
    }
    await round.finish();
    assert.equal(await settlePending(first.db), 0);
    const { rows } = await oracle.query(`select version, payload->'event'->'endTick' as tick,
      payload->'event'->'overtimePlaybackRate' as rate from achievement_activity
      where user_id=$1 and kind='settlement'`, [winner.user.id]);
    assert.deepEqual(rows, [{ version: 6, tick, rate }]);
    await drain();
    const result = await snapshot(winner.user.id);
    assert.equal(result.completed.includes("newton-limit"), qualifies);
    assert.equal(result.owned.includes("title-newton-limit"), qualifies);
    assert.equal(result.alerts.includes("newton-limit"), qualifies);
    await drain();
    assert.deepEqual(await snapshot(winner.user.id), result);
    assert.equal((await snapshot(second.user.id)).completed.includes("newton-limit"), false);
    assert.equal((await originals(winner)).points, 30);
    assert.equal((await originals(second)).points, 20);
  }
});

test("이전 정산 활동은 5,400틱 기준을 유지하고 재적중해도 기존 보상과 알림을 바꾸지 않는다", async () => {
  const owner = await player(10);
  const id = owner.user.id;
  const legacyWin = async (endTick: number) => {
    const event = { ...prediction(3), entryId: "winner", endTick };
    await oracle.query(`insert into achievement_activity(user_id,kind,source_id,version,payload)
      values($1,'settlement',$2,4,jsonb_build_object('event',$3::jsonb - 'overtimePlaybackRate','owned','[]'::jsonb))`,
    [id, String(endTick), event]);
    await drain();
  };
  await legacyWin(5399);
  assert.ok(!(await snapshot(id)).completed.includes("newton-limit"));
  await legacyWin(5400);
  assert.ok((await snapshot(id)).completed.includes("newton-limit"));
  await updateCollection(first.db, owner, { action: "equip", itemId: "title-newton-limit" });
  await drain();
  await oracle.query("update achievement_progress set version=4 where user_id=$1", [id]);
  await oracle.query("update achievement_completion set version=4 where user_id=$1", [id]);
  const records = async () => (await oracle.query(`
    select to_json(c) as completion, to_json(f) as first, to_json(n) as notification,
      to_json(o) as ownership, to_json(e) as equipment
    from achievement_completion c
    join achievement_first_completion f using(user_id,achievement_id)
    join achievement_notification n using(user_id,achievement_id)
    join collection_ownership o on o.user_id=c.user_id and o.item_id='title-newton-limit'
    join collection_equipment e on e.user_id=c.user_id and e.title=o.item_id
    where c.user_id=$1 and c.achievement_id='newton-limit'`, [id])).rows;
  const before = await records();
  assert.equal(before.length, 1);
  const round = await openRound(4680, 2);
  await round.bet(owner, 1, 10);
  await round.publish();
  await round.finish();
  await drain();
  await drain();
  assert.equal((await originals(owner)).points, 30);
  assert.deepEqual(await records(), before);
});

test("ALL OUT preserves results and retries the entire refund after failures at either credit or activity", async () => {
  const owner = await player(50);
  const peer = await player(15);
  const round = await openRound(4680, 2, true);
  const { raceId } = round;
  await oracle.query('update "user" set bet_wins=7,bet_losses=3,current_streak=2,max_win_streak=4 where id=$1', [owner.user.id]);
  await round.bet(owner, 1, 5);
  await seedLegacyReceipt(oracle, owner, raceId, 10);
  await round.bet(peer, 5, 5);
  await seedLegacyReceipt(oracle, peer, round.raceId, 10, true);
  const before = await originals(owner);
  assert.equal(before.points, 35);
  assert.equal(before.reserved_payout, 45);
  const totals = () => oracle.query("select id,total_races,total_wins from racers order by id").then(r => r.rows);
  const prior = await totals();
  await round.publish();
  await round.finish();
  assert.deepEqual(await totals(), prior);
  const pending = (await readBets(first.db, owner)).currentBet;
  assert.equal(pending?.resultReason, "ALL_OUT");
  assert.equal(pending.status, "PENDING");
  assert.equal(pending.payout, null);
  assert.ok(!("finalRank" in pending));
  const { rows: [result] } = await oracle.query(`select status, winner_racer_id, result_reason,
    (select count(final_rank)::int from race_entries where race_id=r.id) as ranks from races r where id=$1`, [raceId]);
  assert.deepEqual(result, { status: "FINISHED", winner_racer_id: null, result_reason: "ALL_OUT", ranks: 0 });
  for (const table of ["point_ledger", "achievement_activity"]) {
    await oracle.query(`create function reject_refund() returns trigger language plpgsql as $$
      begin raise exception 'forced refund failure'; end $$;
      create trigger reject_refund before insert on ${table}
      for each row when (new.user_id='${owner.user.id}') execute function reject_refund()`);
    try {
      assert.equal(await settlePending(first.db), 1);
      assert.deepEqual(await originals(owner), before);
      assert.equal((await originals(peer)).points, 15);
    } finally {
      await oracle.query(`drop trigger reject_refund on ${table}; drop function reject_refund()`);
    }
  }
  assert.deepEqual(await Promise.all([settlePending(first.db), settlePending(second.db)]), [0, 0]);
  assert.equal(await settlePending(first.db), 0);
  for (const actor of [owner, peer]) {
    const row = await originals(actor);
    assert.equal(row.points, actor === owner ? 50 : 15);
    assert.equal(row.reserved_payout, 0);
    assert.deepEqual([row.bet_wins, row.bet_losses, row.current_streak, row.max_win_streak],
      actor === owner ? [7, 3, 2, 4] : [0, 0, 0, 0]);
    assert.equal(row.bets[0].status, "REFUNDED");
    const history = (await readBets(second.db, actor)).history[0];
    assert.equal(history.resultReason, "ALL_OUT");
    assert.equal(history.net, 0);
    assert.equal(history.payout, 15);
    assert.ok(!("finalRank" in history));
    assert.equal(row.ledger.length, 3);
    const credit = row.ledger[2];
    assert.deepEqual([credit.type, credit.amount, credit.reference_id], ["REFUND", 15, row.bets[0].id]);
    assert.equal(row.activities.length, 1);
    assert.deepEqual(row.activities[0].payload.event, {
      type: "refund", balanceAfter: row.points, allOut: { raceId, amount: 15, allIn: actor === peer },
    });
  }
  await drain();
  for (const actor of [owner, peer]) {
    const result = await snapshot(actor.user.id);
    assert.deepEqual(result.completed, actor === owner ? ["close-call"] : ["close-call", "divine-aid"]);
    assert.deepEqual(result.alerts, result.completed);
  }
});

test("ALL OUT matches view keys in either order, keeps awards private and never replays a revoked grant", async t => {
  const viewer = await player(10), plain = await player(10), both = await player(15), late = await player(10);
  const operator = await player(0);
  const prior = process.env.ADMIN_EMAILS;
  t.after(() => {
    if (prior === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = prior;
  });
  process.env.ADMIN_EMAILS = operator.user.id + "@example.invalid";
  await oracle.query(`update "user" set role='admin',email_verified=true where id=$1`, [operator.user.id]);
  const login = { user: operator.user, session: { ...operator.session, id: operator.user.id } };
  const round = await openRound(4680, 2, true);
  await round.bet(plain, 1, 10); // zero points without an ALL-IN receipt
  await round.bet(both, 5, 5);
  await seedLegacyReceipt(oracle, both, round.raceId, 10, true);
  await round.publish();
  await atPosition(round.raceId, 1000);
  for (const owner of [viewer, both]) {
    assert.equal(await recordViewReport(first.db, {
      userId: owner.user.id, token: owner.session.token,
    }, round.raceId, {}), 200);
  }
  const sweep = async () => {
    assert.deepEqual(await Promise.all([processSpectatorActivity(first.db), processSpectatorActivity(second.db)]), [0, 0]);
    await drain();
  };
  await sweep();
  assert.equal((await originals(viewer)).activities[0].payload, null);
  const locked = (await apiRequest(both)).data;
  assert.deepEqual(locked.categories.hidden, { completed: 0, total: 13 });
  const privateIds = ["title-empty-track", "avatar-winged-ghost", "title-divine-aid"];
  const catalog = async () => (await apiRequest(both, locked.scope, undefined, true)).data;
  const inventory = await catalog();
  for (const clue of [...privateIds, "아무도 없었다", "천사 유령", "신의 가호", "art-e91c43"]) {
    assert.ok(!JSON.stringify([locked, inventory]).includes(clue));
  }
  await round.finish();
  await sweep();
  // A previously accepted view may become visible to the worker after its first pass.
  await first.db.transaction(tx => recordAchievementActivity(tx, late.user.id, round.raceId, { type: "view" }));
  await sweep();
  for (const owner of [viewer, late]) {
    const row = await snapshot(owner.user.id);
    assert.deepEqual(row.completed, ["empty-track"]);
    assert.equal(row.state.values.witness, 1);
    assert.deepEqual(row.alerts, row.completed);
  }
  assert.deepEqual((await snapshot(plain.user.id)).completed, ["close-call"]);
  const targetId = both.user.id;
  const result = await snapshot(targetId);
  assert.deepEqual(result.completed, ["close-call", "divine-aid", "empty-track"]);
  assert.deepEqual(result.alerts, result.completed);
  assert.deepEqual(result.owned, [...privateIds].sort());
  assert.equal(result.state.values.witness, 1);
  assert.deepEqual((await apiRequest(both)).data.categories.hidden, { completed: 3, total: 13 });
  // Same-millisecond grants are ordered by notification UUID, not catalog order.
  const { rows } = await oracle.query(`select achievement_id from achievement_notification
    where user_id=$1 order by created_at,id`, [targetId]);
  await checkNotifications(both, locked.scope, rows.map(({ achievement_id }) =>
    achievement_id === "close-call" ? "avatar-winged-ghost" : "title-" + achievement_id));
  assert.deepEqual((await catalog()).equipped, { avatar: "default", title: null });
  for (const itemId of privateIds) {
    assert.equal((await apiRequest(both, locked.scope, { action: "equip", itemId }, true)).status, 200);
  }
  await sweep();
  const original = await originals(both);
  for (const achievementId of result.completed) {
    await changeAdminAchievement(first.db, login, {
      targetId, requestId: randomUUID(), reason: "무효 확인", achievementId, enabled: false, expectedEnabled: true,
    });
  }
  const cancelled = await openRound();
  await cancelled.allIn(both, 1, 15);
  await cancelled.cancel();
  await sweep();
  await sweep();
  const after = await snapshot(targetId);
  assert.deepEqual(after.completed, ["full-set"]);
  assert.deepEqual(after.alerts, ["full-set"]);
  assert.deepEqual((await originals(both)).owned, original.owned);
  assert.deepEqual((await catalog()).equipped, { avatar: privateIds[1], title: privateIds[2] });
});

test("pending and consumed v5 returns recover from the same bet, credit and receipts only once", async () => {
  const pending = await player(15), processed = await player(10);
  const round = await openRound(600, 2, true);
  await round.bet(pending, 1, 5);
  await seedLegacyReceipt(oracle, pending, round.raceId, 10, true);
  await round.bet(processed, 2, 10);
  await round.publish();
  await round.finish();
  assert.equal(await settlePending(first.db), 0);
  await oracle.query(`update achievement_activity set version=5 where kind='refund' and user_id in ($1,$2)`,
    [pending.user.id, processed.user.id]);
  await oracle.query(`update achievement_activity set payload=null,processed_at=now()
    where kind='refund' and user_id=$1`, [processed.user.id]);
  const wallets = () => Promise.all([pending, processed].map(async owner => {
    const { points, reserved_payout, ledger, bets, equipment } = await originals(owner);
    return { points, reserved_payout, ledger, bets, equipment };
  }));
  const before = await wallets();
  for (let n = 0; n < 2; n++) {
    assert.equal(await processSpectatorActivity(second.db), 0);
    await drain();
  }
  for (const owner of [pending, processed]) {
    const row = await snapshot(owner.user.id);
    assert.deepEqual(row.completed, owner === pending ? ["close-call", "divine-aid"] : ["close-call"]);
    assert.deepEqual(row.alerts, row.completed);
    assert.deepEqual((await originals(owner)).activities.map((a: { kind: string }) => a.kind), ["refund", "all-out-refund"]);
  }
  assert.deepEqual(await wallets(), before);
});
