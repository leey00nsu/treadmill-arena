import type { IncomingMessage, ServerResponse } from "node:http";
import { handoffFrame, reconnectFrame } from "../../src/features/race-lifecycle/handoff";

export function publicSource(req: IncomingMessage, origin: string) {
  const headers = req.headersDistinct;
  const source = headers.origin;
  const site = headers["sec-fetch-site"];
  const referer = headers.referer;
  if (source && (source.length !== 1 || source[0] !== origin)) return false;
  if (site && (site.length !== 1 || site[0] !== "same-origin")) return false;
  if (!referer) return true;
  const url = URL.parse(referer[0]);
  return referer.length === 1 && url?.origin === origin && url.protocol === new URL(origin).protocol;
}

type Status = { active: boolean; previous: boolean; serving: boolean };

// Share only in-flight SSE checks. Never reuse an admission decision for writes.
export function createHandoff<T extends Status>(inspect: (signal: AbortSignal) => Promise<T>, stop: AbortSignal) {
  let pending: { controller: AbortController; result: Promise<T>; users: number } | undefined;
  async function check(signal: AbortSignal) {
    signal.throwIfAborted();
    if (!pending) {
      const controller = new AbortController();
      const result = inspect(AbortSignal.any([controller.signal, stop, AbortSignal.timeout(3500)]))
        .finally(() => { if (pending?.controller === controller) pending = undefined; });
      pending = { controller, result, users: 0 };
    }
    const probe = pending;
    probe.users++;
    function release() {
      if (--probe.users === 0 && pending === probe) {
        pending = undefined;
        probe.controller.abort();
      }
    }
    signal.addEventListener("abort", release, { once: true });
    try {
      return await probe.result;
    } finally {
      signal.removeEventListener("abort", release);
      if (!signal.aborted) release();
    }
  }

  const waiting = new Map<ServerResponse, ReturnType<typeof setInterval>>();
  let monitor: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function remove(res: ServerResponse) {
    clearInterval(waiting.get(res));
    waiting.delete(res);
    if (!waiting.size) {
      clearTimeout(timer);
      monitor?.abort();
      monitor = undefined;
    }
  }

  function finish(res: ServerResponse) {
    remove(res);
    if (res.writableNeedDrain) res.destroy();
    else res.end(reconnectFrame);
  }

  function schedule(signal: AbortSignal) {
    timer = setTimeout(async () => {
      const status = await check(signal).catch(() => null);
      if (signal.aborted) return;
      if (status && !status.serving && (status.active || status.previous)) return schedule(signal);
      for (const res of waiting.keys()) finish(res);
    }, 500);
  }

  function open(res: ServerResponse, previous: boolean) {
    if (stop.aborted || res.destroyed) return res.destroy();
    res.writeHead(200, {
      "Cache-Control": "no-store, no-transform", "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    });
    res.once("error", () => res.destroy());
    res.once("close", () => remove(res));
    if (!res.write(handoffFrame)) return res.destroy();
    // A standby owner cannot confirm the replacement. Force a fresh route after 10 s.
    let ticks = 0;
    waiting.set(res, setInterval(() => {
      if (previous && ++ticks >= 5) return finish(res);
      if (!res.write(handoffFrame)) res.destroy();
    }, 2000));
    if (!monitor) {
      monitor = new AbortController();
      schedule(monitor.signal);
    }
  }

  stop.addEventListener("abort", () => {
    for (const res of waiting.keys()) finish(res);
  }, { once: true });
  return { check, open, count: () => waiting.size };
}
