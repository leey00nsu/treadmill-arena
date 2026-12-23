import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { drizzle } from "drizzle-orm/node-postgres";
import { profileRequest } from "../src/app/api/profile/handler";
import { rankingsRequest } from "../src/app/api/rankings/handler";
import * as schema from "../src/shared/db/schema";

const origin = "http://localhost:3000";
process.env.BETTER_AUTH_URL = origin;
const now = Date.parse("2026-12-13T15:00:00.000Z"); // Monday midnight, Seoul.
const version = "a".repeat(64);
const login = (id: string) => ({ user: { id }, session: { token: "secret-" + id, expiresAt: new Date(now + 3600000) } });
const a = login("a");
const b = login("b");
type Login = (ReturnType<typeof login> & { guest?: boolean }) | null;

function unavailable(): never { throw new Error("private"); }

async function get(query = "", account: Login = null, database: NonNullable<Parameters<typeof rankingsRequest>[1]>["database"] = unavailable) {
  const response = await rankingsRequest(new Request(origin + "/api/rankings?" + query), {
    database, session: async () => account, now: () => now,
  });
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  return { status: response.status, data: await response.json() };
}

test("공개 행과 본인 기록만 투영하고 비로그인·다른 계정에 개인 필드를 남기지 않는다", async t => {
  const db = drizzle.mock({ schema });
  const database = () => db;
  const row = {
    version, total: 1, mine: false, visible: true, nickname: "우승자", avatar: "avatar-cap", title: "title-beast",
    ownsTitle: true, ownsAvatar: false, rank: 1, position: 1, score: 0.6, wins: 6, losses: 4,
    userId: "private", email: "private", image: "private", points: 100, amount: 99, racerId: "private",
  };
  let rows: object[] = [row];
  t.mock.method(db, "execute", async () => ({ rows }));
  const guest = await get("", null, database);
  const entry = { nickname: "우승자", avatar: "avatar-cap", title: "title-beast", rank: 1, score: 0.6, wins: 6, losses: 4 };
  assert.deepEqual(guest, { status: 200, data: {
    category: "hitRate", period: "week", page: 1, pageSize: 20, startsAt: new Date(now).toISOString(),
    asOf: new Date(now).toISOString(), version, total: 1, items: [entry], me: null,
  } });
  rows = [row, { ...row, mine: true }];
  assert.deepEqual((await get("", a, database)).data.me, { ...entry, position: 1, status: "ranked", remaining: 0 });
  rows = [row, { ...row, mine: true, visible: false, position: null, rank: null, avatar: "avatar-tycoon",
    ownsTitle: false, nickname: "비공개", wins: 0, losses: 9 }];
  assert.deepEqual((await get("", b, database)).data, { ...guest.data, me: {
    nickname: "비공개", avatar: "default", rank: null, position: null, score: 0, wins: 0, losses: 9,
    status: "private", remaining: 1,
  } });
  rows = [{ ...row, score: 2 }];
  for (const category of ["cheers", "achievements", "streak"]) {
    const { data } = await get("category=" + category + "&period=month", null, database);
    assert.equal(data.startsAt, "2026-11-30T15:00:00.000Z");
    assert.deepEqual(data.items, [{ nickname: "우승자", avatar: "avatar-cap", title: "title-beast", rank: 1, score: 2 }]);
  }
  rows = [{ mine: null, version, total: 0 }];
  const empty = await get("period=all", null, database);
  assert.equal(empty.status, 200);
  assert.equal(empty.data.startsAt, null);
  assert.deepEqual(empty.data.items, []);
  assert.equal(empty.data.me, null);
});

test("부정확한 기준·이전 주·조회 실패는 빈 목록과 구분한다", async () => {
  const stamp = new Date(now).toISOString();
  for (const query of ["category=balance", "category=points&category=points", "category=points&userId=a",
    "category=points&period=year", "period=year", "page=1&page=2", "page=0", "page=-1", "page=01",
    "page=1.1", "page=2", "page=99999999999", "userId=a", "asOf=" + stamp, "version=" + version,
    "asOf=" + stamp + "&version=bogus", "asOf=2026-02-30T00:00:00.000Z&version=" + version,
    "asOf=2026-12-13T15:00:00.001Z&version=" + version]) {
    assert.deepEqual(await get(query), { status: 400, data: { code: "INVALID_REQUEST" } });
  }
  assert.deepEqual(await get("page=2&asOf=2026-12-13T14:59:59.999Z&version=" + version),
    { status: 409, data: { code: "RANKINGS_CHANGED" } });
  assert.deepEqual(await get(), { status: 503, data: { code: "RANKINGS_UNAVAILABLE" } });
});

test("공개 설정은 본인·동일 출처·유효한 세션 범위와 명시적 boolean 하나만 받는다", async () => {
  const current = { ...a, session: { ...a.session, expiresAt: new Date(Date.now() + 60000) } };
  const scope = createHash("sha256").update("wallet:" + a.session.token).digest("base64url");
  const valid = { rankingsPublic: false };
  let accesses = 0;
  async function write(account: Login, body: unknown, source = origin, expected: string | null = scope) {
    const headers = new Headers({ origin: source, "content-type": "application/json" });
    if (expected) headers.set("x-wallet-scope", expected);
    const response = await profileRequest(new Request(origin + "/api/profile", {
      method: "POST", headers, body: JSON.stringify(body),
    }), { session: async () => account, database: () => { accesses++; return unavailable(); } });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    return response.status;
  }
  assert.equal(await write(null, valid), 401);
  assert.equal(await write({ ...a, session: { ...a.session, expiresAt: new Date(0) } }, valid), 401);
  assert.equal(await write(current, valid, "https://other.invalid"), 403);
  assert.equal(await write(current, valid, origin, null), 400);
  assert.equal(await write({ ...b, session: { ...b.session, expiresAt: current.session.expiresAt } }, valid), 409);
  for (const body of [null, false, [], { ...valid, userId: "b" }, { ...valid, nickname: "이름" },
    ...[0, 1, "false", null, {}, []].map(rankingsPublic => ({ rankingsPublic }))]) {
    assert.equal(await write(current, body), 400);
  }
  for (const key of ["bettingProfitPublic", "holdingsPublic"]) {
    const setting = { [key]: true };
    assert.equal(await write(current, setting), 400);
    assert.equal(await write(current, { [key]: false }), 400);
    assert.equal(await write({ ...current, guest: true }, setting), 403);
    assert.equal(await write(current, setting, "https://other.invalid"), 403);
    assert.equal(await write(current, setting, origin, null), 400);
    for (const invalid of [0, 1, "true", null, {}, []]) assert.equal(await write(current, { [key]: invalid }), 400);
    assert.equal(await write(current, { ...valid, ...setting }), 400);
  }
  assert.equal(accesses, 0);
  assert.equal(await write(current, valid), 503);
  assert.equal(accesses, 1);
});

test("포인트 공개 응답에는 해당 기간의 금액만, 본인 응답에는 상태와 남은 승패만 추가한다", async t => {
  const db = drizzle.mock({ schema });
  const database = () => db;
  const row = {
    version, total: 1, mine: false, visible: true, nickname: "선수", rank: 1, position: 1, score: 15,
    decisions: 10, wins: 6, losses: 4, points: 999, stake: 10, email: "private", token: "private",
    holdingsPublic: false, bettingProfitPublic: true, userId: "private", payout: 30, ledger: ["private"],
  };
  let rows: object[] = [row];
  t.mock.method(db, "execute", async () => ({ rows }));
  for (const period of ["week", "month", "all"]) {
    const query = "category=points&period=" + period;
    const score = period === "all" ? 0 : 15;
    rows = [{ ...row, score }];
    const entry = { nickname: "선수", avatar: "default", rank: 1, score };
    const result = await get(query, null, database);
    assert.deepEqual(result, { status: 200, data: {
      category: "points", period, page: 1, pageSize: 20, asOf: new Date(now).toISOString(),
      startsAt: period === "all" ? null : period === "week" ? new Date(now).toISOString() : "2026-11-30T15:00:00.000Z",
      version, total: 1, items: [entry], me: null,
    } });
    assert.deepEqual(await get(query, { ...a, guest: true }, database), result);
    rows.push({ ...row, score, mine: true });
    assert.deepEqual((await get(query, a, database)).data, { ...result.data, me: {
      ...entry, position: 1, status: "ranked", remaining: 0,
    } });
    rows[1] = { ...row, mine: true, nickname: "본인", score: period === "all" ? 101 : -5,
      visible: false, decisions: 9, rank: null, position: null };
    assert.deepEqual((await get(query, b, database)).data, { ...result.data, me: {
      nickname: "본인", avatar: "default", score: period === "all" ? 101 : -5,
      position: null, rank: null, status: "private", remaining: 1,
    } });
  }
  rows = [{ ...row, score: Number.MAX_SAFE_INTEGER + 1 }];
  assert.deepEqual(await get("category=points", a, database), { status: 503, data: { code: "RANKINGS_UNAVAILABLE" } });
});
