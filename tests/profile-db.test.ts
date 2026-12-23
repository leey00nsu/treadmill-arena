import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { drawAliasStem } from "../src/shared/nickname/policy";
import { ensureProfile } from "../src/shared/nickname/profile.server";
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

type Login = { guest?: boolean; user: { id: string }; session: { token: string; expiresAt: Date } };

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
    assert.match(alias.nickname, /^[가-힣]{4,6}#(?:[0-9]{3}|[1-9][0-9]{3,})$/);
    assert.equal(alias.changed_at, null);
    assert.equal(initial.status, 200);
    assert.equal(typeof initial.data.scope, "string");
    assert.deepEqual(initial.data, {
      publicProfile: { nickname: alias.nickname, avatar: "default" },
      rankingsPublic: true,
      isDefault: true, nextChangeAt: null, scope: initial.data.scope, expiresAt: login.session.expiresAt.toISOString(),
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
  assert.match(alias.nickname, /^[가-힣]{4,6}#(?:[0-9]{3}|[1-9][0-9]{3,})$/);
  assert.doesNotMatch(alias.nickname, /운영자|관리자|운영진|시발|씨발|개새끼|병신/);
  assert.equal(alias.changed_at, null);
  const login = { user, session: await auth.createSession(user.id) };
  assert.deepEqual(await stored(login), alias);
  const { data } = await request(login);
  assert.equal(data.publicProfile.nickname, alias.nickname);
  assert.equal(data.isDefault, true);
  assert.equal(data.rankingsPublic, true);
  const off = await request(login, { scope: data.scope, body: { rankingsPublic: false } });
  assert.deepEqual(off, { status: 200, data: { ...data, rankingsPublic: false } });
  assert.equal((await save(login, data.scope, alias.nickname)).status, 400);
  const nickname = "N" + id.slice(0, 8);
  assert.equal((await save(login, data.scope, nickname)).status, 200);
  const changed = await stored(login);
  assert.equal(changed.nickname, nickname);
  assert.ok(changed.changed_at);
  const relogin = { user, session: await auth.createSession(user.id) };
  assert.equal((await request(relogin, { connection: second })).data.rankingsPublic, false);
  assert.deepEqual(await stored(login), changed);
  assert.deepEqual(await save(login, data.scope, "다음이름"), {
    status: 409, data: { code: "NICKNAME_COOLDOWN", nextChangeAt: new Date(+changed.changed_at + 604800000).toISOString() },
  });
});

// Earlier runs and random session tests can already own any particular stem.
// Pick an unused six-syllable combination once, then inject the same two draws.
async function unusedAlias() {
  const { rows } = await oracle.query("select distinct stem from nickname_issuance");
  const used = new Set(rows.map(row => row.stem));
  for (let a = 0; a < 16; a++) {
    for (let n = 0; n < 16; n++) {
      const draws = [a, n];
      let index = 0;
      const random = () => draws[index++ % 2];
      const stem = drawAliasStem(random);
      if (stem.length === 6 && !used.has(stem)) return { stem, random };
    }
  }
  throw new Error("No unused six-syllable combination in the disposable database");
}

async function issued(stem: string) {
  const { rows } = await oracle.query(
    "select number::int from nickname_issuance where stem=$1 order by number", [stem],
  );
  return rows.map(row => row.number);
}

test("기존 관객 별칭은 유지하고 같은 조합을 뽑은 첫 세션은 빈 번호부터 발급한다", async t => {
  const legacy = await account();
  const a = await account();
  const b = await account();
  const { stem, random } = await unusedAlias();
  t.after(async () => {
    await oracle.query("delete from player_profile where user_id=$1", [legacy.user.id]);
  });
  await oracle.query("insert into player_profile(user_id,nickname) values ($1,'관객#01234567')", [legacy.user.id]);
  await oracle.query("insert into nickname_issuance(stem,number) values ($1,1),($1,3),($1,466)", [stem]);
  let draws = 0;
  const { internalAdapter: auth } = await configureAuth(first.db, authSettings, limit => {
    assert.equal(limit, 16);
    draws++;
    return random();
  }).$context;
  await auth.createSession(legacy.user.id);
  assert.equal((await request(legacy)).data.publicProfile.nickname, "관객#01234567");
  assert.equal(draws, 0);
  const session = await auth.createSession(a.user.id);
  assert.equal((await auth.findSession(session.token))?.user.id, a.user.id);
  await auth.createSession(a.user.id);
  await auth.createSession(b.user.id);
  assert.equal(draws, 4);
  assert.deepEqual(await stored(a), { nickname: stem + "#002", changed_at: null });
  assert.deepEqual(await stored(b), { nickname: stem + "#004", changed_at: null });
  assert.deepEqual(await issued(stem), [1, 2, 3, 4, 466]);
});

test("동시 최초 발급은 계정마다 하나만 기록하고 직접 변경·탈퇴 후에도 재사용하지 않는다", async () => {
  const a = await account();
  // A new user without an append-only point ledger can be deleted by cascade.
  const b = { user: { id: randomUUID() } };
  await oracle.query('insert into "user"(id,name,email) values ($1,$1,$2)',
    [b.user.id, b.user.id + "@example.invalid"]);
  const c = await account();
  const { stem, random } = await unusedAlias();
  const same = await concurrent(() => [
    ensureProfile(first.db, a.user.id, random), ensureProfile(second.db, a.user.id, random),
  ]);
  assert.deepEqual(same.map(row => row.nickname), [stem + "#001", stem + "#001"]);
  assert.deepEqual(await issued(stem), [1]);
  const different = await concurrent(() => [
    ensureProfile(first.db, b.user.id, random), ensureProfile(second.db, c.user.id, random),
  ]);
  assert.deepEqual(different.map(row => row.nickname).sort(), [stem + "#002", stem + "#003"]);
  assert.equal((await stored(b)).nickname, different[0].nickname);
  assert.equal((await stored(c)).nickname, different[1].nickname);
  const { data } = await request(a);
  assert.equal((await save(a, data.scope, "N" + randomUUID().slice(0, 8))).status, 200);
  await oracle.query('delete from "user" where id=$1', [b.user.id]);
  assert.deepEqual(await issued(stem), [1, 2, 3]);
  const next = await account();
  assert.equal((await ensureProfile(second.db, next.user.id, random)).nickname, stem + "#004");
  assert.deepEqual(await issued(stem), [1, 2, 3, 4]);
});

test("기존 후보 번호를 무시하고 롤백된 번호는 같은 조합에 다시 발급한다", async () => {
  const a = await account();
  const b = await account();
  const { stem, random } = await unusedAlias();
  await oracle.query("insert into nickname_issuance(stem,number) values ($1,466)", [stem]);
  await assert.rejects(first.db.transaction(async tx => {
    assert.equal((await ensureProfile(tx, a.user.id, random)).nickname, stem + "#001");
    throw new Error("rollback fixture");
  }), /rollback fixture/);
  assert.equal((await oracle.query("select 1 from player_profile where user_id=$1", [a.user.id])).rowCount, 0);
  assert.deepEqual(await issued(stem), [466]);
  const { rows } = await oracle.query(
    "insert into player_profile(user_id,nickname) values ($1,$2) on conflict do nothing returning nickname",
    [a.user.id, stem + "#877"],
  );
  assert.deepEqual(rows, [{ nickname: stem + "#001" }]);
  assert.deepEqual(await issued(stem), [1, 466]);
  await assert.rejects(oracle.query("update player_profile set nickname=$1 where user_id=$2",
    [stem + "#002", a.user.id]), { code: "23514" });
  const other = await unusedAlias();
  assert.equal((await ensureProfile(second.db, b.user.id, other.random)).nickname, other.stem + "#001");
  assert.deepEqual(await issued(other.stem), [1]);
});

test("여섯 글자 조합의 1000번째 번호는 잘리지 않고 공개되며 첫 직접 설정을 보존한다", async () => {
  const a = await account();
  const { stem, random } = await unusedAlias();
  await oracle.query("insert into nickname_issuance(stem,number) select $1,n from generate_series(1,999) n", [stem]);
  const nickname = stem + "#1000";
  assert.equal((await ensureProfile(first.db, a.user.id, random)).nickname, nickname);
  assert.deepEqual(await stored(a), { nickname, changed_at: null });
  const { data } = await request(a, { connection: second });
  assert.equal(data.publicProfile.nickname, nickname);
  assert.equal(data.nextChangeAt, null);
  const hidden = await request(a, { scope: data.scope, body: { rankingsPublic: false } });
  assert.equal(hidden.data.rankingsPublic, false);
  assert.equal(hidden.data.publicProfile.nickname, nickname);
  assert.equal((await save(a, data.scope, nickname)).status, 400);
  assert.equal((await save(a, data.scope, "N" + randomUUID().slice(0, 8))).status, 200);
  assert.deepEqual(await issued(stem), Array.from({ length: 1000 }, (_, i) => i + 1));
});

test("기존 공개 설정 8조합에서 랭킹 공개만 조회·변경하고 구형 요청은 거절한다", async () => {
  const login = await account();
  const other = await account();
  await oracle.query("insert into player_profile(user_id,nickname,changed_at) values($1,$2,now())",
    [login.user.id, "P" + randomUUID().slice(0, 8)]);
  const before = await privateState();
  const name = await stored(login);
  const { data: initial } = await request(login);
  const { scope } = initial;
  assert.equal(initial.rankingsPublic, true);
  assert.ok(!("bettingProfitPublic" in initial || "holdingsPublic" in initial));
  const state = async () => (await oracle.query(`
    select rankings_public,betting_profit_public,holdings_public from player_profile where user_id=$1
  `, [login.user.id])).rows[0];
  const write = (body: object) => request(login, { scope, body });
  for (let mask = 0; mask < 8; mask++) {
    const visible = Boolean(mask & 4), profit = Boolean(mask & 2), holdings = Boolean(mask & 1);
    await oracle.query(`update player_profile set rankings_public=$2, betting_profit_public=$3, holdings_public=$4
      where user_id=$1`, [login.user.id, visible, profit, holdings]);
    const expected = (rankingsPublic: boolean) => ({ status: 200, data: { ...initial, rankingsPublic } });
    assert.deepEqual(await request(login), expected(visible));
    const change = { rankingsPublic: !visible };
    for (const legacy of [{ bettingProfitPublic: !profit }, { holdingsPublic: !holdings }]) {
      for (const body of [legacy, { ...change, ...legacy }, { nickname: "금지", ...legacy }]) {
        assert.deepEqual(await write(body), { status: 400, data: { code: "INVALID_REQUEST" } });
      }
    }
    const columns = { rankings_public: visible, betting_profit_public: profit, holdings_public: holdings };
    assert.deepEqual(await state(), columns);
    assert.deepEqual(await write(change), expected(!visible));
    assert.deepEqual(await state(), { ...columns, rankings_public: !visible });
    assert.deepEqual(await request(login, { connection: second, scope }), expected(!visible));
  }

  const unchanged = await state();
  const input = { scope, body: { rankingsPublic: true } };
  assert.equal((await request(null, input)).status, 401);
  assert.equal((await request(other, input)).status, 409);
  assert.equal((await request({ ...login, guest: true }, input)).status, 403);
  assert.equal((await request(login, { ...input, origin: "https://other.invalid" })).status, 403);
  await oracle.query("delete from session where user_id=$1", [login.user.id]);
  assert.equal((await write(input.body)).status, 401);
  assert.deepEqual(await state(), unchanged);
  assert.deepEqual(await stored(login), name);
  assert.deepEqual(await privateState(), before);
});
