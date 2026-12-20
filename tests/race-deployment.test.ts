import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, get, type Server } from "node:http";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import { guestIpHash, guestSourceHeader, guestSourceProof } from "../src/shared/auth/guest-source";
import { gateway, guestAddressResolver } from "../scripts/runtime/gateway";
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
const publicOrigin = "https://example.test";
const buildId = "8HpRwM8hTdjTR-Km8_E1p";
const waiting = 'event: handoff\ndata: {"waiting":true}\n\n';
const reconnect = "event: reconnect\ndata: {}\n\n";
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
  const shutdown = new AbortController();
  const entry = gateway(upstream, "v1", publicOrigin, shutdown.signal, buildId);
  const restarted = gateway(upstream, "v1", publicOrigin, shutdown.signal, "invalid/id");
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
  assert.equal((await (await read(ready)).json()).buildId, buildId);
  const feed = await read(events, { signal: AbortSignal.timeout(5000) });
  const reader = feed.body!.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "event: race\ndata: 1\n\n");
  assert.equal(streams.size, 1);

  probe.status = "runner_unavailable";
  assert.equal((await read("/")).status, 503);
  assert.equal((await read(traffic)).status, 503);
  probe = { ...probe, status: "version_mismatch", active: false, generation: 2, handoff: true };
  assert.equal((await read(ready)).status, 503);
  for (const path of ["/", current, traffic, events]) assert.equal((await fetch(other + path)).status, 503);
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
  for (const path of [events + "/", events + "?q=x", events + "%3f", "/api/races/%65vents",
    "/api/auth/callback/google", "/api/bets", "/api/wallet", "/arena?_rsc=x",
    "/arena/", "/%61rena", "/arena%2f", current + "%3f", "/_next/static/chunks/%252e%252e.js",
    "/_next/static/chunks/source.js.map", replay.replace("falls.json", "secret"), "/api/replays/foo/falls.json"]) {
    assert.equal((await read(path)).status, 503, path);
  }
  for (const name of ["rsc", "next-action", "x-middleware-rewrite", "x-runtime-web", "x-invoke-path"]) {
    assert.equal((await read(events, { headers: { [name]: "1" } })).status, 503, name);
    assert.equal((await read(current, { headers: { [name]: "1" } })).status, 503, name);
  }
  assert.equal((await read(events, { method: "HEAD" })).status, 503);
  assert.equal((await read(events, { headers: { accept: "text/x-component" } })).status, 503);
  for (const path of ["/", "/arena", current, events, ready, "/api/bets", "/api/races/cheers", "/api/wallet"]) {
    assert.equal((await read(path, { method: "POST", body: "{}" })).status, 503);
  }
  assert.deepEqual(requests, ["GET " + events]);
  assert.equal(streams.size, 1);
  assert.equal(entry.waitingCount(), 0);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const old = await read(events, { signal: AbortSignal.timeout(5000) });
  assert.equal(old.status, 200);
  const subscriber = old.body!.getReader();
  assert.equal(new TextDecoder().decode((await subscriber.read()).value), waiting);
  assert.equal(entry.waitingCount(), 1);
  for (let i = 1; i <= 4; i++) {
    t.mock.timers.tick(2000);
    assert.equal(new TextDecoder().decode((await subscriber.read()).value), waiting);
  }
  t.mock.timers.tick(2000);
  assert.equal(new TextDecoder().decode((await subscriber.read()).value), reconnect);
  assert.equal((await subscriber.read()).done, true);
  assert.equal(entry.waitingCount(), 0);
  t.mock.timers.reset();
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
  assert.equal(entry.waitingCount(), 0);
  assert.equal((await (await fetch(other + ready)).json()).buildId, undefined);
  const pending = await read(events, { signal: AbortSignal.timeout(5000) });
  assert.equal(pending.status, 200);
  assert.equal(entry.waitingCount(), 1);
  assert.equal(requests.length, count);
  const closed = once([...streams][0], "close");
  await reader.cancel();
  await closed;
  assert.equal(streams.size, 0);
  probe.publicPending = false;
  assert.equal((await read("/arena")).status, 200);
  assert.equal(requests.at(-1), "GET /arena");
  assert.equal(await pending.text(), waiting + reconnect);
  assert.equal(entry.waitingCount(), 0);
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

test("공개 대기는 검증한 출처만 허용하고 느린 준비 조회와 독립적으로 heartbeat를 보낸다", async t => {
  const shutdown = new AbortController();
  const forwarded: string[] = [];
  let pending = true;
  let hold = false;
  let checks = 0;
  let release: (() => void) | undefined;
  const web = createServer((req, res) => {
    if (req.url === ready) {
      checks++;
      assert.equal(req.headers.cookie, undefined);
      assert.equal(req.headers.authorization, undefined);
      const send = () => res.writeHead(200).end(JSON.stringify({
        status: "ready", version: "v1", generation: 1, active: true, publicPending: pending, buildId: "untrusted",
      }));
      if (hold) release = send;
      else send();
      return;
    }
    forwarded.push(req.url + " " + req.headers.cookie);
    res.writeHead(200, { "Content-Type": "text/event-stream" }).end("event: race\ndata: 1\n\n");
  });
  const entry = gateway(await listen(web), "v1", publicOrigin, shutdown.signal);
  const origin = await listen(entry);
  t.after(() => {
    shutdown.abort();
    for (const server of [entry, web]) {
      server.closeAllConnections();
      server.close();
    }
  });
  const deadline = AbortSignal.timeout(12_000);
  assert.equal((await (await fetch(origin + ready)).json()).buildId, undefined);
  const denied: Record<string, string | string[]>[] = [
    { origin: "null" }, { origin }, { origin: [publicOrigin, publicOrigin] },
    { origin: "https://other.test", host: "other.test" },
    { origin: publicOrigin, "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": ["same-origin", "same-origin"] },
    { origin: publicOrigin, referer: "https://example.test.evil/arena" },
    { referer: [publicOrigin, "https://other.test"] },
  ];
  for (const headers of denied) {
    const req = get(origin + events, { headers, signal: deadline, agent: false });
    const [res] = await once(req, "response");
    assert.equal(res.statusCode, 403, JSON.stringify(headers));
    assert.equal(res.headers["content-type"], undefined);
    res.resume();
    assert.equal(entry.waitingCount(), 0);
  }
  const browser = {
    accept: "text/event-stream", origin: publicOrigin, referer: publicOrigin + "/arena", "sec-fetch-site": "same-origin",
    cookie: "user=old", authorization: "private",
  };
  const open = async (headers?: HeadersInit) => {
    const response = await fetch(origin + events, { headers, signal: deadline });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type")!, /^text\/event-stream/);
    assert.equal(response.headers.get("cache-control"), "no-store, no-transform");
    assert.equal(response.headers.get("x-accel-buffering"), "no");
    assert.equal(response.headers.get("set-cookie"), null);
    const reader = response.body!.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    assert.equal(await read(), waiting);
    return { reader, read };
  };
  const start = performance.now();
  const first = await open(browser);
  const second = await open();
  const third = await open({ referer: publicOrigin + "/", "sec-fetch-site": "same-origin" });
  assert.equal(entry.waitingCount(), 3);
  const before = checks;
  hold = true;
  assert.equal(await first.read(), waiting);
  assert.equal(await second.read(), waiting);
  assert.equal(checks - before, 1);
  assert.ok(release);
  hold = false;
  release();
  await third.reader.cancel();
  // The second heartbeat crosses the ordinary proxy's 3500 ms timeout.
  assert.equal(await first.read(), waiting);
  assert.equal(await second.read(), waiting);
  assert.ok(performance.now() - start > 3500);
  assert.equal(entry.waitingCount(), 2);
  assert.deepEqual(forwarded, []);
  pending = false;
  for (const client of [first, second]) {
    assert.equal(await client.read(), reconnect);
    assert.equal((await client.reader.read()).done, true);
  }
  assert.equal(entry.waitingCount(), 0);
  assert.deepEqual(forwarded, []);
  await fetch(origin + events, { headers: { ...browser, cookie: "user=new" }, signal: deadline });
  assert.deepEqual(forwarded, [events + " user=new"]);

  pending = true;
  const aborted = await open();
  hold = true;
  const [, probe] = await once(web, "request", { signal: deadline });
  const cancelled = once(probe, "close", { signal: deadline });
  await aborted.reader.cancel();
  await cancelled;
  assert.equal(entry.waitingCount(), 0);
  assert.equal(probe.writableEnded, false);
  hold = false;

  const last = await open();
  shutdown.abort();
  assert.equal(entry.waitingCount(), 0);
  assert.equal(await last.read(), reconnect);
  assert.equal((await last.reader.read()).done, true);
});

test("게스트 발급 출처는 직접 연결과 신뢰 프록시를 구분하고 IP 표기를 정규화한다", () => {
  const direct = guestAddressResolver("direct", publicOrigin);
  assert.equal(direct("::ffff:192.0.2.7", "203.0.113.7"), "192.0.2.7");
  assert.equal(direct("::FFFF:c000:207"), "192.0.2.7");
  assert.equal(direct("2001:0DB8:0:0000:0:0:0:1"), "2001:db8::1");
  assert.equal(direct(undefined, "203.0.113.7"), undefined);
  const proxy = guestAddressResolver(" 192.0.2.1, 2001:db8::5 ", publicOrigin);
  assert.equal(proxy("::ffff:192.0.2.1", "::ffff:192.0.2.7"), "192.0.2.7");
  assert.equal(proxy("2001:DB8::5", "2001:db8:0::1"), "2001:db8::1");
  assert.equal(proxy("192.0.2.2", "192.0.2.7"), undefined);
  for (const invalid of [undefined, "", "192.0.2.7, 192.0.2.1", ["192.0.2.7"], "192.0.2.7:80",
    "0192.0.2.7", "fe80::1%eth0", "[::1]", "127.1", "unknown"]) {
    assert.equal(proxy("192.0.2.1", invalid), undefined);
  }
  for (const config of [undefined, "", "*", "192.0.2.1,", "192.0.2.1,invalid", "192.0.2.0/24"]) {
    assert.equal(guestAddressResolver(config, publicOrigin)("192.0.2.1", "192.0.2.7"), undefined);
  }
  assert.equal(guestAddressResolver(undefined, "http://127.0.0.1:3000")("::1", "192.0.2.7"), "::1");
});

test("게이트웨이는 외부 발급 헤더를 제거하고 확인한 주소의 서명값만 내부로 보낸다", async t => {
  const keys = ["BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "GUEST_TRUSTED_PROXY_IPS"];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, { BETTER_AUTH_URL: publicOrigin, BETTER_AUTH_SECRET: randomUUID(),
    GUEST_TRUSTED_PROXY_IPS: "127.0.0.1" });
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const received: Headers[] = [];
  const web = createServer((req, res) => {
    if (req.url === ready) return res.end(JSON.stringify({ version: "v1", generation: 1, status: "ready",
      active: true, publicPending: false }));
    received.push(new Headers(req.headers as Record<string, string>));
    res.end();
  });
  const stop = new AbortController();
  const entry = gateway(await listen(web), "v1", publicOrigin, stop.signal);
  const origin = await listen(entry);
  t.after(() => {
    stop.abort();
    for (const server of [entry, web]) {
      server.closeAllConnections();
      server.close();
    }
  });
  const forged = { [guestSourceHeader]: guestSourceProof("192.0.2.7"), "x-real-ip": "192.0.2.7" };
  for (const forwarded of ["", "192.0.2.7, 203.0.113.1", "::ffff:203.0.113.1"]) {
    const response = await fetch(origin + "/api/guest", { method: "POST",
      headers: { ...forged, ...(forwarded && { "x-forwarded-for": forwarded }) } });
    assert.equal(response.status, 200);
  }
  await fetch(origin + "/", { headers: forged });
  assert.deepEqual(received.map(headers => headers.has(guestSourceHeader)), [false, false, true, false]);
  assert.ok(guestIpHash(received[2]) === guestSourceProof("203.0.113.1").split(".")[0]);
  assert.ok(!received[2].get(guestSourceHeader)!.includes("203.0.113.1"));
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  assert.ok(guestIpHash(new Headers(forged)) === guestIpHash(new Headers()));
});
