import assert from "node:assert/strict";
import test from "node:test";
import { walletRequest } from "../src/app/api/wallet/handler";
import { dailyStatus } from "../src/entities/wallet/day";
import { parseWalletCursor, signedAmount } from "../src/entities/wallet/store";

test("point changes require positive int4 units and derive the sign from direction", () => {
  assert.equal(signedAmount({ direction: "credit", amount: 2_147_483_647 }), 2_147_483_647);
  assert.equal(signedAmount({ direction: "debit", amount: 7 }), -7);
  for (const amount of [0, -1, 1.5, NaN, Infinity, 2_147_483_648]) {
    for (const direction of ["credit", "debit"] as const) {
      assert.throws(() => signedAmount({ direction, amount }), { code: "INVALID_CHANGE" });
    }
  }
});

test("ledger cursors preserve positive int8 IDs without number rounding", () => {
  for (const id of ["1", "9007199254740993", "9223372036854775807"]) {
    assert.equal(parseWalletCursor(id).toString(), id);
  }
  for (const cursor of ["", "0", "01", "-1", "+2", " 1", "1.5", "1e3", "9223372036854775808", "1".repeat(100)]) {
    assert.throws(() => parseWalletCursor(cursor), { code: "INVALID_CURSOR" });
  }
});

test("Seoul midnight resets attendance at 15:00 UTC, including across a year boundary", () => {
  const before = new Date("2026-12-12T14:59:59Z");
  const midnight = new Date("2026-12-12T15:00:00Z");
  assert.deepEqual(dailyStatus(before, null), {
    date: "2026-12-12", serverNow: "2026-12-12T14:59:59.000Z",
    nextMidnight: "2026-12-12T15:00:00.000Z", claimedToday: false,
  });
  assert.equal(dailyStatus(before, new Date("2026-12-11T15:00:00Z")).claimedToday, true);
  assert.deepEqual(dailyStatus(midnight, before), {
    date: "2026-12-13", serverNow: "2026-12-12T15:00:00.000Z",
    nextMidnight: "2026-12-13T15:00:00.000Z", claimedToday: false,
  });
  assert.equal(dailyStatus(midnight, midnight).claimedToday, true);
  assert.equal(dailyStatus(new Date("2026-12-31T14:59:59.999Z"), null).nextMidnight, "2026-12-31T15:00:00.000Z");
  assert.equal(dailyStatus(new Date("2026-12-31T15:00:00Z"), null).date, "2027-01-01");
});

test("wallet requests use the current session and reject forged fields before accessing points", async t => {
  const previous = process.env.BETTER_AUTH_URL;
  const origin = "http://localhost:3431";
  process.env.BETTER_AUTH_URL = origin;
  t.after(() => {
    if (previous === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = previous;
  });
  const day = dailyStatus(new Date("2026-12-12T12:00Z"), null);
  const calls: string[] = [];
  const api = {
    session: async (headers: Headers) => {
      const token = headers.get("cookie");
      return token ? { user: { id: "owner" }, session: { token, expiresAt: new Date() } } : null;
    },
    read: async ({ user }: { user: { id: string } }, cursor?: string) => {
      calls.push(`read ${user.id} ${cursor}`);
      return { ...day, points: 0, lastDailyClaimAt: null, entries: [], nextCursor: null };
    },
    claim: async ({ user }: { user: { id: string } }, date: string) => {
      calls.push(`claim ${user.id} ${date}`);
      if (date !== day.date) return { ...day, status: "expired", points: 0 } as const;
      return { ...day, status: "claimed", claimedToday: true, points: 10 } as const;
    },
  };
  async function request(status: number, query = "", body?: unknown, headers: Record<string, string> = {}) {
    const response = await walletRequest(new Request(origin + "/api/wallet" + (body ? "/daily" : "") + query, {
      method: body ? "POST" : "GET", body: JSON.stringify(body),
      headers: { origin, cookie: "session-a", "content-type": "application/json", ...headers },
    }), api);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const text = await response.text();
    assert.doesNotMatch(text, /owner|session-a|session-b/);
    return JSON.parse(text);
  }
  const body = { date: day.date };
  await request(401, "", undefined, { cookie: "" });
  await request(401, "", body, { cookie: "" });
  await request(403, "", body, { origin: "https://other.invalid" });
  for (const field of ["userId", "amount", "type", "role", "clock"]) {
    await request(400, "?" + field + "=1");
    await request(400, "", { ...body, [field]: 1 });
  }
  await request(400, "?cursor=1&cursor=2");
  await request(400, "?cursor=-1");
  await request(400, "?amount=10", body);
  await request(400, "", { date: "2026-02-30" });
  await request(400, "", body, { "content-type": "text/plain" });
  assert.deepEqual(calls, []);
  const { scope } = await request(200, "?cursor=123");
  const changed = { cookie: "session-b", "x-wallet-scope": scope };
  await request(409, "?cursor=1", undefined, changed);
  await request(409, "", body, changed);
  await request(409, "", { date: "2026-12-11" });
  await request(200, "", body, { "x-wallet-scope": scope });
  assert.deepEqual(calls, ["read owner 123", "claim owner 2026-12-11", "claim owner 2026-12-12"]);
  const failed = await walletRequest(new Request(origin), {
    ...api, session: async () => { throw new Error("internal"); },
  });
  assert.equal(failed.status, 503);
  assert.doesNotMatch(await failed.text(), /internal/);
});
