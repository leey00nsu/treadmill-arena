import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ClientBase } from "pg";
import { browserSession, localHeaders, readCommand } from "../src/shared/local-dev/access";
import { checkDatabase, localTarget, toolsConfig } from "../src/shared/local-dev/database";

const origin = "http://127.0.0.1:3000";
const env = {
  NODE_ENV: "development", DATABASE_URL: "postgresql://arena:sample@127.0.0.1:45871/local_arena",
  ARENA_LOCAL_TOOLS: "1", ARENA_LOCAL_TOOLS_KEY: "a".repeat(64), ARENA_LOCAL_DB_ID: "123:456:789",
  BETTER_AUTH_URL: origin, RACE_INTERNAL_ORIGIN: origin, RACE_STORAGE_MODE: "volume",
};
const config = toolsConfig(env)!;

test("로컬 도구는 단독 DB 주소를 읽고 Compose 설정과 충돌하거나 운영이면 닫는다", () => {
  assert.equal(config.database, "local_arena");
  assert.equal(config.user, "arena");
  assert.equal(config.port, "45871");
  assert.deepEqual(toolsConfig({ ...env, POSTGRES_DB: "local_arena", POSTGRES_USER: "arena", POSTGRES_PORT: "45871" }), config);
  for (const change of [
    { NODE_ENV: "production" }, { RUNTIME_VERSION: "managed" }, { RUNTIME_WEB: "managed" },
    { COOLIFY_RESOURCE_UUID: "managed" }, { ARENA_LOCAL_TOOLS: undefined }, { ARENA_LOCAL_TOOLS_KEY: undefined },
    { ARENA_LOCAL_DB_ID: undefined }, { POSTGRES_PORT: "5432" }, { POSTGRES_USER: "other" }, { POSTGRES_DB: "other" },
    { BETTER_AUTH_URL: "https://example.org" }, { RACE_INTERNAL_ORIGIN: "http://127.0.0.1:3001" },
  ]) assert.equal(toolsConfig({ ...env, ...change }), undefined);
  for (const url of ["postgres://a:b@db:5432/local", "postgres://a:b@127.0.0.1.example.org/local",
    env.DATABASE_URL + "?host=db", env.DATABASE_URL + "#db", "postgres://a:b@127.0.0.1/a/b"]) {
    assert.equal(localTarget({ ...env, DATABASE_URL: url }), undefined);
  }
});

test("서버, DB 또는 시작 시각 변경과 식별 실패를 거절한다", async () => {
  const db = (rows: object[]) => ({ query: async () => ({ rows }) }) as unknown as ClientBase;
  await checkDatabase(db([{ identity: config.identity }]), config);
  for (const identity of ["999:456:789", "123:999:789", "123:456:999"]) {
    await assert.rejects(checkDatabase(db([{ identity }]), config));
  }
  await assert.rejects(checkDatabase(db([]), config));
});

test("Host·Origin·전달 헤더 모두 로컬 원점에 일치해야 하며 쓰기는 Origin이 필수다", () => {
  const headers = { host: config.host, origin };
  assert.ok(localHeaders(config, new Headers(headers), true));
  assert.ok(localHeaders(config, new Headers({ host: config.host })));
  assert.ok(!localHeaders(config, new Headers({ host: config.host }), true));
  for (const [key, value] of Object.entries({
    host: "127.0.0.1:3001", origin: "http://example.org", "x-forwarded-host": "example.org",
    "x-forwarded-proto": "https", "x-forwarded-port": "8080", "x-forwarded-for": "192.0.2.1",
    forwarded: "host=127.0.0.1", "sec-fetch-site": "cross-site",
  })) assert.ok(!localHeaders(config, new Headers({ ...headers, [key]: value }), true));
});

test("점검 요청은 같은 기동과 유효한 브라우저 쿠키에 묶인 CSRF만 허용한다", () => {
  const now = 1800000000000;
  const issue = () => browserSession(config, new Request(origin), now)!;
  const first = issue();
  const cookie = first.setCookie!.split(";")[0];
  const post = (csrf: string) => new Request(origin, { method: "POST", headers: { cookie, "x-arena-csrf": csrf } });
  assert.match(first.setCookie!, /HttpOnly; SameSite=Strict/);
  assert.equal(browserSession(config, post(first.csrf), now)?.csrf, first.csrf);
  assert.equal(browserSession(config, post(""), now), undefined);
  assert.equal(browserSession(config, post(issue().csrf), now), undefined);
  assert.equal(browserSession(config, post(first.csrf), now + 3600000), undefined);
  assert.equal(browserSession({ ...config, key: "b".repeat(64) }, post(first.csrf), now), undefined);
});

test("점검 명령은 허용된 JSON과 요청 ID만 받고 길이 헤더가 없어도 본문 상한을 지킨다", async () => {
  const command = { action: "check", requestId: randomUUID() };
  const read = (body: string, type = "application/json") =>
    readCommand(new Request(origin, { method: "POST", headers: { "content-type": type }, body }));
  const json = JSON.stringify(command);
  assert.deepEqual(await read(json), command);
  assert.equal(await read(json, "text/plain"), undefined);
  for (const body of ["{", " ".repeat(4096) + json, JSON.stringify({ ...command, extra: 0 }),
    JSON.stringify({ ...command, action: "unknown" }), JSON.stringify({ ...command, requestId: "invalid" })]) {
    assert.equal(await read(body), undefined);
  }
});

test("신규 계정에만 역할을 지정하고 기존 계정 전환과 로그아웃은 허용 필드만 받는다", async () => {
  const requestId = randomUUID();
  const userId = "local-" + randomUUID();
  const read = (value: object) => readCommand(new Request(origin, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId, ...value }),
  }));
  for (const value of [{ action: "create", role: "user" }, { action: "create", role: "admin" },
    { action: "login", userId }, { action: "logout" }]) {
    assert.deepEqual(await read(value), { requestId, ...value });
  }
  for (const value of [{ action: "create", role: "owner" }, { action: "create", role: "admin", userId },
    { action: "login", userId, role: "admin" }, { action: "login", userId: "google-user" },
    { action: "login", userId: "local-" }, { action: "logout", userId }]) {
    assert.equal(await read(value), undefined);
  }
});
