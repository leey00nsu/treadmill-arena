import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, get } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "./verify-compose.mjs";

const events = "/api/races/events";
export async function stream(origin, cookie) {
  const headers = { accept: "text/event-stream", referer: origin + "/arena" };
  if (cookie) headers.cookie = cookie;
  const start = performance.now();
  const frames = [];
  const members = new Set();
  const req = get(origin + events, { headers, agent: false });
  req.setTimeout(20000, () => req.destroy());
  const [res] = await once(req, "response");
  assert.equal(res.httpVersion, "1.1");
  assert.equal(res.statusCode, 200);
  let pending = "";
  res.setEncoding("utf8");
  res.on("data", chunk => {
    const parts = (pending + chunk).split("\n\n");
    pending = parts.pop();
    for (const frame of parts) {
      const type = /^event: (.+)$/m.exec(frame)?.[1];
      if (!type) continue;
      const data = JSON.parse(/^data: (.+)$/m.exec(frame)[1]);
      frames.push({ type, data, at: performance.now() });
      if (type === "audience") {
        if (data.type === "snapshot") {
          members.clear();
          for (const member of data.members) members.add(member.key);
        }
        if (data.type === "join") members.add(data.member.key);
        if (data.type === "leave") members.delete(data.key);
      }
    }
  });
  const all = type => frames.filter(frame => frame.type === type);
  const latest = type => all(type).at(-1)?.data;
  const wait = (type, predicate, timeout) => until("SSE " + type, () => {
    assert.ok(!res.destroyed, "premature stream close");
    const data = latest(type);
    return data && predicate(data) && data;
  }, timeout);
  await wait("audience-self", () => true, 5000);
  return {
    all, latest, wait, initial: frames[0].at - start, close: () => req.destroy(),
    seats: n => wait("metrics", data => data.viewerCount === n && members.size === n),
    live: () => !res.destroyed,
  };
}

// Delay actual response chunks while preserving boundaries and the open socket.
function lagProxy(origin) {
  return createServer((_, res) => {
    const req = get(origin + events, { agent: false }, upstream => {
      res.writeHead(upstream.statusCode, { "content-type": "text/event-stream" });
      const pending = new Set();
      upstream.on("data", data => {
        const timer = setTimeout(() => { pending.delete(timer); res.write(data); }, 1700);
        pending.add(timer);
      });
      upstream.on("end", () => res.end());
      res.on("close", () => { for (const timer of pending) clearTimeout(timer); });
    });
    req.on("error", () => res.destroy());
    res.on("close", () => req.destroy());
  });
}

export async function latency(lab, bet) {
  const delayed = lagProxy(lab.proxy);
  delayed.listen(0, "127.0.0.1");
  await once(delayed, "listening");
  const feeds = [];
  try {
    for (const origin of [lab.direct, lab.proxy, "http://127.0.0.1:" + delayed.address().port]) {
      const feed = await stream(origin);
      feeds.push(feed);
      assert.equal(feed.latest("race").totalBetPool, 0);
    }
    const starts = [];
    for (let i = 0; i < 5; i++) {
      if (i) await sleep(Math.max(0, starts[0] + i * 2000 - performance.now()));
      // A conservative upper bound: even time spent BEFORE the POST commit counts.
      starts.push(performance.now());
      await bet();
    }
    await Promise.all(feeds.map(feed => feed.wait("pool", p => p.totalBetPool === 5, 4000)));
    const check = (feed, limit) => {
      assert.ok(feed.live());
      const frames = feed.all("pool");
      assert.deepEqual(frames.map(f => f.data.totalBetPool), [1, 2, 3, 4, 5]);
      const ms = frames.map((f, i) => Math.ceil(f.at - starts[i]));
      console.log("HTTP/1.1 initial + 5 events (ms)", Math.ceil(feed.initial), ms);
      return feed.initial <= limit && ms.every((t, i) => t >= 0 && t <= limit &&
        (!starts[i + 1] || frames[i].at < starts[i + 1]));
    };
    assert.deepEqual(feeds.map((feed, i) => check(feed, i ? 1500 : 1000)), [true, true, false]);
  } finally {
    for (const feed of feeds) feed.close();
    delayed.close();
  }
}
