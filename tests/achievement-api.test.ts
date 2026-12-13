import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { test } from "node:test";
import { achievementsRequest } from "../src/app/api/achievements/handler";
import { achievements, visibleAchievements } from "../src/entities/achievements/catalog.server";
import { audienceCatalog, audienceItemId, publicCatalog, unreleasedRewards } from "../src/entities/collection/catalog";

const origin = "http://localhost:3000";
const login = { user: { id: "private" }, session: { token: "fixture", expiresAt: new Date(Date.now() + 60000) } };
const scope = createHash("sha256").update("wallet:" + login.session.token).digest("base64url");

test("missing, expired and changed sessions, cross-site requests and extra fields fail closed", async () => {
  process.env.BETTER_AUTH_URL = origin;
  const feature = { action: "feature", ids: ["intuition"] };
  async function check(status: number, code: string, body?: unknown, options: {
    session?: typeof login | null; scope?: string | null; query?: string; origin?: string;
  } = {}) {
    const headers = new Headers({ "content-type": "application/json", origin: options.origin ?? origin });
    if (options.scope !== null) headers.set("X-Wallet-Scope", options.scope ?? scope);
    const response = await achievementsRequest(new Request(origin + "/api/achievements" + (options.query ?? ""), {
      headers, method: body === undefined ? "GET" : "POST", body: JSON.stringify(body),
    }), {
      session: async () => options.session === undefined ? login : options.session,
      database: () => { throw new Error("private details"); },
    });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { code });
  }
  for (const body of [undefined, feature, { action: "claim" }]) {
    await check(401, "LOGIN_REQUIRED", body, { session: null });
    await check(401, "LOGIN_REQUIRED", body, { session: { ...login, session: { token: "old", expiresAt: new Date(0) } } });
    await check(409, "SESSION_CHANGED", body, { scope: "stale" });
    await check(400, "INVALID_REQUEST", body, { query: "?userId=other" });
    await check(503, "ACHIEVEMENTS_UNAVAILABLE", body);
    if (body) {
      await check(403, "INVALID_ORIGIN", body, { origin: "https://other.invalid" });
      await check(400, "INVALID_REQUEST", body, { scope: null });
    }
  }
  for (const body of [null, {}, [], { ...feature, userId: "other" }, { ...feature, ids: [1] },
    { ...feature, progress: 1 }, { ...feature, rewards: [] }, { action: "claim", userId: "other" },
    { action: "ack", id: "x", claimToken: "y" }]) await check(400, "INVALID_REQUEST", body);
});

const hidden = achievements.filter(goal => goal.category === "hidden");
function checkPublic(raw: string) {
  const source = raw.replace(/\\u([a-f0-9]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replaceAll('\\"', '"');
  // The existing physics renderer also names a collision tier "heavy".
  // Exclude just that tier's comparisons and threshold, never a data key.
  const keys = source.replace(/"heavy"([!=]==\w+(&&|\|\|)"max"|:\w+>=150\?"medium")/g, "");
  for (const goal of hidden) {
    assert.ok(!keys.includes(JSON.stringify(goal.id)), goal.id);
    for (const clue of [goal.name, goal.condition, ...goal.rewards.flatMap(item => [item.name, item.id])]) {
      assert.ok(!source.includes(clue), clue);
    }
  }
  for (const item of unreleasedRewards) {
    assert.ok(!source.includes(item.id) && !source.includes(item.name), item.name);
  }
}

test("public props and appearance IDs never identify a hidden reward, only its owner gets the mapping", () => {
  checkPublic(JSON.stringify([publicCatalog, audienceCatalog, visibleAchievements(new Set())]));
  for (const goal of hidden) {
    const unlocked = visibleAchievements(new Set([goal.id])).filter(item => item.category === "hidden" && "id" in item);
    assert.deepEqual(unlocked, [goal]);
    for (const reward of goal.rewards) {
      assert.equal(audienceItemId(reward.kind, reward.id, false), null);
      const art = audienceItemId(reward.kind, reward.id, true);
      assert.ok(art && art !== reward.id && art === reward.appearanceId);
      const appearance = audienceCatalog.find(item => item.id === art);
      assert.equal(appearance?.kind, reward.kind);
      assert.equal(appearance?.grade, reward.grade);
      checkPublic(JSON.stringify(appearance));
    }
  }
  for (const item of unreleasedRewards) assert.equal(audienceItemId(item.kind, item.id, true), null);
});

// Run against an explicitly supplied disposable loopback Next server to inspect
// actual HTML, embedded Flight data and the scripts loaded by each route.
const local = process.env.ACHIEVEMENT_TEST_ORIGIN;
if (local) test("guest HTML, serialized props, public scripts, sprite and API errors contain no hidden clues", async t => {
  assert.match(local, /^http:\/\/127\.0\.0\.1:\d+$/);
  const scripts = new Set<string>();
  async function inspect(path: string, status = 200) {
    const url = new URL(path, local);
    assert.equal(url.origin, local);
    const response = await fetch(url, { redirect: "error" });
    assert.equal(response.status, status, path);
    const raw = await response.text();
    checkPublic(raw);
    return raw;
  }
  for (const path of ["/", "/arena", "/shop", "/me"]) {
    const html = await inspect(path);
    for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)) scripts.add(match[1]);
    const flight: Response = await fetch(local + path, { headers: { RSC: "1" } });
    assert.equal(flight.status, 200);
    checkPublic(await flight.text());
  }
  assert.ok(scripts.size);
  // Include lazy chunks that were not referenced by an initial script tag.
  for (const file of await readdir(".next/static/chunks", { recursive: true })) {
    if (file.endsWith(".js")) scripts.add("/_next/static/chunks/" + file);
  }
  for (const path of scripts) await inspect(path);
  t.diagnostic("Checked " + scripts.size + " public scripts");
  await inspect("/pixel/collection.svg");
  for (const path of ["/api/achievements", "/api/collection"]) await inspect(path, 401);
});
