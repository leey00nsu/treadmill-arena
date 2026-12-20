import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { Client } from "pg";
import { game } from "../scripts/local-reset";
import { GET as callback, POST as auth } from "../src/app/api/auth/[...all]/route";
import { GET, POST } from "../src/app/api/guest/route";
import { personalMarquee } from "../src/app/api/marquee/handler";
import { pointSession } from "../src/app/api/points";
import { profileRequest } from "../src/app/api/profile/handler";
import { walletRequest } from "../src/app/api/wallet/handler";
import { settlePending } from "../src/entities/betting/settlement";
import { createMarqueeReviews } from "../src/entities/marquee/review.server";
import { createMarqueeStore } from "../src/entities/marquee/store.server";
import { createMarqueeService } from "../src/features/live-marquee/service.server";
import { guestSourceHeader, guestSourceProof } from "../src/shared/auth/guest-source";
import { claimDaily } from "../src/entities/wallet/rewards";
import { expireGuests } from "../src/features/race-lifecycle/data-retention";
import { getAdminSession, getAuthenticatedSession } from "../src/shared/auth/access";
import { database } from "../src/shared/db/connection";

const url = URL.parse(process.env.GUEST_TEST_DATABASE_URL ?? "");
if (!url || !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || !url.port || url.search || url.hash || !/^\/guest_test_[a-f0-9]+$/.test(url.pathname)) {
  throw new Error("GUEST_TEST_DATABASE_URL must target an isolated loopback guest_test_<hex> database.");
}
const origin = "https://arena.example.test";
const oracle = new Client({ connectionString: url.href });
const clientId = "fixture-client";
const clientSecret = randomUUID();
Object.assign(process.env, {
  DATABASE_URL: url.href, BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
  GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, ADMIN_EMAILS: "",
});

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString("base64url");
const codes = new Map<string, { challenge: string; nonce: string | null; subject: string; verified: boolean; email: string }>();
const original = globalThis.fetch;
before(async () => {
  await oracle.connect();
  const { rows: [target] } = await oracle.query(
    "select current_database() as name, current_setting('server_version_num')::int as version",
  );
  assert.equal(target.name, url.pathname.slice(1));
  assert.ok(target.version >= 170000 && target.version < 180000);
  assert.equal((await oracle.query('select 1 from "user" limit 1')).rowCount, 0, "use a fresh migrated database");
  // Only Google's HTTPS transport is replaced. Exercise real state, PKCE,
  // signature, audience, nonce and the signed Better Auth cookie.
  globalThis.fetch = async (input, init) => {
    if (String(input) === "https://www.googleapis.com/oauth2/v3/certs") {
      return Response.json({ keys: [{ ...keys.publicKey.export({ format: "jwk" }), kid: "local", alg: "RS256" }] });
    }
    assert.equal(String(input), "https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(String(init?.body));
    const code = form.get("code")!;
    const fixture = codes.get(code);
    assert.ok(fixture);
    codes.delete(code);
    assert.ok(createHash("sha256").update(form.get("code_verifier")!).digest("base64url") === fixture.challenge);
    const iat = Math.floor(Date.now() / 1000);
    const content = encode({ kid: "local", alg: "RS256" }) + "." + encode({
      iss: "https://accounts.google.com", aud: clientId, iat, exp: iat + 300, nonce: fixture.nonce,
      sub: fixture.subject, name: "Fixture", email: fixture.email, email_verified: fixture.verified,
    });
    return Response.json({ id_token: content + "." + sign("sha256", Buffer.from(content), keys.privateKey).toString("base64url") });
  };
});
after(async () => {
  globalThis.fetch = original;
  await oracle.end();
  await database().$client.end();
});

function request(cookie: string, body?: object, scope?: string, path = "/api/guest") {
  return new Request(origin + path, {
    method: body ? "POST" : "GET", body: JSON.stringify(body),
    headers: { cookie, origin, "content-type": "application/json",
      [guestSourceHeader]: guestSourceProof("192.0.2.10"), ...(scope && { "x-wallet-scope": scope }) },
  });
}

function cookies(response: Response, previous = "") {
  const jar = new Map<string, string>();
  for (const item of [...previous.split("; "), ...response.headers.getSetCookie()]) {
    if (!item) continue;
    const [name, value] = item.split(";", 1)[0].split("=");
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
  return Array.from(jar, ([name, value]) => name + "=" + value).join("; ");
}

const status = async (cookie: string) => (await GET(request(cookie))).json();
async function prepare(previous = "") {
  const response = await POST(request(previous, { action: "prepare" }));
  assert.equal((await response.json()).kind, "ready");
  for (const item of response.headers.getSetCookie()) assert.ok(/HttpOnly; SameSite=Lax; Max-Age=\d+; Secure/.test(item));
  assert.ok(response.headers.getSetCookie().some(item => item.includes("arena-seed=") && item.includes("Max-Age=7776000")));
  return cookies(response, previous);
}

async function openGuest(previous = "") {
  const probe = await prepare(previous);
  const start = { action: "start", requestId: randomUUID() };
  const responses = await Promise.all([POST(request(probe, start)), POST(request(probe, start))]);
  const cookie = cookies(responses[0], probe);
  const data = await responses[0].json();
  assert.equal(data.kind, "guest");
  assert.equal((await responses[1].json()).scope, data.scope);
  assert.equal((await status(cookie)).scope, data.scope);
  const login = await getAuthenticatedSession(new Headers({ cookie }));
  assert.ok(login?.guest && login.user.browserHash);
  return { cookie, id: login.user.id, scope: data.scope as string, login, start };
}
type Player = Awaited<ReturnType<typeof openGuest>>;
async function authorize(player: Player, subject: string, email = subject + "@example.test", verified = true) {
  const start = await POST(request(player.cookie, { action: "google" }, player.scope));
  assert.equal(start.status, 200);
  return authorization(new URL((await start.json()).url), subject, email, verified);
}

function authorization(url: URL, subject: string, email: string, verified: boolean) {
  const params = url.searchParams;
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(params.get("code_challenge_method"), "S256");
  const code = randomUUID();
  codes.set(code, { subject, email, verified, challenge: params.get("code_challenge")!, nonce: params.get("nonce") });
  const path = "/api/auth/callback/google?" + new URLSearchParams({ state: params.get("state")!, code });
  return (cookie: string) => callback(request(cookie, undefined, undefined, path));
}

async function pendingBet(owner: string) {
  const race = randomUUID();
  await oracle.query(`insert into races(id,status,track_condition,track_config,seed,created_at,betting_ends_at,cancelled_at,cancel_reason)
    values ($1,'CANCELLED','STANDARD','{}',1,'2026-01-01','2026-01-01 00:01','2026-01-01 00:01:15','PREPARATION_TIMEOUT')`, [race]);
  await oracle.query(`insert into racers(id,name,normalized_name,status) values ('fixture','fixture','fixture','GENERATING')
    on conflict do nothing`);
  await oracle.query(`insert into race_entries(race_id,racer_id,lane_index,snapshot,collider_data)
    values($1,'fixture',0,'{"name":"fixture"}','{}')`, [race]);
  await oracle.query(`update "user" set points=points-1,reserved_payout=reserved_payout+3 where id=$1`, [owner]);
  const { rows: [bet] } = await oracle.query(`insert into bets(user_id,race_id,entry_id,amount,status)
    select $1,race_id,id,1,'PENDING' from race_entries where race_id=$2 returning id`, [owner, race]);
  return bet.id;
}

async function snapshot(id: string) {
  return (await oracle.query(`select guest_state,points,reserved_payout,nickname,rankings_public,
    (select count(*)::int from session where user_id=u.id) as sessions,
    (select array_agg(type order by id) from point_ledger where user_id=u.id) as ledger,
    (select count(*)::int from achievement_activity where user_id=u.id and kind='daily') as attendance,
    (select count(*)::int from account where user_id=u.id) as links
    from "user" u join player_profile p on p.user_id=u.id where u.id=$1`, [id])).rows[0];
}

test("schema, write guards and reset allowlist agree", async () => {
  const { rows } = await oracle.query(`select tablename from pg_tables where schemaname='public'
    and tablename not in ('runtime_state','runtime_signal','runtime_deployment') order by tablename`);
  assert.deepEqual(rows.map(r => r.tablename).sort(), [...game].sort());
  assert.equal((await oracle.query(`select 1 from pg_trigger where tgname='arena_guard_web_write'
    and tgrelid in ('guest_issue'::regclass,'guest_flow'::regclass,'guest_ip_issue'::regclass) and tgenabled='O'`)).rowCount, 3);
});

test("public access, blocked cookies, failed attendance and invalid origins cannot create an owner", async () => {
  assert.deepEqual(await status(""), { kind: "anonymous" });
  const start = { action: "start", requestId: randomUUID() };
  assert.equal((await POST(request("", start))).status, 409);
  assert.equal((await POST(request("__Secure-better-auth.session_token=invalid", { action: "prepare" }))).status, 409);
  const probe = await prepare();
  const forged = request(probe, start);
  forged.headers.set("x-forwarded-for", "192.0.2.123");
  forged.headers.delete(guestSourceHeader);
  assert.equal((await POST(forged.clone())).status, 503);
  forged.headers.set(guestSourceHeader, "a".repeat(43) + "." + "b".repeat(43));
  assert.equal((await POST(forged)).status, 503);
  const cross = request(probe, start);
  cross.headers.set("origin", "https://other.example.test");
  assert.equal((await POST(cross)).status, 403);
  await oracle.query("alter table point_ledger add constraint reject_daily check(type <> 'DAILY')");
  try {
    assert.equal((await POST(request(probe, start))).status, 503);
  } finally {
    await oracle.query("alter table point_ledger drop constraint reject_daily");
  }
  for (const table of ["user", "session", "point_ledger", "guest_issue", "guest_ip_issue", "player_profile", "nickname_issuance"]) {
    assert.equal((await oracle.query('select 1 from "' + table + '"')).rowCount, 0);
  }
});

test("one atomic KST claim, manual next day and server-side permission boundaries", async () => {
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  const p = await openGuest();
  assert.equal((await POST(request(p.cookie, { action: "google" }, p.scope))).status, 503);
  process.env.GOOGLE_CLIENT_ID = clientId;
  process.env.GOOGLE_CLIENT_SECRET = clientSecret;
  const first = await snapshot(p.id);
  assert.ok(first.nickname);
  assert.deepEqual(first, { nickname: first.nickname, guest_state: "active", points: 10, reserved_payout: 0,
    rankings_public: true, sessions: 1, ledger: ["DAILY"], attendance: 1, links: 0 });
  const other = await prepare();
  assert.equal((await POST(request(other, p.start))).status, 409);
  assert.equal((await POST(request(p.cookie, p.start))).status, 200);
  assert.equal(await getAdminSession(new Headers({ cookie: p.cookie })), null);
  for (const body of [{ nickname: "관중100" }, { rankingsPublic: false }]) {
    assert.equal((await profileRequest(request(p.cookie, body, p.scope, "/api/profile"))).status, 403);
  }
  for (const action of ["update-user", "link-social", "sign-in/social", "sign-out"]) {
    const response = await auth(request(p.cookie, { provider: "google" }, p.scope, "/api/auth/" + action));
    assert.ok([403, 404].includes(response.status));
  }
  assert.deepEqual(await snapshot(p.id), first);
  const wallet = await (await walletRequest(request(p.cookie))).json();
  assert.ok(wallet.guest && wallet.claimedToday);
  assert.equal(wallet.points, 10);
  const claim = (time: number, date: string) => database().transaction(tx =>
    claimDaily(tx, p.login, date, async () => new Date(time)));
  const midnight = Date.parse(wallet.nextMidnight);
  assert.equal((await claim(midnight - 1, wallet.date)).status, "already_claimed");
  assert.equal((await claim(midnight, wallet.date)).status, "expired");
  const next = new Date(midnight + 9 * 3600000).toISOString().slice(0, 10);
  const results = await Promise.all([claim(midnight, next), claim(midnight, next)]);
  assert.deepEqual(results.map(r => r.status).sort(), ["already_claimed", "claimed"]);
  assert.equal((await snapshot(p.id)).points, 20);
});

test("verified promotion preserves identity, rejects replay and races one refund", async () => {
  const p = await openGuest();
  const before = await snapshot(p.id);
  const unverified = await authorize(p, "new", undefined, false);
  assert.match((await unverified(p.cookie)).headers.get("location")!, /error/);
  assert.deepEqual(await snapshot(p.id), before);
  const finish = await authorize(p, "new");
  const other = await openGuest();
  assert.match((await finish(other.cookie)).headers.get("location")!, /error/);
  const bet = await pendingBet(p.id);
  const [a, b] = await Promise.all([finish(p.cookie), finish(p.cookie), settlePending(database()), settlePending(database())]);
  const success = [a, b].filter(response => response.headers.get("location") === "/auth/return");
  assert.equal(success.length, 1);
  const cookie = cookies(success[0], p.cookie);
  assert.equal((await status(cookie)).kind, "member");
  assert.equal((await walletRequest(request(p.cookie))).status, 401);
  assert.match((await finish(p.cookie)).headers.get("location")!, /error/);
  assert.equal((await walletRequest(request(p.cookie, { date: "2026-12-18" }, p.scope))).status, 401);
  assert.equal((await walletRequest(request(cookie, { date: "2026-12-18" }, p.scope))).status, 409);
  assert.deepEqual(await snapshot(p.id), { ...before, guest_state: "member", links: 1, ledger: ["DAILY", "REFUND"] });
  assert.equal((await oracle.query("select 1 from point_ledger where user_id=$1 and reference_id=$2 and type='REFUND'", [p.id, bet])).rowCount, 1);
  const collision = await authorize(other, "different", "new@example.test");
  assert.match((await collision(other.cookie)).headers.get("location")!, /error/);
  assert.equal((await snapshot(other.id)).guest_state, "active");

  const start = await auth(request("", { provider: "google", callbackURL: "/auth/return", disableRedirect: true },
    undefined, "/api/auth/sign-in/social"));
  assert.equal(start.status, 200);
  const ordinary = authorization(new URL((await start.json()).url), "new", "new@example.test", true);
  const result = await ordinary(cookies(start));
  assert.equal(result.headers.get("location"), "/auth/return");
  assert.equal((await getAuthenticatedSession(new Headers({ cookie: cookies(result) })))?.user.id, p.id);
});

async function compare(player: Player, subject: string) {
  const finish = await authorize(player, subject);
  const response = await finish(player.cookie);
  assert.equal(response.headers.get("location"), "/auth/return");
  assert.equal(response.headers.has("set-cookie"), false);
  assert.match((await finish(player.cookie)).headers.get("location")!, /error/);
  const data = await status(player.cookie);
  assert.equal(data.kind, "guest");
  assert.deepEqual(Object.keys(data.pending).sort(), ["expiresAt", "guestPoints", "id", "memberPoints"]);
  assert.doesNotMatch(JSON.stringify(data), /@|email|subject|session|token|userId|memberId/i);
  return data.pending;
}

async function seedMember(subject: string) {
  const id = randomUUID();
  await oracle.query(`insert into "user"(id,name,email,points) values($1,'Fixture',$2,81)`, [id, subject + "@example.test"]);
  await oracle.query(`insert into account(id,account_id,provider_id,user_id,updated_at) values($1,$2,'google',$1,now())`, [id, subject]);
  return id;
}

test("existing member requires live confirmation, separate wallets and single same-browser return", async () => {
  const memberId = await seedMember("return");
  const p = await openGuest();
  const another = await openGuest();
  const before = await snapshot(p.id);
  const decide = (id: string, action = "confirm", player = p) => POST(request(player.cookie, { action, id }, player.scope));
  const first = await compare(p, "return");
  assert.deepEqual([first.guestPoints, first.memberPoints], [10, 81]);
  assert.equal((await decide(first.id, "confirm", another)).status, 409);
  assert.equal((await decide(first.id, "cancel")).status, 200);
  assert.equal((await decide(first.id)).status, 409);
  const stale = await compare(p, "return");
  await oracle.query("update guest_flow set expires_at=now() where confirmation_id=$1", [stale.id]);
  assert.equal((await decide(stale.id)).status, 409);
  assert.equal((await status(p.cookie)).pending, undefined);
  assert.deepEqual(await snapshot(p.id), before);
  assert.equal((await oracle.query("select 1 from session where user_id=$1", [memberId])).rowCount, 0);
  const pending = await compare(p, "return");
  const bet = await pendingBet(p.id);
  const responses = await Promise.all([decide(pending.id), decide(pending.id)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const switched = cookies(responses.find(r => r.ok)!, p.cookie);
  assert.equal((await status(switched)).kind, "member");
  assert.equal((await walletRequest(request(p.cookie))).status, 401);
  assert.equal((await decide(pending.id)).status, 409);
  const copiedReturn = switched.split("; ").find(item => item.startsWith("__Host-arena-return="))!;
  assert.equal((await POST(request(copiedReturn, { action: "resume" }))).status, 409);
  assert.equal((await walletRequest(request(copiedReturn))).status, 401);
  assert.equal((await snapshot(p.id)).guest_state, "held");
  assert.equal((await snapshot(p.id)).sessions, 0);
  assert.equal((await snapshot(p.id)).points, 9);
  assert.equal(await settlePending(database()), 0);
  assert.equal((await snapshot(memberId)).points, 81);
  assert.equal((await snapshot(p.id)).points, 10);
  assert.equal((await oracle.query("select 1 from point_ledger where user_id=$1 and reference_id=$2", [p.id, bet])).rowCount, 1);
  const out = await auth(request(switched, {}, undefined, "/api/auth/sign-out"));
  assert.equal(out.status, 200);
  const held = cookies(out, switched);
  assert.deepEqual(await status(held), { kind: "held" });
  assert.equal((await POST(request(copiedReturn, { action: "resume" }))).status, 409);
  assert.deepEqual(await (await POST(request(held, { action: "prepare" }))).json(), { kind: "held" });
  assert.deepEqual(await (await POST(request(held, p.start))).json(), { kind: "held" });
  assert.equal((await walletRequest(request(switched))).status, 401);
  assert.equal((await POST(request("", { action: "resume" }))).status, 409);
  assert.equal((await POST(request(held, { action: "resume" }))).status, 409);
  const issues = await issuanceCounts();
  const staged = cookies(await POST(request(held, { action: "prepare-resume" })), held);
  assert.equal((await status(staged)).kind, "held");
  const resume = () => POST(request(staged, { action: "resume" }));
  const attempts = await Promise.all([resume(), resume()]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  // Simulate dropping the entire resume response, including its Set-Cookie.
  const current = staged;
  assert.equal((await resume()).status, 409);
  assert.equal((await status(current)).kind, "guest");
  const restored = await status(current);
  assert.notEqual(restored.scope, p.scope);
  assert.deepEqual(await issuanceCounts(), issues);
  assert.equal((await snapshot(p.id)).sessions, 1);
  assert.equal((await status(held)).kind, "anonymous");
  assert.equal((await POST(request(held, { action: "prepare-resume" }))).status, 409);
  assert.equal((await POST(request(current, { action: "touch" }, p.scope))).status, 409);
  await oracle.query(`update "user" set guest_last_active_at=now()-interval '89 days' where id=$1`, [p.id]);
  assert.equal((await POST(request(current, { action: "touch" }, restored.scope))).status, 200);
  assert.equal((await oracle.query(`select 1 from "user" where id=$1 and guest_last_active_at > now()-interval '1 minute'`, [p.id])).rowCount, 1);
  assert.equal((await walletRequest(request(p.cookie))).status, 401);
  assert.deepEqual(await snapshot(p.id), { ...before, ledger: ["DAILY", "REFUND"] });
});

test("wall-time expiry refuses active and held cookies before cleanup, retries without touching pending work", async () => {
  const active = await openGuest();
  const held = await openGuest();
  await seedMember("expire");
  const pending = await compare(held, "expire");
  const confirmed = await POST(request(held.cookie, { action: "confirm", id: pending.id }, held.scope));
  const switched = cookies(confirmed, held.cookie);
  const out = await auth(request(switched, {}, undefined, "/api/auth/sign-out"));
  const previous = cookies(out, switched);
  const ids = [active.id, held.id];
  await oracle.query(`update "user" set guest_last_active_at=clock_timestamp()-interval '2160 hours'+interval '5 seconds'
    where id=any($1)`, [ids]);
  assert.equal((await status(active.cookie)).kind, "guest");
  assert.equal((await status(previous)).kind, "held");
  const attempt = await authorize(active, "late");
  const bet = await pendingBet(active.id);
  await oracle.query(`insert into marquee_order(user_id,request_id,nickname,message,price,status,accepted_at)
    values ($1,gen_random_uuid(),'관중31','응원',30,'WAITING',now())`, [held.id]);
  await oracle.query(`update "user" set guest_last_active_at=clock_timestamp()-interval '2160 hours' where id=any($1)`, [ids]);
  assert.equal((await walletRequest(request(active.cookie))).status, 401);
  assert.equal((await POST(request(previous, { action: "resume" }))).status, 409);
  assert.match((await attempt(active.cookie)).headers.get("location")!, /error/);
  const ledger = async () => (await oracle.query("select * from point_ledger where user_id=any($1) order by id", [ids])).rows;
  const originalLedger = await ledger();
  await oracle.query(`alter table "user" add constraint fail_cleanup check(guest_state <> 'expired') not valid`);
  try {
    await assert.rejects(database().transaction(expireGuests));
  } finally {
    await oracle.query(`alter table "user" drop constraint fail_cleanup`);
  }
  assert.equal((await snapshot(active.id)).sessions, 1);
  assert.equal((await walletRequest(request(active.cookie))).status, 401);
  await database().transaction(expireGuests);
  await database().transaction(expireGuests);
  assert.equal((await oracle.query(`select 1 from "user" where id=any($1) and guest_state='expired'
    and guest_return_hash is null and guest_browser_hash is null`, [ids])).rowCount, 2);
  assert.equal((await oracle.query("select 1 from session where user_id=any($1)", [ids])).rowCount, 0);
  assert.equal((await oracle.query("select 1 from guest_flow where session_id=$1", [active.login.session.id])).rowCount, 0);
  assert.equal((await oracle.query("select 1 from bets where id=$1 and user_id=$2 and status='PENDING'", [bet, active.id])).rowCount, 1);
  assert.equal((await oracle.query("select 1 from marquee_order where user_id=$1 and status='WAITING'", [held.id])).rowCount, 1);
  assert.deepEqual(await ledger(), originalLedger);
  assert.equal(await settlePending(database()), 0);
  assert.equal((await snapshot(active.id)).points, 10);
  assert.deepEqual((await snapshot(active.id)).ledger, ["DAILY", "REFUND"]);
  assert.equal((await POST(request(previous, { action: "resume" }))).status, 409);
});

test("browser quotas cover different accounts, skip cached calls and ignore forged IPs", async () => {
  const p = await openGuest();
  const other = await openGuest();
  const independent = await openGuest();
  await oracle.query(`update "user" set points=90 where id=any($1)`, [[p.id, other.id, independent.id]]);
  let time = Date.parse("2026-12-18T02:00:00Z");
  const reviews = createMarqueeReviews(database(), () => new Date(time));
  const claim = (player: Player, n: number, browserHash = p.login.user.browserHash!) =>
    reviews.claim({ ...player.login, browserHash }, {
      message: "응원" + n, expectedPrice: 30, requestId: randomUUID(),
    }, { model: "fixture", policy: "local", configured: true });
  assert.equal((await claim(p, 1)).kind, "start");
  assert.equal((await claim(p, 1)).kind, "join");
  assert.equal((await claim(p, 2)).kind, "start");
  assert.deepEqual((await Promise.all([claim(other, 3), claim(other, 4)])).map(c => c.kind).sort(), ["limited", "start"]);
  time += 61_000;
  const daily = await claim(independent, 5);
  assert.equal(daily.kind, "limited");
  assert.equal(daily.retryAtMs, Date.parse("2026-12-18T15:00:00Z"));
  assert.equal((await claim(independent, 5, independent.login.user.browserHash!)).kind, "start");
  assert.equal((await oracle.query("select 1 from marquee_review_call where browser_hash=$1", [p.login.user.browserHash])).rowCount, 3);
  const browser = p.cookie.split("; ").find(item => item.startsWith("__Host-arena-browser="))!;
  await oracle.query("update guest_issue set attempts=3 where browser_hash=$1", [p.login.user.browserHash]);
  const probe = await prepare(browser);
  const start = request(probe, { action: "start", requestId: randomUUID() });
  start.headers.set("x-forwarded-for", "192.0.2.2");
  assert.equal((await POST(start)).status, 429);
  assert.equal((await snapshot(p.id)).sessions, 1);
  assert.equal((await status((await openGuest()).cookie)).kind, "guest");
});

async function issuanceCounts() {
  return (await oracle.query(`select (select count(*)::int from "user") owners,
    (select count(*)::int from point_ledger where type='DAILY') claims,
    (select sum(attempts)::int from guest_issue) browser,
    (select count(*)::int from guest_ip_issue) ip`)).rows[0];
}

test("member expiry releases only the bound guest, including concurrent tabs and a lost response", async () => {
  const member = await seedMember("timeout");
  const p = await openGuest();
  const previous = await snapshot(p.id);
  const { id } = await compare(p, "timeout");
  const switched = cookies(await POST(request(p.cookie, { action: "confirm", id }, p.scope)), p.cookie);
  const pair = switched.split("; ").filter(c => c.startsWith("__Host-arena-")).join("; ");
  assert.equal((await status(pair)).kind, "anonymous");
  assert.equal((await POST(request(pair, { action: "prepare-resume" }))).status, 409);
  const totals = await issuanceCounts();
  await oracle.query("update session set expires_at=(now() at time zone 'UTC')-interval '1 second' where user_id=$1", [member]);
  assert.deepEqual(await status(switched), { kind: "held" });
  const tabs = await Promise.all([switched, pair].map(async cookie =>
    cookies(await POST(request(cookie, { action: "prepare-resume" })), cookie)));
  const attempts = await Promise.all(tabs.map(cookie => POST(request(cookie, { action: "resume" }))));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  const [a, b] = await Promise.all(tabs.map(status));
  assert.equal(a.kind, "guest");
  assert.equal(a.scope, b.scope);
  assert.notEqual(a.scope, p.scope);
  assert.equal((await walletRequest(request(p.cookie))).status, 401);
  assert.equal((await walletRequest(request(pair))).status, 401);
  assert.deepEqual(await snapshot(p.id), previous);
  assert.deepEqual(await issuanceCounts(), totals);
});

async function promote(p: Player, subject: string) {
  const response = await (await authorize(p, subject))(p.cookie);
  assert.equal(response.headers.get("location"), "/auth/return");
  const cookie = cookies(response, p.cookie);
  const member = await status(cookie);
  assert.equal(member.kind, "member");
  return { cookie, scope: member.scope as string };
}

test("third browser issue succeeds only once, upgraded accounts never resume and logout does not issue", async () => {
  const before = await issuanceCounts();
  let previous = "";
  let hash = "";
  for (let i = 0; i < 3; i++) {
    const p = await openGuest(previous);
    hash ||= p.login.user.browserHash!;
    assert.ok(hash === p.login.user.browserHash);
    const member = await promote(p, "quota" + i);
    previous = cookies(await auth(request(member.cookie, {}, undefined, "/api/auth/sign-out")), member.cookie);
    assert.deepEqual(await status(previous), { kind: "anonymous" });
    assert.equal((await POST(request(previous, { action: "prepare-resume" }))).status, 409);
    assert.equal((await walletRequest(request(p.cookie))).status, 401);
  }
  const totals = await issuanceCounts();
  for (const key of ["owners", "claims", "browser", "ip"]) assert.equal(totals[key], before[key] + 3);
  const probe = await prepare(previous);
  const retry = () => POST(request(probe, { action: "start", requestId: randomUUID() }));
  const { rows: [first] } = await oracle.query("select issued_at from guest_issue where browser_hash=$1", [hash]);
  for (const response of await Promise.all([retry(), retry()])) {
    assert.equal(response.status, 429);
    const body = await response.json();
    assert.equal(body.retryAtMs, +first.issued_at + 86_400_000);
    assert.equal(Number(response.headers.get("retry-after")), Math.ceil((body.retryAtMs - body.serverTimeMs) / 1000));
  }
  assert.deepEqual(await issuanceCounts(), totals);
  await oracle.query("update guest_issue set issued_at=now()-interval '24 hours' where browser_hash=$1", [hash]);
  const final = await Promise.all([retry(), retry()]);
  assert.deepEqual(final.map(r => r.status).sort(), [200, 409]);
  assert.equal((await issuanceCounts()).claims, totals.claims + 1);
  assert.equal((await oracle.query("select attempts from guest_issue where browser_hash=$1", [hash])).rows[0].attempts, 1);
});

test("only 30 new guests per rolling IP hour, even across concurrent browsers, replays and cleanup", async () => {
  const ip = "203.0.113.82";
  const hash = guestSourceProof(ip).split(".")[0];
  async function attempt() {
    const probe = await prepare();
    const body = { action: "start", requestId: randomUUID() };
    return (address = ip) => {
      const start = request(probe, body);
      start.headers.set(guestSourceHeader, guestSourceProof(address));
      start.headers.set("x-forwarded-for", "198.51.100.245");
      return POST(start);
    };
  }
  const saturated = await openGuest();
  const browser = saturated.cookie.split("; ").find(c => c.startsWith("__Host-arena-browser="))!;
  const { rows: [quota] } = await oracle.query(
    "update guest_issue set attempts=3 where browser_hash=$1 returning issued_at", [saturated.login.user.browserHash]);
  const both = request(await prepare(browser), { action: "start", requestId: randomUUID() });
  both.headers.set(guestSourceHeader, guestSourceProof(ip));
  const before = await issuanceCounts();
  const replay = await attempt();
  const initial = await (await replay()).json();
  assert.equal(initial.kind, "guest");
  for (let i = 1; i < 29; i++) assert.equal((await (await attempt())()).status, 200);
  const contenders = await Promise.all([attempt(), attempt(), attempt()]);
  const results = await Promise.all(contenders.map(run => run()));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 429, 429]);
  const totals = await issuanceCounts();
  for (const key of ["owners", "claims", "browser", "ip"]) assert.equal(totals[key], before[key] + 30);
  const history = await oracle.query("select id, issued_at from guest_ip_issue where ip_hash=$1 order by issued_at", [hash]);
  assert.equal(history.rowCount, 30);
  const denied = results.findIndex(r => r.status === 429);
  const limit = await results[denied].json();
  assert.equal(limit.code, "GUEST_LIMIT");
  assert.equal(limit.retryAtMs, +history.rows[0].issued_at + 3_600_000);
  assert.equal(+results[denied].headers.get("retry-after")!, Math.ceil((limit.retryAtMs - limit.serverTimeMs) / 1000));
  const combined = await POST(both);
  assert.equal(combined.status, 429);
  assert.equal((await combined.json()).retryAtMs, +quota.issued_at + 86_400_000);
  assert.equal((await (await replay()).json()).scope, initial.scope);
  assert.deepEqual(await issuanceCounts(), totals);
  assert.equal((await contenders[denied]("203.0.113.83")).status, 200);
  const next = await attempt();
  assert.equal((await next()).status, 429);
  await oracle.query("update guest_ip_issue set issued_at=now()-interval '60 minutes' where id=$1", [history.rows[0].id]);
  assert.equal((await next()).status, 200);
  assert.equal((await (await attempt())()).status, 429);
  await database().transaction(expireGuests);
  assert.equal((await oracle.query("select 1 from guest_ip_issue where ip_hash=$1", [hash])).rowCount, 30);
  assert.equal((await issuanceCounts()).claims, totals.claims + 2);
});

const midnight = Date.parse("2027-01-02T00:00:00+09:00");
function reviewFixture(start: number) {
  let now = start;
  let calls = 0;
  const clock = () => new Date(now);
  const service = createMarqueeService(createMarqueeStore(database(), clock), createMarqueeReviews(database(), clock), {
    model: "fixture", policy: "local", configured: true,
    async review(message) {
      calls++;
      if (message === "승인") return "APPROVED";
      return message === "장애" ? "UNAVAILABLE" : "HARASSMENT";
    },
  });
  return {
    calls: () => calls,
    at(time: number) { now = time; },
    cancel(player: Player, orderId: string) {
      return personalMarquee(request(player.cookie, { orderId }, player.scope), "cancel",
        { session: pointSession, service: () => service });
    },
    purchase(player: { cookie: string; scope: string }, message: string, requestId = randomUUID()) {
      return personalMarquee(request(player.cookie, { requestId, message, expectedPrice: 30 }, player.scope),
        "purchase", { session: pointSession, service: () => service });
    },
  };
}

async function reviewState(id: string) {
  return (await oracle.query(`select points,
    (select count(*)::int from point_ledger where user_id=$1) ledger,
    (select count(*)::int from marquee_order where user_id=$1) orders,
    (select count(*)::int from marquee_review where user_id=$1) reservations,
    (select count(*)::int from marquee_review_call where user_id=$1) calls
    from "user" where id=$1`, [id])).rows[0];
}

test("guest review cap leaves orders and ledger unchanged, allows cached orders and carries usage into promotion", async () => {
  const p = await openGuest();
  await oracle.query('update "user" set points=300 where id=$1', [p.id]);
  const initial = midnight - 3_600_000;
  const review = reviewFixture(initial);
  const approved = await review.purchase(p, "승인");
  assert.equal(approved.status, 200);
  const { order } = await approved.json();
  assert.equal((await review.cancel(p, order.id)).status, 200);
  const key = randomUUID();
  assert.equal((await review.purchase(p, "장애", key)).status, 503);
  assert.equal((await review.purchase(p, "장애", key)).status, 503);
  const race = await Promise.all([review.purchase(p, "하나"), review.purchase(p, "둘")]);
  assert.deepEqual(race.map(r => r.status).sort(), [422, 429]);
  const before = await reviewState(p.id);
  assert.deepEqual(before, { points: 300, ledger: 3, orders: 1, reservations: 1, calls: 3 });
  review.at(initial + 61_000);
  const limited = await review.purchase(p, "새 문구");
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { code: "REVIEW_LIMIT", serverTimeMs: initial + 61_000,
    dailyUntilMs: midnight, retryAtMs: midnight });
  assert.deepEqual(await reviewState(p.id), before);
  assert.equal((await review.purchase(p, "승인")).status, 200);
  assert.equal(review.calls(), 3);
  assert.deepEqual(await reviewState(p.id), { ...before, points: 270, ledger: 4, orders: 2 });
  const member = await promote(p, "review");
  assert.equal((await review.purchase(p, "무효")).status, 401);
  for (let i = 1; i <= 7; i++) {
    review.at(initial + i * 61_000);
    assert.equal((await review.purchase(member, "회원" + i)).status, 422);
  }
  const cap = await review.purchase(member, "열한 번째");
  assert.equal(cap.status, 429);
  assert.equal((await cap.json()).retryAtMs, midnight);
  assert.equal(review.calls(), 10);
  assert.deepEqual(await reviewState(p.id), { ...before, points: 270, calls: 10, ledger: 4, orders: 2 });
  review.at(initial + 86_400_000 - 1);
  assert.equal((await review.purchase(member, "승인")).status, 200);
  assert.equal(review.calls(), 10);
  review.at(initial + 86_400_000);
  assert.equal((await review.purchase(member, "승인")).status, 200);
  assert.equal(review.calls(), 11);
});

test("KST midnight clears the guest daily cap but preserves 60 seconds, separate member has its own allowance", async () => {
  const id = await seedMember("other-review");
  const p = await openGuest();
  await oracle.query('update "user" set points=90 where id=$1', [p.id]);
  const review = reviewFixture(midnight - 3000);
  for (let i = 1; i <= 3; i++) assert.equal((await review.purchase(p, "응원" + i)).status, 422);
  for (const offset of [-1, 0, 56_999]) {
    review.at(midnight + offset);
    const limited = await review.purchase(p, "아직");
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), { code: "REVIEW_LIMIT", serverTimeMs: midnight + offset,
      dailyUntilMs: offset < 0 ? midnight : null, retryAtMs: midnight + 57_000 });
  }
  assert.equal(review.calls(), 3);
  review.at(midnight + 57_000);
  for (let i = 1; i <= 3; i++) assert.equal((await review.purchase(p, "다음" + i)).status, 422);
  const pending = await compare(p, "other-review");
  const switched = await POST(request(p.cookie, { action: "confirm", id: pending.id }, p.scope));
  const cookie = cookies(switched, p.cookie);
  const member = { cookie, scope: (await status(cookie)).scope };
  for (let i = 0; i < 10; i++) {
    review.at(midnight + 57_000 + Math.floor(i / 3) * 60_000);
    assert.equal((await review.purchase(member, "응원" + i)).status, 422);
  }
  assert.equal((await review.purchase(member, "마지막")).status, 429);
  assert.equal(review.calls(), 16);
  assert.deepEqual(await reviewState(id), { points: 81, ledger: 0, orders: 0, reservations: 0, calls: 10 });
  assert.deepEqual(await reviewState(p.id), { points: 90, ledger: 1, orders: 0, reservations: 0, calls: 6 });
});
