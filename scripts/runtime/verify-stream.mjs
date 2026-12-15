import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, get } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "./verify-direct.mjs";

const events = "/api/races/events";
export async function stream(origin, cookie, waiting = false) {
  const headers = { accept: "text/event-stream" };
  if (!waiting) headers.referer = origin + "/arena";
  if (cookie) headers.cookie = cookie;
  const start = performance.now();
  const frames = [];
  const members = new Set();
  const req = get(origin + events, { headers, agent: false });
  req.setTimeout(4500, () => req.destroy());
  const [res] = await once(req, "response");
  assert.equal(res.httpVersion, "1.1");
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["content-type"], /^text\/event-stream\b/);
  assert.match(res.headers["cache-control"], /no-store/);
  assert.match(res.headers["cache-control"], /no-transform/);
  assert.equal(res.headers["x-accel-buffering"], "no");
  let ended;
  res.once("end", () => { ended = performance.now(); });
  let pending = "";
  res.setEncoding("utf8");
  res.on("data", chunk => {
    const parts = (pending + chunk).split("\n\n");
    pending = parts.pop();
    for (const frame of parts) {
      const type = /^event: (.+)$/m.exec(frame)?.[1];
      if (!type) continue;
      const data = JSON.parse(/^data: (.+)$/m.exec(frame)[1]);
      if (!frames.length) req.setTimeout(20000);
      frames.push({ type, data, at: performance.now() });
      if (type === "audience" || type === "audience-preview") {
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
    const data = latest(type);
    if (data && predicate(data)) return data;
    assert.ok(!res.destroyed, "premature stream close before " + type);
  }, timeout);
  if (waiting) await wait("handoff", () => true, 4500);
  else await wait("audience-self", data => !!data.key && !!data.proof && members.has(data.key), 4500);
  assert.ok(frames[0].at - start <= 4500);
  assert.equal(frames[0].type, waiting ? "handoff" : "race");
  if (waiting) assert.deepEqual(frames[0].data, { waiting: true });
  return {
    all, latest, wait, members,
    async terminal() {
      await wait("race", data => data.runtime.phase === "SWITCHING");
      await until("terminal SSE EOF", () => ended, 4500);
      assert.deepEqual(frames.slice(-2).map(f => f.type), ["race", "handoff"]);
      assert.deepEqual(latest("handoff"), { waiting: true });
      return ended;
    },
    async heartbeat() {
      await wait("handoff", () => frames.length >= 2, 4500);
      for (const { type, data } of frames) {
        assert.equal(type, "handoff");
        assert.deepEqual(data, { waiting: true });
      }
      assert.ok(frames[1].at - frames[0].at >= 1500 && frames[1].at - frames[0].at < 3500);
    },
    initial: frames[0].at - start, close: () => req.destroy(),
    seats: n => wait("metrics", data => data.viewerCount === n && members.size === n),
    live: () => !res.destroyed,
  };
}

// The previous owner is still the proxy target at EOF. Follow the route change
// separately and retain the first frame timestamp, during a delayed public probe.
export async function switching(lab, feed, next) {
  const ended = await feed.terminal();
  const previous = await stream(lab.proxy, undefined, true);
  try {
    const active = await lab.serve(next);
    assert.equal(active.publicPending, true);
    const pending = await stream(lab.proxy, undefined, true);
    try {
      await Promise.all([previous.heartbeat(), pending.heartbeat()]);
      const first = previous.all("handoff")[0].at;
      console.log("SSE 200 previous + pending, first handoff ms", Math.round(first - ended));
      return { active, ended };
    } finally {
      pending.close();
    }
  } finally {
    previous.close();
  }
}

// Delay actual response chunks while preserving boundaries and the open socket.
function lagProxy(origin) {
  return createServer((_, res) => {
    const req = get(origin + events, { agent: false }, upstream => {
      res.writeHead(upstream.statusCode, upstream.headers);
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
