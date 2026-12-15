import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/node-postgres";
import { require as load } from "tsx/cjs/api";

const schema = load("../../src/shared/db/schema.ts", import.meta.url);
const { getTrackSettings, resolveTrackSettings } = load("../../src/shared/replay/track.ts", import.meta.url);
const { settleBet } = load("../../src/entities/betting/rules.ts", import.meta.url);
const lanes = ["cola-can", "blue-duct-tape", "instant-noodle-cup", "watermelon",
  "tennis-ball", "egg", "brick", "milk-carton"];

// Set the simulation input before any bet or viewer. Leave publication,
// ranking, result timestamps and settlement entirely to the real runner.
export async function seedRound({ db }, raceId) {
  const { rows: [round] } = await db.query("select track_config from races where id=$1", [raceId]);
  resolveTrackSettings(round.track_config.preset, round.track_config);
  const revision = round.track_config.version === undefined ? "legacy" : "current";
  await db.query("update races set seed=1,track_condition='STANDARD',track_config=$2 where id=$1",
    [raceId, getTrackSettings("STANDARD", revision)]);
  await db.query("delete from race_entries where race_id=$1", [raceId]);
  await db.query(`insert into race_entries(race_id,racer_id,lane_index,collider_data,snapshot)
    select $1,id,array_position($2::text[],id)-1,collider_data,jsonb_build_object(
      'name',name,'archetype',archetype,'glbUrl',glb_url,'thumbnailUrl',thumbnail_url,'mass',mass,
      'friction',friction,'restitution',restitution,'rollingScore',rolling_score,'stabilityScore',stability_score,'tags',tags)
    from racers where id=any($2)`, [raceId, lanes]);
  const { rows: [cup] } = await db.query("select glb_url from racers where id='instant-noodle-cup'");
  const fixture = fixtures.get(revision + cup.glb_url);
  assert.ok(fixture, "Unregistered fixture");
  return fixture;
}

// STANDARD / seed 1. Independent lane order from raw exit ticks and last valid progress.
// A surviving body precedes exits. Break equal ticks by progress, then seeded priority.
const fixtures = new Map([
  ["legacy/racers/base/instant-noodle-cup.glb", {
    ranks: [3, 4, 5, 6, 8, 7, 2, 1], payouts: [15, 10, 0, 0, 0, 0, 20, 30], overtime: false,
  }],
  ["legacy/racers/arcade-v2/instant-noodle-cup.glb", {
    ranks: [8, 3, 6, 4, 7, 5, 2, 1], payouts: [0, 15, 0, 10, 0, 0, 20, 30], overtime: false,
  }],
  ["current/racers/arcade-v2/instant-noodle-cup.glb", {
    ranks: [5, 8, 7, 3, 4, 2, 1, 6], payouts: [0, 0, 0, 15, 10, 20, 30, 0], overtime: true,
  }],
]);

export function fixtureWinner(fixture) {
  return lanes[fixture.ranks.indexOf(1)];
}

const expected = ({ ranks, overtime }) => [
  // player, rank, stake, status, payout, golden, golden refund, final points, completions
  ["A", 1, 5, "WON", 15, -10, 0, 50,
    ["bulldozer", "first-cheer", "intuition", ...(overtime ? ["overtime"] : []), "underdog"]],
  ["B", ranks[2], 10, "LOST", 0, 0, 0, 40, []],
  ["C", null, 10, "REFUNDED", 10, 0, 0, 50, []],
];

export async function accounts(lab) {
  const auth = betterAuth({
    baseURL: lab.proxy, secret: lab.secret, plugins: [testUtils()],
    database: drizzleAdapter(drizzle(lab.db, { schema }), { provider: "pg" }),
  });
  const { test } = await auth.$context;
  const players = {};
  for (const id of ["A", "B", "C", "Board"]) {
    await lab.db.query('insert into "user"(id,name,email,points) values($1,$1,$2,50)', [id, id + "@example.invalid"]);
    await lab.db.query("insert into player_profile(user_id,nickname) values($1,$2)", [id, "응원" + id]);
    const { cookies, headers } = await test.login({ userId: id });
    const cookie = headers.get("cookie");
    const get = await fetch(lab.proxy + "/api/bets", { headers });
    assert.equal(get.status, 200, "synthetic login");
    const { scope } = await get.json();
    async function post(path, data, status) {
      const response = await fetch(lab.proxy + path, { method: "POST",
        headers: { origin: lab.proxy, cookie, "content-type": "application/json", "x-wallet-scope": scope },
        body: JSON.stringify(data), redirect: "error" });
      const body = await response.json();
      assert.equal(response.status, status, path + " " + body.code);
      return body;
    }
    players[id] = {
      cookie, cookies, scope, requests: [],
      async bet(raceId, racerId, amount, closed = false) {
        const body = { requestId: randomUUID(), raceId, racerId, amount };
        const result = await post("/api/bets", body, closed ? 409 : 200);
        if (closed) return assert.equal(result.code, "BETTING_CLOSED");
        this.requests.push(body.requestId);
      },
      async cheer(raceId, racerId, feed, cancelled = false) {
        const requestId = randomUUID();
        const result = await post("/api/races/cheers", {
          requestId, raceId, racerId, scope, golden: true, phrase: "WIN", expectedPrice: 10,
          proof: feed.latest("audience-self").proof,
        }, cancelled ? 409 : 200);
        if (cancelled) assert.equal(result.code, "CHEERING_CLOSED");
        else await feed.wait("cheer", cheer => cheer.golden && cheer.raceId === raceId);
        return requestId;
      },
    };
  }
  return players;
}

export async function verifyBalances({ rows }, { A, B, C }, race, cheer, fixture) {
  const results = await rows("select racer_id,final_rank from race_entries where race_id=$1 order by lane_index", [race]);
  assert.deepEqual(results, lanes.map((id, i) => [id, fixture.ranks[i]]));
  assert.deepEqual(results.map(([, rank]) => settleBet(10, rank).payout), fixture.payouts);
  const actual = await rows(`select u.id,e.final_rank,b.amount,b.status,b.payout,
      coalesce((select sum(amount)::int from point_ledger where user_id=u.id and type='GOLDEN_CHEER'),0),
      coalesce((select sum(amount)::int from point_ledger where user_id=u.id and type='GOLDEN_CHEER_REFUND'),0),u.points,
      array(select achievement_id from achievement_completion where user_id=u.id order by achievement_id),
      u.reserved_payout,b.settled_at is not null
    from "user" u full join bets b on u.id=b.user_id left join race_entries e on e.id=b.entry_id
    where u.id is distinct from 'Board' order by u.id`);
  assert.deepEqual(actual, expected(fixture).map(row => [...row, 0, true]));
  const [[win], [loss], [refund]] = await rows("select id from bets order by user_id");
  assert.deepEqual(await rows("select user_id,type,reference_id,amount,balance_after from point_ledger order by user_id,id"), [
    ...A.requests.map((id, i) => ["A", "BET", id, -1, 49 - i]),
    ["A", "GOLDEN_CHEER", race, -10, 35], ["A", "PAYOUT", win, 15, 50],
    ["B", "BET", B.requests[0], -10, 40], ["C", "BET", C.requests[0], -10, 40], ["C", "REFUND", refund, 10, 50],
  ]);
  assert.deepEqual(await rows(`select user_id,kind,source_id,processed_at is not null from achievement_activity
    where kind in ('reaction','reaction-result','settlement','refund') order by user_id,kind`), [
    ["A", "reaction", cheer, true], ["A", "reaction-result", race, true], ["A", "settlement", win, true],
    ["B", "settlement", loss, true], ["C", "refund", refund, true],
  ]);
  assert.deepEqual(await rows(`select user_id,request_id,race_id,golden,broadcast_at is not null,processed_at is not null
    from achievement_reaction`), [["A", cheer, race, true, true, true]]);
  console.log("SQL ranks, balances, ledger references, achievements, golden broadcast and cancellation OK");
}
