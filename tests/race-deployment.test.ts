import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { gateway } from "../scripts/runtime/gateway";
import { chunkRecovery } from "../src/features/arena-playback/recovery-script";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return "http://127.0.0.1:" + address.port;
}

const ready = "/api/runtime/ready";
const current = "/api/races/current";
const events = "/api/races/events";
const traffic = ready + "/traffic";
const asset = "/_next/static/chunks/0p3ba9z1v~61-.js";
const replay = "/api/replays/505b6c62-e25a-4fbf-a88f-3f77e0232ec4/falls.json";
const snapshot = { raceId: null, roundNumber: 8, status: "WAITING", sequence: 6,
  serverTime: new Date().toISOString(), runtime: { version: "v2", phase: "ACTIVE" } };

test("후보·기존 소유자·재시작을 구분하고 인계 중 공개 조회만 허용한다", async t => {
  let probe = { active: false, status: "waiting", version: "v1", generation: 1, handoff: false, publicPending: false };
  let broken = false;
  const requests: string[] = [];
  const streams = new Set<import("node:http").ServerResponse>();
  const web = createServer((req, res) => {
    if (req.url === ready) {
      res.writeHead(probe.active && probe.status === "ready" ? 200 : 503).end(JSON.stringify(probe));
      return;
    }
    requests.push(req.method + " " + req.url);
    if (req.url === events) {
      streams.add(res);
      res.on("close", () => streams.delete(res));
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: race\ndata: 1\n\n");
      return;
    }
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.authorization, undefined);
    assert.equal(req.headers["x-forwarded-host"], undefined);
    if (broken) return res.writeHead(503).end();
    res.writeHead(200, { "Content-Type": req.url === asset ? "text/javascript" : "application/json",
      "Cache-Control": "public", "Set-Cookie": "unexpected=1" });
    res.end(req.url === current ? JSON.stringify(snapshot) : "asset");
  });
  const upstream = await listen(web);
  const entry = gateway(upstream, "v1");
  const restarted = gateway(upstream, "v1");
  const origin = await listen(entry);
  const other = await listen(restarted);
  t.after(() => {
    for (const server of [entry, restarted, web]) {
      server.closeAllConnections();
      server.close();
    }
  });
  const read = (path: string, init?: RequestInit) => fetch(origin + path, init);
  for (const path of ["/", "/arena", current, events, "/api/bets", asset, replay, ready, traffic]) {
    assert.equal((await read(path, path.endsWith("bets") ? { method: "POST", body: "{}" } : {})).status, 503);
  }
  assert.deepEqual(requests, []);
  probe = { ...probe, active: true, status: "ready" };
  const feed = await read(events, { signal: AbortSignal.timeout(5000) });
  const reader = feed.body!.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "event: race\ndata: 1\n\n");
  assert.equal(streams.size, 1);

  probe.status = "runner_unavailable";
  assert.equal((await read("/")).status, 503);
  assert.equal((await read(traffic)).status, 503);
  probe = { ...probe, status: "version_mismatch", active: false, generation: 2, handoff: true };
  assert.equal((await read(ready)).status, 503);
  for (const path of ["/", current, traffic]) assert.equal((await fetch(other + path)).status, 503);
  for (const path of ["/", "/arena"]) {
    const page = await read(path);
    assert.equal(page.status, 200);
    assert.match(page.headers.get("cache-control")!, /no-store/);
    const html = await page.text();
    assert.match(html, /경기장 업데이트 중/);
    assert.doesNotMatch(html, /<script src|<link |<img /);
    assert.equal((await read(path, { method: "HEAD" })).status, 200);
    if (path === "/arena") await verifyRecovery(html.split("<script>")[1].split("</script>")[0]);
  }
  for (const path of [events, "/api/auth/callback/google", "/api/bets", "/api/wallet", "/arena?_rsc=x",
    "/arena/", "/%61rena", "/arena%2f", current + "%3f", "/_next/static/chunks/%252e%252e.js",
    "/_next/static/chunks/source.js.map", replay.replace("falls.json", "secret"), "/api/replays/foo/falls.json"]) {
    assert.equal((await read(path)).status, 503, path);
  }
  for (const name of ["rsc", "next-action", "x-middleware-rewrite", "x-runtime-web", "x-invoke-path"]) {
    assert.equal((await read(current, { headers: { [name]: "1" } })).status, 503, name);
  }
  for (const path of ["/", "/arena", current, ready, "/api/bets", "/api/races/cheers", "/api/wallet"]) {
    assert.equal((await read(path, { method: "POST", body: "{}" })).status, 503);
  }
  assert.deepEqual(requests, ["GET " + events]);
  assert.equal(streams.size, 1);
  for (const path of [current, asset, replay]) {
    const response = await read(path, { headers: { cookie: "private=1", authorization: "private", "x-forwarded-host": "invalid" } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    assert.equal(response.headers.get("set-cookie"), null);
    if (path === current) assert.deepEqual(await response.json(), snapshot);
    else assert.equal(await response.text(), "asset");
  }
  assert.deepEqual(requests, [events, current, asset, replay].map(path => "GET " + path));
  assert.equal((await read(traffic)).status, 200);
  broken = true;
  assert.equal((await read(traffic)).status, 503);
  assert.equal((await read(current)).status, 503);
  broken = false;
  probe.generation = 3;
  assert.equal((await read("/")).status, 503);
  probe = { ...probe, generation: 2, status: "ready", active: true, handoff: false, publicPending: true };
  assert.equal((await read(ready)).status, 200);
  assert.equal((await read(traffic)).status, 200);
  assert.match(await (await read("/")).text(), /경기장 업데이트 중/);
  const count = requests.length;
  assert.equal((await read("/api/bets", { method: "POST" })).status, 503);
  assert.equal((await read(events)).status, 503);
  assert.equal(requests.length, count);
  const closed = once([...streams][0], "close");
  await reader.cancel();
  await closed;
  assert.equal(streams.size, 0);
  probe.publicPending = false;
  assert.equal((await read("/arena")).status, 200);
  assert.equal(requests.at(-1), "GET /arena");
});

// 별도 번들이 없어도 실행되는 문서의 실제 스크립트와 누락된 첫 청크의 복귀 경로를 함께 검사한다.
async function verifyRecovery(script: string) {
  const storage = new Map<string, string>();
  let loads = 0;
  let pending = true;
  const button = { onclick: () => {}, textContent: "" };
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    hidden: false, getElementById: (id: string) => id.endsWith("retry") ? button : {},
    body: { insertAdjacentHTML: () => {} },
  });
  const requests: string[] = [];
  const context = {
    document, window, navigator: { onLine: true }, AbortController, clearTimeout, setTimeout,
    sessionStorage: { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) },
    location: { origin: "https://example.test", pathname: "/arena", reload: () => loads++ },
    fetch: async (path: string, options: RequestInit) => {
      requests.push(path);
      assert.equal(options.credentials, "omit");
      return Response.json(path === ready ? { active: true, status: "ready", version: "v2", publicPending: pending } : snapshot);
    },
  };
  runInNewContext(script, context);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, [ready]);
  pending = false;
  await button.onclick();
  assert.deepEqual(requests, [ready, ready, current]);
  assert.equal(loads, 1);
  runInNewContext(chunkRecovery, context);
  window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: new Error("ChunkLoadError") }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(loads, 1);
  assert.equal(button.textContent, "새로고침");
  button.onclick();
  assert.equal(loads, 2);
}
