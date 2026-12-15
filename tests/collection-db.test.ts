import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Client } from "pg";
import { collectionRequest } from "../src/app/api/collection/handler";
import { publicCatalog } from "../src/entities/collection/catalog";
import { createDatabaseConnection } from "../src/shared/db/connection";

const url = URL.parse(process.env.COLLECTION_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash ||
    !/^\/collection_test_[a-f0-9]+$/.test(url.pathname) || process.env.DATABASE_URL !== url.href) {
  throw new Error("Both URLs must target the same isolated loopback collection_test_<hex> database.");
}
const oracle = new Client({ connectionString: url.href });
const blocker = new Client({ connectionString: url.href });
const first = createDatabaseConnection(url.href);
const second = createDatabaseConnection(url.href);
const origin = "http://localhost:3000";
process.env.BETTER_AUTH_URL = origin;

before(async () => {
  await Promise.all([oracle.connect(), blocker.connect()]);
  await oracle.query("set lock_timeout = '5s'");
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000, "PostgreSQL 17 required");
});

after(async () => {
  await Promise.all([first.close(), second.close(), oracle.end(), blocker.end()]);
});

async function account(points = 500) {
  const id = randomUUID();
  await oracle.query(`
    insert into "user"(id,name,email,points,reserved_payout,bet_wins,bet_losses,current_streak,max_win_streak)
    values ($1,'Private name',$2,$3,60,5,4,1,3)
  `, [id, id + "@example.invalid", points]);
  const session = { token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) };
  await oracle.query("insert into session(id,user_id,token,expires_at,updated_at) values($1,$1,$2,$3,now())",
    [id, session.token, session.expiresAt]);
  return { user: { id }, session };
}

type Login = Awaited<ReturnType<typeof account>>;
const free = ["default", "avatar-cap", "avatar-hoodie", "avatar-headset"];
const avatar = { action: "buy", itemId: "avatar-tycoon", expectedPrice: 400 };
const title = { action: "buy", itemId: "title-tycoon", expectedPrice: 100 };
const equip = (itemId: string) => ({ action: "equip", itemId });

async function request(login: Login | null, options: {
  body?: unknown; scope?: string; query?: string; origin?: string; contentType?: string;
  connection?: typeof first; now?: Date;
} = {}) {
  const { body, scope, query = "", connection = first, now } = options;
  const headers = new Headers({ origin: options.origin ?? origin, "content-type": options.contentType ?? "application/json" });
  if (scope !== undefined) headers.set("X-Wallet-Scope", scope);
  const response = await collectionRequest(new Request(origin + "/api/collection" + query, {
    headers, method: body === undefined ? "GET" : "POST", body: JSON.stringify(body),
  }), { session: async () => login, database: () => connection.db, saleClock: now && (() => now) });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return { status: response.status, data: await response.json() };
}

async function snapshot(login: Login) {
  const { rows: [row] } = await oracle.query(`
    select points,reserved_payout,bet_wins,bet_losses,current_streak,max_win_streak,
      (select json_agg(array[reference_id,amount::text,balance_after::text] order by id)
        from point_ledger where user_id=u.id and type='COLLECTION_PURCHASE') as purchases,
      (select count(*)::int from point_ledger where user_id=u.id) as entries,
      (select array_agg(item_id order by item_id) from collection_ownership where user_id=u.id) as owned,
      (select json_build_object('avatar',avatar,'title',title) from collection_equipment where user_id=u.id) as equipped
    from "user" u where id=$1
  `, [login.user.id]);
  return row;
}

test("profiled and new accounts get four free avatars without ownership rows or wallet changes", async () => {
  const a = await account();
  await oracle.query("insert into player_profile(user_id,nickname) values($1,$2)", [a.user.id, "A" + randomUUID().slice(0, 8)]);
  await oracle.query(`insert into point_ledger(user_id,type,reference_id,amount,balance_after,description)
    values($1,'FIXTURE','seed',500,500,'fixture')`, [a.user.id]);
  const b = await account(0);
  for (const login of [a, b]) {
    const initial = await snapshot(login);
    assert.equal(initial.equipped, null);
    const { status, data } = await request(login);
    assert.equal(status, 200);
    assert.equal(typeof data.scope, "string");
    assert.deepEqual(data, {
      scope: data.scope, expiresAt: login.session.expiresAt.toISOString(), points: initial.points,
      owned: free, equipped: { avatar: "default", title: null },
    });
    for (const id of [...free.slice(1), "default"]) {
      const result = await request(login, { scope: data.scope, body: equip(id) });
      const equipped = { avatar: id, title: null };
      assert.deepEqual(result, { status: 200, data: { ...data, equipped, purchased: false } });
      assert.deepEqual(await snapshot(login), { ...initial, equipped });
    }
  }
});

test("same-name items spend 400 + 100 exactly once and replay preserves later equipment", async () => {
  const login = await account();
  const { data: { scope } } = await request(login);
  const post = (body: unknown) => request(login, { scope, body });
  assert.equal((await post(avatar)).data.points, 100);
  const purchase = await post(title);
  const equipped = { avatar: avatar.itemId, title: title.itemId };
  assert.deepEqual(purchase.data, {
    scope, expiresAt: login.session.expiresAt.toISOString(), points: 0, owned: [...free, avatar.itemId, title.itemId],
    equipped, purchased: true,
  });
  const paid = await snapshot(login);
  assert.deepEqual(paid, {
    points: 0, reserved_payout: 60, bet_wins: 5, bet_losses: 4, current_streak: 1, max_win_streak: 3,
    purchases: [[avatar.itemId, "-400", "100"], [title.itemId, "-100", "0"]], entries: 2,
    owned: [avatar.itemId, title.itemId], equipped,
  });
  assert.deepEqual((await post(equip("default"))).data.equipped, { ...equipped, avatar: "default" });
  const changed = await snapshot(login);
  const replay = await post(avatar);
  assert.equal(replay.data.purchased, false);
  assert.deepEqual(replay.data.equipped, changed.equipped);
  assert.deepEqual(await snapshot(login), changed);
  await post(equip(avatar.itemId));
  assert.deepEqual((await post({ action: "clearTitle" })).data.equipped, { ...equipped, title: null });
  await post(equip(title.itemId));
  assert.deepEqual((await request(login, { connection: second })).data.equipped, equipped);
  assert.deepEqual(await snapshot(login), paid);
});

test("owner, session, price, eligibility, input and balance failures leave both accounts unchanged", async () => {
  const a = await account(399);
  const b = await account();
  const initial = [await snapshot(a), await snapshot(b)];
  const { data: { scope } } = await request(a);
  const post = { body: avatar, scope };
  for (const login of [null, { ...a, session: { ...a.session, expiresAt: new Date(0) } }]) {
    assert.equal((await request(login)).status, 401);
    assert.equal((await request(login, post)).status, 401);
  }
  assert.equal((await request(a, { ...post, origin: "https://other.invalid" })).status, 403);
  assert.equal((await request(a, { body: title })).status, 400);
  assert.equal((await request(a, { ...post, contentType: "text/plain" })).status, 400);
  for (const query of ["?cursor=1", "?userId=" + b.user.id]) assert.equal((await request(a, { query })).status, 400);
  for (const body of [null, [], {}, { ...title, userId: b.user.id }, { ...title, price: 1 }, { ...title, owned: true },
    { ...title, expectedPrice: 1.1 }, { ...title, expectedPrice: "100" }, { action: "clearTitle", itemId: "default" },
    { action: "buy", itemId: title.itemId }, equip("title-owner"), { ...title, itemId: "title-owner" }, equip("bogus")]) {
    assert.equal((await request(a, { scope, body })).status, 400);
  }
  for (const login of [b, { ...a, session: b.session }]) {
    assert.deepEqual(await request(login, post), { status: 409, data: { code: "SESSION_CHANGED" } });
    assert.equal((await request(login, { scope })).status, 409);
  }
  for (const [body, code] of [[avatar, "INSUFFICIENT_POINTS"], [{ ...avatar, expectedPrice: 1 }, "PRICE_CHANGED"],
    [equip(avatar.itemId), "NOT_OWNED"], [equip("avatar-life-jacket"), "NOT_OWNED"],
    [{ ...title, itemId: "title-prophet" }, "NOT_FOR_SALE"]] as const) {
    assert.deepEqual(await request(a, { scope, body }), { status: 409, data: { code } });
  }
  await oracle.query("delete from session where user_id=$1", [a.user.id]);
  assert.equal((await request(a, { scope, body: title })).status, 401);
  assert.equal((await request(a)).status, 401);
  assert.deepEqual([await snapshot(a), await snapshot(b)], initial);
});

// Release only once PostgreSQL reports every expected waiter on the specific relation.
async function blocked(table: "user" | "collection_ownership", start: () => ReturnType<typeof request>[],
  whileWaiting?: () => Promise<void>,
) {
  await blocker.query("begin");
  const mode = table === "user" ? "exclusive" : "share";
  await blocker.query(`lock table "${table}" in ${mode} mode`);
  const pending = start();
  try {
    const deadline = Date.now() + 5000;
    while (true) {
      const { rows } = await oracle.query(`
        select distinct pid from pg_locks where not granted and relation=$1::regclass
          and database=(select oid from pg_database where datname=current_database())
      `, ['"' + table + '"']);
      if (rows.length === pending.length) break;
      assert.ok(Date.now() < deadline, "expected blocked backends on " + table);
      await delay(10);
    }
    await whileWaiting?.();
  } finally {
    await blocker.query("rollback");
  }
  return Promise.all(pending);
}

test("two backends serialize duplicate, independent and over-budget purchases", async () => {
  for (const other of [avatar, title, { ...avatar, itemId: "avatar-trophy" }]) {
    const login = await account();
    const { data: { scope } } = await request(login);
    const results = await blocked("user", () => [
      request(login, { scope, body: avatar }), request(login, { scope, body: other, connection: second }),
    ]);
    const state = await snapshot(login);
    if (other === title) {
      assert.ok(results.every(r => r.status === 200 && r.data.purchased));
      assert.equal(state.points, 0);
      assert.equal(state.entries, 2);
      assert.deepEqual(state.owned, [avatar.itemId, title.itemId]);
      assert.deepEqual(state.equipped, { avatar: avatar.itemId, title: title.itemId });
    } else {
      assert.equal(results.filter(r => r.data.purchased).length, 1);
      const loser = results.find(r => !r.data.purchased);
      if (other === avatar) {
        assert.equal(loser?.status, 200);
        assert.equal(loser?.data.purchased, false);
      } else assert.deepEqual(loser, { status: 409, data: { code: "INSUFFICIENT_POINTS" } });
      assert.equal(state.points, 100);
      assert.equal(state.entries, 1);
      assert.deepEqual(state.owned, [state.equipped.avatar]);
      assert.deepEqual(state.purchases, [[state.equipped.avatar, "-400", "100"]]);
    }
  }
});

test("a failed ownership insert rolls back the debit and leaves existing equipment intact", async () => {
  const login = await account();
  const { data: { scope } } = await request(login);
  await request(login, { scope, body: title });
  const initial = await snapshot(login);
  await oracle.query(`alter table collection_ownership add constraint reject_fixture
    check (user_id <> '${login.user.id}' or item_id <> 'avatar-tycoon')`);
  try {
    assert.deepEqual(await request(login, { scope, body: avatar }), { status: 503, data: { code: "COLLECTION_UNAVAILABLE" } });
    assert.deepEqual(await snapshot(login), initial);
  } finally {
    await oracle.query("alter table collection_ownership drop constraint reject_fixture");
  }
});

test("logout committed during the ownership insert aborts the whole purchase", async () => {
  const login = await account();
  const { data: { scope } } = await request(login);
  const initial = await snapshot(login);
  const [result] = await blocked("collection_ownership", () => [request(login, { scope, body: avatar })], async () => {
    const deletion = await oracle.query("delete from session where user_id=$1", [login.user.id]);
    assert.equal(deletion.rowCount, 1);
  });
  assert.deepEqual(result, { status: 401, data: { code: "LOGIN_REQUIRED" } });
  assert.deepEqual(await snapshot(login), initial);
});

test("sale closes at the deadline while the owner can continue to equip", async () => {
  const a = await account();
  const b = await account();
  const { data: { scope } } = await request(a);
  const initial = await snapshot(b);
  const item = publicCatalog.find(i => i.id === avatar.itemId);
  assert.ok(item?.source === "shop");
  const deadline = Date.UTC(2020, 0, 1);
  const previous = item.endsAt;
  item.endsAt = new Date(deadline).toISOString();
  try {
    assert.equal((await request(a, { scope, body: avatar, now: new Date(deadline - 1) })).data.purchased, true);
    const otherScope = (await request(b)).data.scope;
    // Exercise both the exact boundary and a naturally expired offer using the real PG clock.
    for (const now of [new Date(deadline), undefined]) {
      const rejected = await request(b, { scope: otherScope, body: avatar, now });
      assert.deepEqual(rejected, { status: 409, data: { code: "NOT_FOR_SALE" } });
    }
    assert.deepEqual(await snapshot(b), initial);
    const now = new Date(deadline + 1);
    assert.equal((await request(a, { scope, body: equip("default"), now })).data.equipped.avatar, "default");
    assert.equal((await request(a, { scope, body: equip(avatar.itemId), now })).data.equipped.avatar, avatar.itemId);
    assert.equal((await snapshot(a)).entries, 1);
  } finally {
    item.endsAt = previous;
  }
});

test("only owned rewards can be equipped, none can be bought, stale private IDs stay invisible", async () => {
  const owner = await account();
  const other = await account();
  const rewards = ["avatar-burning-dice", "title-prophet", "avatar-golden-dice", "title-regular",
    "title-win-collector", "title-big-voice", "title-view-rookie", "title-golden-voice", "title-broadcaster"];
  const stale = ["title-owner", "title-sponsor", "title-egg-rock", "title-empty-track", "title-divine-aid", "avatar-winged-ghost"];
  await oracle.query("insert into collection_ownership(user_id,item_id) select $1, unnest($2::text[])",
    [owner.user.id, [...rewards, ...stale]]);
  const { data } = await request(owner);
  assert.deepEqual(data.owned.slice(free.length).sort(), [...rewards].sort());
  assert.equal(data.extraItems, undefined);
  const otherData = (await request(other)).data;
  assert.deepEqual(otherData.owned, free);
  assert.equal(otherData.extraItems, undefined);
  for (const id of stale) {
    assert.ok(!JSON.stringify(data).includes(id));
    for (const body of [equip(id), { ...title, itemId: id }]) {
      assert.deepEqual(await request(owner, { body, scope: data.scope }), { status: 400, data: { code: "INVALID_REQUEST" } });
    }
  }
  const before = await snapshot(other);
  for (const id of rewards) {
    const buy = { ...title, itemId: id };
    for (const [login, scope] of [[owner, data.scope], [other, otherData.scope]] as const) {
      assert.deepEqual(await request(login, { scope, body: buy }), { status: 409, data: { code: "NOT_FOR_SALE" } });
    }
    assert.deepEqual(await request(other, { scope: otherData.scope, body: equip(id) }),
      { status: 409, data: { code: "NOT_OWNED" } });
    const result = await request(owner, { scope: data.scope, body: equip(id) });
    assert.equal(result.status, 200);
    assert.equal(result.data.equipped[id.startsWith("avatar-") ? "avatar" : "title"], id);
  }
  assert.deepEqual(await snapshot(other), before);
  assert.equal((await snapshot(owner)).points, 500);
  assert.equal((await snapshot(owner)).entries, 0);
});
