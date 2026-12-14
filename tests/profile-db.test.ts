import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { configureAuth } from "../src/shared/auth/server";
import { profileRequest } from "../src/app/api/profile/handler";
import { createDatabaseConnection } from "../src/shared/db/connection";

const url = URL.parse(process.env.PROFILE_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/profile_test_[a-f0-9]+$/.test(url.pathname)) {
  throw new Error("PROFILE_TEST_DATABASE_URL must target an isolated loopback profile_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const first = createDatabaseConnection(url.href);
const second = createDatabaseConnection(url.href);
const origin = "http://localhost:3000";
process.env.BETTER_AUTH_URL = origin;

before(async () => {
  await oracle.connect();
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
    insert into "user"(id,name,email,image,points,bet_wins,bet_losses,current_streak,max_win_streak)
    values ($1,'Private name',$2,'private.png',10,6,4,-1,3)
  `, [id, id + "@example.invalid"]);
  await oracle.query(`
    insert into account(id,user_id,account_id,provider_id,updated_at) values ($1,$1,$1,'google',now())
  `, [id]);
  await oracle.query(`
    insert into point_ledger(user_id,type,amount,balance_after,reference_id,description)
    values ($1,'DAILY',10,10,'2026-01-01','fixture')
  `, [id]);
  const session = { token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) };
  await oracle.query("insert into session(id,user_id,token,expires_at,updated_at) values($1,$1,$2,$3,now())",
    [id, session.token, session.expiresAt]);
  return { user: { id }, session };
}

type Login = { user: { id: string }; session: { token: string; expiresAt: Date } };

async function privateState() {
  const { rows } = await oracle.query(`
    select (select json_agg(u order by id) from "user" u) as users,
      (select json_agg(a order by id) from account a) as accounts,
      (select json_agg(l order by id) from point_ledger l) as ledger
  `);
  return rows;
}

async function stored(login: Pick<Login, "user">) {
  const { rows } = await oracle.query<{ nickname: string; changed_at: Date | null }>(
    "select nickname,changed_at from player_profile where user_id=$1", [login.user.id],
  );
  assert.equal(rows.length, 1);
  return rows[0];
}

async function request(login: Login | null, options: {
  connection?: typeof first; query?: string; scope?: string; origin?: string; body?: unknown;
} = {}) {
  const { connection = first, query = "", scope, body } = options;
  const headers = new Headers({ origin: options.origin ?? origin, "content-type": "application/json" });
  if (scope !== undefined) headers.set("x-wallet-scope", scope);
  const response = await profileRequest(new Request(origin + "/api/profile" + query, {
    headers, method: body === undefined ? "GET" : "POST", body: JSON.stringify(body),
  }), { session: async () => login, database: () => connection.db });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return { status: response.status, data: await response.json() };
}

function save(login: Login, scope: string, nickname: string, connection = first) {
  return request(login, { connection, scope, body: { nickname } });
}

// Hold writes until both independent backends reach PostgreSQL, including concurrent alias inserts.
async function concurrent<T>(start: () => Promise<T>[]) {
  await oracle.query("begin");
  await oracle.query("lock table player_profile in share mode");
  const pending = Promise.all(start());
  try {
    const deadline = Date.now() + 5000;
    while (true) {
      const { rows } = await oracle.query(`
        select distinct pid from pg_locks where not granted and pid in (
          select pid from pg_locks where relation='player_profile'::regclass
            and database=(select oid from pg_database where datname=current_database())
        )
      `);
      if (rows.length >= 2) break;
      assert.ok(Date.now() < deadline, "expected two blocked PostgreSQL backends");
      await delay(10);
    }
  } finally {
    await oracle.query("rollback");
  }
  return pending;
}

test("owner-only handler rejects unauthorized input and preserves the original profile", async () => {
  const a = await account();
  const b = await account();
  const before = await privateState();
  const body = { nickname: "수박" };
  const expired = { ...a, session: { ...a.session, expiresAt: new Date(0) } };
  for (const login of [null, expired]) {
    assert.equal((await request(login)).status, 401);
    assert.equal((await request(login, { scope: "stale", body })).status, 401);
  }
  for (const query of ["?cursor=1", "?userId=" + b.user.id]) {
    assert.equal((await request(a, { query })).status, 400);
  }
  const { data: { scope } } = await request(a);
  const alias = await stored(a);
  assert.equal((await request(a, { body })).status, 400);
  assert.equal((await request(a, { body, scope, origin: "https://other.invalid" })).status, 403);
  assert.equal((await request(a, { body, scope, query: "?cursor=1" })).status, 400);
  for (const login of [b, { ...a, session: b.session }]) {
    assert.deepEqual(await request(login, { body, scope }), { status: 409, data: { code: "SESSION_CHANGED" } });
    assert.equal((await request(login, { scope })).status, 409);
  }
  for (const invalid of [null, {}, { ...body, userId: b.user.id }, { nickname: 1 }, ["수박"]]) {
    assert.equal((await request(a, { scope, body: invalid })).status, 400);
  }
  for (const [name, code] of [
    ["K1", "INVALID_NICKNAME"], ["가1", "INVALID_NICKNAME"], ["수박\n", "INVALID_NICKNAME"],
    ["ADMIN", "RESERVED_NICKNAME"], ["씨발", "PROHIBITED_NICKNAME"],
  ]) {
    assert.deepEqual(await save(a, scope, name), { status: 400, data: { code } });
  }
  // The handler received a valid login, but logout finished before the write.
  await oracle.query("delete from session where user_id=$1", [a.user.id]);
  assert.equal((await save(a, scope, "수박")).status, 401);
  assert.deepEqual(await stored(a), alias);
  assert.equal((await oracle.query("select * from player_profile where user_id=$1", [b.user.id])).rowCount, 0);
  assert.deepEqual(await privateState(), before);
});

test("simultaneous first reads preserve one alias and competing owners can retry after a conflict", async () => {
  const a = await account();
  const b = await account();
  const before = await privateState();
  const [initialA, initialB] = await concurrent(() => [request(a), request(b, { connection: second })]);
  assert.notEqual(initialA.data.publicProfile.nickname, initialB.data.publicProfile.nickname);
  for (const [login, initial] of [[a, initialA], [b, initialB]] as const) {
    const alias = await stored(login);
    assert.match(alias.nickname, /^[가-힣]{4,6}#[0-9]{3}$/);
    assert.equal(alias.changed_at, null);
    assert.equal(initial.status, 200);
    assert.equal(typeof initial.data.scope, "string");
    assert.deepEqual(initial.data, {
      publicProfile: { nickname: alias.nickname, avatar: "default" },
      rankingsPublic: true, isDefault: true, nextChangeAt: null, scope: initial.data.scope, expiresAt: login.session.expiresAt.toISOString(),
    });
    assert.deepEqual(await request(login, { connection: second }), initial);
  }
  const contenders = [
    { login: a, scope: initialA.data.scope, alias: await stored(a), name: "Racer", connection: first },
    { login: b, scope: initialB.data.scope, alias: await stored(b), name: "racer", connection: second },
  ];
  const results = await concurrent(() => contenders.map(({ login, scope, name, connection }) =>
    save(login, scope, name, connection)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const win = results.findIndex(r => r.status === 200);
  const winner = contenders[win];
  const loser = contenders[1 - win];
  assert.deepEqual(results[1 - win].data, { code: "NICKNAME_TAKEN" });
  assert.deepEqual(await stored(loser.login), loser.alias);
  const retry = "B" + randomUUID().slice(0, 8);
  assert.equal((await save(loser.login, loser.scope, retry)).status, 200);
  const retried = await stored(loser.login);
  assert.equal(retried.nickname, retry);
  assert.ok(retried.changed_at);
  const saved = await stored(winner.login);
  assert.equal(saved.nickname, winner.name);
  assert.ok(saved.changed_at);
  assert.equal(results[win].data.publicProfile.nickname, winner.name);
  assert.equal(results[win].data.isDefault, false);
  assert.equal(results[win].data.nextChangeAt, new Date(saved.changed_at.getTime() + 604800000).toISOString());
  assert.deepEqual(await request(winner.login), results[win]);
  assert.deepEqual(await save(winner.login, winner.scope, winner.name), results[win]);
  assert.deepEqual(await stored(winner.login), saved);
  assert.deepEqual(await privateState(), before);

  // Fix the spelling regardless of the race winner, then exercise both sides of the DB time limit.
  await oracle.query(`update player_profile set nickname='Racer',changed_at=clock_timestamp()-interval '167 hours'
    where user_id=$1`, [winner.login.user.id]);
  const early = await stored(winner.login);
  assert.ok(early.changed_at);
  for (const next of ["racer", "수박"]) {
    assert.deepEqual(await save(winner.login, winner.scope, next), {
      status: 409, data: { code: "NICKNAME_COOLDOWN", nextChangeAt: new Date(early.changed_at.getTime() + 604800000).toISOString() },
    });
    assert.deepEqual(await stored(winner.login), early);
  }
  await oracle.query(`update player_profile set changed_at=clock_timestamp()-interval '169 hours' where user_id=$1`,
    [winner.login.user.id]);
  const eligible = await stored(winner.login);
  assert.deepEqual((await save(winner.login, winner.scope, retry)).data, { code: "NICKNAME_TAKEN" });
  assert.deepEqual(await stored(winner.login), eligible);
  const changed = await save(winner.login, winner.scope, "racer");
  assert.equal(changed.status, 200);
  assert.equal(changed.data.publicProfile.nickname, "racer");
  const after = await stored(winner.login);
  assert.equal(after.nickname, "racer");
  assert.ok(after.changed_at && eligible.changed_at && after.changed_at > eligible.changed_at);
  assert.equal(changed.data.nextChangeAt, new Date(after.changed_at.getTime() + 604800000).toISOString());
  assert.deepEqual(await privateState(), before);
  // Free the fixed race name for another run in this disposable DB.
  await oracle.query("update player_profile set nickname=$1 where user_id=$2", ["A" + randomUUID().slice(0, 8), winner.login.user.id]);
});

test("one account gets one stable alias and only one concurrent change", async () => {
  const a = await account();
  const before = await privateState();
  const [initial, other] = await concurrent(() => [request(a), request(a, { connection: second })]);
  assert.equal(initial.status, 200);
  assert.deepEqual(initial, other);
  const original = "A" + randomUUID().slice(0, 8);
  assert.equal((await save(a, initial.data.scope, original)).status, 200);
  await oracle.query(`update player_profile set changed_at=clock_timestamp()-interval '169 hours' where user_id=$1`,
    [a.user.id]);
  const names = ["X", "Y"].map(prefix => prefix + randomUUID().slice(0, 8));
  const results = await concurrent(() => [
    save(a, initial.data.scope, names[0]), save(a, initial.data.scope, names[1], second),
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const win = results.findIndex(r => r.status === 200);
  assert.equal(results[1 - win].data.code, "NICKNAME_COOLDOWN");
  const row = await stored(a);
  assert.equal(row.nickname, names[win]);
  assert.ok(row.changed_at);
  assert.deepEqual(await request(a), results[win]);
  assert.deepEqual(await privateState(), before);
});

test("profile reads and nickname saves expose only the owned public appearance", async () => {
  const login = await account();
  const id = login.user.id;
  await oracle.query(`insert into collection_ownership(user_id,item_id)
    values($1,'avatar-tycoon'),($1,'title-tycoon'),($1,'title-owner')`, [id]);
  await oracle.query(`insert into collection_equipment(user_id,avatar,title)
    values($1,'avatar-tycoon','title-tycoon')`, [id]);
  const before = await privateState();
  const { data } = await request(login);
  const appearance = { avatar: "avatar-tycoon", title: "title-tycoon" };
  assert.deepEqual(data.publicProfile, { nickname: (await stored(login)).nickname, ...appearance });
  const nickname = "A" + randomUUID().slice(0, 8);
  const saved = await save(login, data.scope, nickname);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.publicProfile, { nickname, ...appearance });
  assert.deepEqual(await request(login, { connection: second }), saved);
  const { rows } = await oracle.query("select avatar,title from collection_equipment where user_id=$1", [id]);
  assert.deepEqual(rows, [appearance]);
  assert.deepEqual(await privateState(), before);
  // A stale appearance must never publish an unowned avatar or an unreleased reward.
  await oracle.query("update collection_equipment set avatar='avatar-trophy',title='title-owner' where user_id=$1", [id]);
  assert.deepEqual((await request(login)).data.publicProfile, { nickname, avatar: "default" });
});

const authSettings = {
  baseURL: origin, secret: "local-profile-integration-session-signing-key",
  clientId: "fixture-client", clientSecret: "fixture-secret",
};

test("Better Auth 첫 세션 전에 이름을 한 번 저장하고 재로그인과 첫 직접 설정을 보존한다", async () => {
  const { internalAdapter: auth } = await configureAuth(first.db, authSettings).$context;
  const id = randomUUID();
  const { user } = await auth.createOAuthUser(
    { name: "Private name", email: id + "@example.invalid", emailVerified: true },
    { providerId: "google", accountId: id },
  );
  // A separate connection sees the committed OAuth owner before the session hook runs.
  assert.equal((await oracle.query(`select 1 from "user" u join account a on a.user_id=u.id
    where u.id=$1 and a.account_id=$2 and a.provider_id='google'`, [user.id, id])).rowCount, 1);
  const sessions = await concurrent(() => [auth.createSession(user.id), auth.createSession(user.id)]);
  assert.notEqual(sessions[0].token, sessions[1].token);
  const alias = await stored({ user });
  assert.match(alias.nickname, /^[가-힣]{4,6}#[0-9]{3}$/);
  assert.doesNotMatch(alias.nickname, /운영자|관리자|운영진|시발|씨발|개새끼|병신/);
  assert.equal(alias.changed_at, null);
  const login = { user, session: await auth.createSession(user.id) };
  assert.deepEqual(await stored(login), alias);
  const { data } = await request(login);
  assert.equal(data.publicProfile.nickname, alias.nickname);
  assert.equal(data.isDefault, true);
  assert.equal((await save(login, data.scope, alias.nickname)).status, 400);
  const nickname = "N" + id.slice(0, 8);
  assert.equal((await save(login, data.scope, nickname)).status, 200);
  const changed = await stored(login);
  assert.equal(changed.nickname, nickname);
  assert.ok(changed.changed_at);
  await auth.createSession(user.id);
  assert.deepEqual(await stored(login), changed);
  assert.deepEqual(await save(login, data.scope, "다음이름"), {
    status: 409, data: { code: "NICKNAME_COOLDOWN", nextChangeAt: new Date(+changed.changed_at + 604800000).toISOString() },
  });
});

test("기존 별칭은 유지하고 다른 계정의 후보와 다섯 번 충돌하면 세션 없이 실패한 뒤 복구한다", async t => {
  const legacy = await account();
  const taken = await account();
  const target = await account();
  const ids = [legacy, taken, target].map(login => login.user.id);
  t.after(async () => {
    await oracle.query("delete from player_profile where user_id=any($1::text[])", [ids]);
  });
  await oracle.query("delete from session where user_id=$1", [target.user.id]);
  // Earlier random reads can already own any fixed candidate in this database.
  const { rows } = await oracle.query<{ n: number; nickname: string }>(`
    select n, '용감한수달#' || lpad(n::text, 3, '0') as nickname from generate_series(0,999) n
    where not exists (select 1 from player_profile where nickname='용감한수달#' || lpad(n::text, 3, '0'))
    order by n limit 2
  `);
  const [occupied, free] = rows;
  await oracle.query(`insert into player_profile(user_id,nickname)
    values ($1,'관객#01234567'),($2,$3)`, [legacy.user.id, taken.user.id, occupied.nickname]);
  let attempts = 0;
  const { internalAdapter: auth } = await configureAuth(first.db, authSettings, limit => {
    if (limit !== 1000) return 0;
    return ++attempts > 6 ? free.n : occupied.n;
  }).$context;
  await auth.createSession(legacy.user.id);
  assert.equal((await stored(legacy)).nickname, "관객#01234567");
  assert.equal((await request(legacy)).data.publicProfile.nickname, "관객#01234567");
  assert.equal(attempts, 0);
  await assert.rejects(auth.createSession(target.user.id), /Could not allocate a profile alias/);
  assert.equal(attempts, 5);
  for (const table of ["session", "player_profile"]) {
    assert.equal((await oracle.query(`select 1 from ${table} where user_id=$1`, [target.user.id])).rowCount, 0);
  }
  const issued = await auth.createSession(target.user.id);
  assert.equal(attempts, 7);
  assert.deepEqual(await stored(target), { nickname: free.nickname, changed_at: null });
  assert.equal((await auth.findSession(issued.token))?.user.id, target.user.id);
  assert.equal((await stored(taken)).nickname, occupied.nickname);
});
