import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { achievements } from "../src/entities/achievements/catalog.server";
import { createQueryClient } from "../src/shared/lib/query/client";
import { pollNotifications, type NoticeGoal } from "../src/features/achievements/notifications";

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const achievement = achievements.find(item => item.id === "prophet")!;

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1000 });
  const page = { hidden: false };
  const storage = new Map<string, string>();
  for (const [name, value] of Object.entries({
    document: page,
    localStorage: {
      getItem: (key: string) => storage.get(key),
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else Reflect.deleteProperty(globalThis, name);
    });
  }

  const server = {
    scope: "A", achievement, id: "row", acked: false, lease: 0, offline: false, delay: Promise.resolve(),
    claims: 0, acks: [] as string[], scopes: [] as (string | null)[],
  };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const scope = server.scope;
    const session = { scope, expiresAt: new Date(200_000).toISOString() };
    if (url === "/api/profile") return Response.json(session);
    const header = new Headers(init.headers).get("X-Wallet-Scope");
    server.scopes.push(header);
    if (header !== scope) return Response.json({ code: "SESSION_CHANGED" }, { status: 409 });
    if (url === "/shop/account") return Response.json(session);
    const body = JSON.parse(String(init.body));
    if (url !== "/api/achievements" || init.method !== "POST") throw Error();
    if (body.action === "claim") {
      server.claims++;
      if (scope !== "A" || server.acked || server.lease > Date.now()) return Response.json({ ...session, notification: null });
      server.lease = Date.now() + 30_000;
      const notification = {
        id: server.id, claimToken: "token-" + server.claims, achievement: server.achievement,
        claimExpiresAt: new Date(server.lease).toISOString(),
      };
      await server.delay;
      return Response.json({ ...session, notification });
    }
    if (body.action !== "ack" || body.id !== server.id) throw Error();
    server.acks.push(body.claimToken);
    if (server.offline) throw Error();
    server.acked = true;
    return Response.json({ ...session, acknowledged: true });
  });
  const shown: NoticeGoal[] = [];
  function tab() {
    const controller = new AbortController();
    t.after(() => controller.abort());
    pollNotifications(createQueryClient(), controller.signal, goal => shown.push(goal), () => {});
    return controller;
  }
  async function advance(ms = 0) {
    t.mock.timers.tick(ms);
    await settle();
  }
  return { page, server, shown, storage, tab, advance };
}

test("두 탭에서 5연승과 7연승은 따로 표시하고 확인 후 재접속해도 반복하지 않는다", async t => {
  const { server, shown, tab, advance } = fixture(t);
  tab();
  tab();
  await advance();
  assert.equal(server.claims, 2);
  assert.deepEqual(shown.map(goal => goal.rewards.map(item => item.name)), [["예언자"]]);
  assert.deepEqual(server.acks, ["token-1"]);
  assert.deepEqual(server.scopes, ["A", "A", "A", "A"]);
  server.id = "second";
  server.achievement = achievements.find(item => item.id === "burning-dice")!;
  server.acked = false;
  server.lease = 0;
  await advance(4500);
  assert.deepEqual(shown.map(goal => goal.rewards.map(item => item.name)), [["예언자"], ["불타는 주사위"]]);
  tab();
  await advance(5000);
  assert.equal(shown.length, 2);
  assert.equal(server.acks.length, 2);
});

test("확인 실패는 같은 토큰으로 재시도하고 선점 만료 후 새 탭에서도 소리와 표시를 반복하지 않는다", async t => {
  const { server, shown, storage, tab, advance } = fixture(t);
  server.offline = true;
  const first = tab();
  await advance();
  await advance(1000);
  assert.deepEqual(server.acks, ["token-1", "token-1"]);
  assert.deepEqual([...storage], [["arena.notice.row", "1"]]);
  first.abort();
  await advance(30_000);
  server.offline = false;
  tab();
  await advance();
  assert.deepEqual(server.acks, ["token-1", "token-1", "token-2"]);
  assert.equal(shown.length, 1);
  assert.equal(storage.size, 0);
});

for (const reason of ["계정 변경", "탭 숨김", "세션 취소", "선점 만료"]) {
  test(reason + " 이후 도착한 이전 응답은 표시하거나 확인하지 않는다", async t => {
    const { server, shown, page, tab, advance } = fixture(t);
    let release!: () => void;
    server.delay = new Promise(resolve => { release = resolve; });
    const session = tab();
    await advance();
    assert.equal(server.claims, 1);
    if (reason === "계정 변경") server.scope = "B";
    if (reason === "탭 숨김") page.hidden = true;
    if (reason === "세션 취소") session.abort();
    if (reason === "선점 만료") await advance(30_000);
    release();
    await settle();
    assert.equal(shown.length, 0);
    assert.equal(server.acks.length, 0);
  });
}
