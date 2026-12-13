import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { googleRoleSync } from "../src/shared/auth/google-role-sync";
import { hasAdminAccess } from "../src/shared/auth/policy";

const adminEmail = "admin@example.test";
const allowlist = " , ADMIN@example.test , other@example.test";
const verifiedAdmin = { email: adminEmail, emailVerified: true, role: "admin" };

test("admin access requires a persisted admin role and a currently allowlisted verified email", () => {
  assert.equal(hasAdminAccess(null, allowlist), false);
  assert.equal(hasAdminAccess({ ...verifiedAdmin, role: "user" }, allowlist), false);
  assert.equal(hasAdminAccess({ ...verifiedAdmin, emailVerified: false }, allowlist), false);
  assert.equal(hasAdminAccess(verifiedAdmin), false);
  assert.equal(hasAdminAccess(verifiedAdmin, "other@example.test"), false);
  assert.equal(hasAdminAccess({ ...verifiedAdmin, email: " ADMIN@example.test " }, allowlist), true);
});

function cookieHeader(response: Response) {
  return response.headers.getSetCookie().map((cookie) => cookie.split(";", 1)[0]).join("; ");
}

test("Google signup and re-login sync from the current profile and ignore client roles", async (t) => {
  const previousAllowlist = process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = allowlist;
  t.after(() => {
    if (previousAllowlist === undefined) delete process.env.ADMIN_EMAILS;
    else process.env.ADMIN_EMAILS = previousAllowlist;
  });

  const origin = "http://localhost:3000";
  const db = { user: [], account: [], session: [], verification: [] };
  const prepared: string[] = [];
  const auth = betterAuth({
    baseURL: origin,
    secret: "local-auth-unit-test-session-signing-key",
    database: memoryAdapter(db),
    ...googleRoleSync("fixture-client", "fixture-client-secret", async userId => {
      assert.equal(db.session.length, prepared.length);
      prepared.push(userId);
    }),
    account: { accountLinking: { enabled: false } },
  });
  const context = await auth.$context;
  const post = (path: string, body: unknown, cookie = "") =>
    auth.handler(new Request(`${origin}/api/auth/${path}`, {
      method: "POST",
      headers: { origin, "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    }));

  let profile = { sub: "google-fixture-subject", name: "Fixture", email: adminEmail, email_verified: true };
  let pkceChallenge: string | null = null;
  // Keep the actual callback and state handling. Replace only the provider's network response.
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    assert.equal(String(input), "https://oauth2.googleapis.com/token");
    assert.equal(init.method, "POST");
    const form = new URLSearchParams(String(init.body));
    assert.equal(form.get("code"), "fixture-code");
    const verifier = form.get("code_verifier");
    assert.ok(verifier);
    assert.equal(createHash("sha256").update(verifier).digest("base64url"), pkceChallenge);

    const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(profile)).toString("base64url");
    const signature = createHmac("sha256", "local-provider-fixture-key")
      .update(`${header}.${payload}`).digest("base64url");
    return Response.json({ id_token: `${header}.${payload}.${signature}` });
  });

  async function signIn() {
    const start = await post("sign-in/social", {
      provider: "google",
      callbackURL: "/",
      disableRedirect: true,
      role: "admin",
    });
    assert.equal(start.status, 200);
    const providerURL = new URL((await start.json()).url);
    const state = providerURL.searchParams.get("state");
    assert.ok(state);
    assert.equal(providerURL.searchParams.get("code_challenge_method"), "S256");
    pkceChallenge = providerURL.searchParams.get("code_challenge");
    assert.ok(pkceChallenge);

    const callback = new URL("/api/auth/callback/google", origin);
    callback.search = new URLSearchParams({ state, code: "fixture-code" }).toString();
    const response = await auth.handler(new Request(callback, {
      headers: { cookie: cookieHeader(start) },
    }));
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/");
    const cookie = cookieHeader(response);
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });
    assert.ok(session);
    assert.equal(prepared.at(-1), session.user.id);
    assert.equal(prepared.length, db.session.length);
    return { user: session.user, cookie };
  }

  const signup = await signIn();
  assert.equal(signup.user.role, "admin");

  profile = { ...profile, email_verified: false };
  const unverifiedLogin = await signIn();
  assert.equal(unverifiedLogin.user.id, signup.user.id);
  assert.equal(unverifiedLogin.user.emailVerified, false);
  assert.equal(unverifiedLogin.user.role, "user");

  profile = { ...profile, name: "Updated Google name", email: "ordinary@example.test", email_verified: true };
  const ordinaryLogin = await signIn();
  assert.equal(ordinaryLogin.user.id, signup.user.id);
  assert.equal(ordinaryLogin.user.email, profile.email);
  assert.equal(ordinaryLogin.user.name, signup.user.name);
  assert.equal(ordinaryLogin.user.role, "user");

  const forged = await post("update-user", { role: "admin" }, ordinaryLogin.cookie);
  assert.equal(forged.status, 400);
  assert.equal((await forged.json()).code, "FIELD_NOT_ALLOWED");
  assert.equal((await auth.api.getSession({
    headers: new Headers({ cookie: ordinaryLogin.cookie }),
    query: { disableCookieCache: true },
  }))?.user.role, "user");

  profile = { ...profile, email: adminEmail };
  assert.equal((await signIn()).user.role, "admin");
  assert.deepEqual(
    (await context.internalAdapter.findAccounts(signup.user.id)).map(({ providerId, accountId }) => ({
      providerId,
      accountId,
    })),
    [{ providerId: "google", accountId: profile.sub }],
  );

  profile = { ...profile, sub: "unverified-subject", email: "other@example.test", email_verified: false };
  const unverifiedSignup = await signIn();
  assert.deepEqual(prepared, [...Array(4).fill(signup.user.id), unverifiedSignup.user.id]);
  assert.notEqual(unverifiedSignup.user.id, signup.user.id);
  assert.equal(unverifiedSignup.user.emailVerified, false);
  assert.equal(unverifiedSignup.user.role, "user");
});
