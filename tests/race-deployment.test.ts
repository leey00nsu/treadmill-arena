import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import { gateway } from "../scripts/runtime/gateway";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return "http://127.0.0.1:" + address.port;
}

test("후보는 일반 요청·베팅·SSE를 전달하지 않고 활성화 뒤에는 SSE를 버퍼링하지 않는다", async t => {
  let active = false;
  const requests: string[] = [];
  const web = createServer((req, res) => {
    if (req.url === "/api/runtime/ready") {
      res.writeHead(active ? 200 : 503).end(JSON.stringify({ active }));
      return;
    }
    requests.push(req.method + " " + req.url);
    if (req.url === "/api/races/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write("event: race\ndata: 1\n\n");
      return;
    }
    res.end("OK");
  });
  const entry = gateway(await listen(web));
  const origin = await listen(entry);
  t.after(() => {
    for (const server of [entry, web]) {
      server.closeAllConnections();
      server.close();
    }
  });
  const paths = ["/", "/api/races/current", "/api/races/events", "/api/bets"];
  for (const path of paths) {
    const response = await fetch(origin + path, path.endsWith("bets") ? { method: "POST", body: "{}" } : {});
    assert.equal(response.status, 503);
  }
  assert.deepEqual(requests, []);
  active = true;
  const feed = await fetch(origin + paths[2], { signal: AbortSignal.timeout(3000) });
  const reader = feed.body!.getReader();
  assert.equal(new TextDecoder().decode((await reader.read()).value), "event: race\ndata: 1\n\n");
  active = false;
  assert.equal((await fetch(origin + paths[1])).status, 503);
  assert.deepEqual(requests, ["GET /api/races/events"]);
  await reader.cancel();
});
