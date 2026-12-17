import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { guardLocalSession, localToken, validLocalSecret } from "../src/shared/local-dev/session";

test("로컬 인증은 앞뒤 공백을 제외한 32자 이상의 서명 비밀이 필요하다", () => {
  assert.ok(!validLocalSecret());
  assert.ok(!validLocalSecret("a".repeat(31) + " "));
  assert.ok(validLocalSecret("a".repeat(32)));
});

test("도구를 끈 뒤 서명이 유효한 테스트 쿠키만 차단하고 일반 쿠키는 유지한다", async () => {
  const secret = "local-session-unit-test-signing-secret";
  const baseURL = "http://127.0.0.1:3000";
  const auth = betterAuth({
    baseURL, secret, database: memoryAdapter({ user: [], account: [], session: [], verification: [] }),
    hooks: { before: guardLocalSession },
  });
  const { internalAdapter, authCookies } = await auth.$context;
  const user = await internalAdapter.createUser({ name: "Fixture", email: "fixture@example.test", emailVerified: true }, { method: "admin" });
  const normal = await internalAdapter.createSession(user.id, false);
  const local = await internalAdapter.createSession(user.id, true, { token: localToken() }, true);
  function headers(token: string, separator = "=") {
    const signature = createHmac("sha256", secret).update(token).digest("base64");
    return new Headers({ host: "127.0.0.1:3000",
      cookie: authCookies.sessionToken.name + separator + encodeURIComponent(token + "." + signature) });
  }
  assert.ok(await internalAdapter.findSession(local.token));
  assert.equal((await auth.api.getSession({ headers: headers(normal.token) }))?.user.id, user.id);
  for (const separator of ["=", " = "]) {
    const input = headers(local.token, separator);
    assert.equal(await auth.api.getSession({ headers: input }), null);
    const response = await auth.handler(new Request(baseURL + "/api/auth/get-session", { headers: input }));
    assert.equal(await response.json(), null);
  }
});
