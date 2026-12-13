import { CheerBoard, COMPACT_ARENA } from "./cheer-board";
import { createArenaPlayback, type ArenaPlayback } from "./playback";
import type { PoolStore } from "./pool";
import { createArenaSync, type ArenaSync, type MetricsStore } from "./sync";

export type ArenaState =
  | { status: "connecting" | "paused" | "offline" }
  | { status: "retrying"; delaySeconds: number; retry: () => void }
  | { status: "live"; sync: ArenaSync; playback: ArenaPlayback; pool: PoolStore; metrics: MetricsStore; cheers: CheerBoard };

const MAX_RTT_MS = 1000;
const TIMEOUT_MS = 10_000;

export function watchArena(publish: (state: ArenaState) => void, crowd: () => void, stopCrowd: () => void) {
  const compact = window.matchMedia(COMPACT_ARENA);
  const cheers = new CheerBoard(compact.matches ? 3 : 4);
  const resize = () => cheers.resize(compact.matches ? 3 : 4);
  compact.addEventListener("change", resize);
  let current: ArenaSync | undefined;
  function clearCheers() {
    current = undefined;
    cheers.clear();
    stopCrowd();
  }
  const clock = createArenaSync();
  const playback = createArenaPlayback((sync, playback) => {
    if (current && current.snapshot.raceId !== sync.snapshot.raceId) clearCheers();
    current = sync;
    publish({ status: "live", sync, playback, pool: clock.pool, metrics: clock.metrics, cheers });
  });
  let generation = 0;
  let source: EventSource | undefined;
  let request: AbortController | undefined;
  let retryTimer: number | undefined;
  let streamTimer: number | undefined;
  let sampleTimer: number | undefined;
  let delaySeconds = 1;
  let pageHidden = false;
  let disposed = false;

  function disconnect() {
    generation++;
    clearCheers();
    clock.pause(performance.now());
    if (disposed) playback.clear();
    else playback.pause();
    source?.close();
    source = undefined;
    request?.abort();
    window.clearTimeout(retryTimer);
    window.clearTimeout(streamTimer);
    window.clearTimeout(sampleTimer);
  }

  function connect() {
    if (disposed) return;
    disconnect();
    if (pageHidden || document.hidden) return publish({ status: "paused" });
    if (!navigator.onLine) return publish({ status: "offline" });

    const session = generation;
    const controller = new AbortController();
    request = controller;
    let streaming = false;
    let measured = false;
    publish({ status: "connecting" });

    function retry() {
      if (session !== generation) return;
      disconnect();
      retryTimer = window.setTimeout(connect, delaySeconds * 1000);
      publish({ status: "retrying", delaySeconds, retry: connect });
      delaySeconds = Math.min(delaySeconds * 2, 16);
    }

    async function measure() {
      if (session !== generation) return;
      sampleTimer = window.setTimeout(retry, TIMEOUT_MS);
      const sentAt = performance.now();
      try {
        const response = await fetch("/api/races/current", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return retry();
        const body: unknown = await response.json();
        if (session !== generation) return;
        const receivedAt = performance.now();
        window.clearTimeout(sampleTimer);
        // A slow or overtaken GET isn't a reliable sample. Keep the healthy
        // stream and try another measurement without opening a second one.
        const sync = receivedAt - sentAt <= MAX_RTT_MS
          ? clock.receive(body, receivedAt, sentAt) : null;
        if (!sync) {
          sampleTimer = window.setTimeout(measure, 1000);
          return;
        }
        measured = true;
        if (streaming) delaySeconds = 1;
        playback.update(sync);
      } catch {
        retry();
      }
    }

    try {
      source = new EventSource("/api/races/events");
      streamTimer = window.setTimeout(retry, TIMEOUT_MS);
      source.addEventListener("race", event => {
        if (session !== generation) return;
        try {
          const sync = clock.receive(JSON.parse(event.data), performance.now());
          window.clearTimeout(streamTimer);
          streaming = true;
          if (measured) delaySeconds = 1;
          if (sync) playback.update(sync);
        } catch {
          retry();
        }
      });
      source.addEventListener("pool", event => {
        if (session !== generation) return;
        try {
          clock.receivePool(JSON.parse(event.data));
        } catch {
          // 잘못된 금액 프레임은 버리고 기존 중계를 계속 사용한다.
        }
      });
      source.addEventListener("metrics", event => {
        if (session !== generation) return;
        try {
          clock.receiveMetrics(JSON.parse(event.data));
        } catch {
          // 손상된 지표는 건너뛰고 중계를 유지한다.
        }
      });
      source.addEventListener("cheer", event => {
        if (session !== generation || !current || document.hidden) return;
        try {
          if (cheers.receive(JSON.parse(event.data), current)) crowd();
        } catch {
          // 응원 프레임 하나가 손상돼도 경기 피드는 유지한다.
        }
      });
      source.addEventListener("unavailable", retry);
      source.onerror = retry;
      void measure();
    } catch {
      retry();
    }
  }

  function hide() {
    pageHidden = true;
    connect();
  }

  function show() {
    if (!pageHidden) return;
    pageHidden = false;
    connect();
  }

  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  window.addEventListener("offline", connect);
  window.addEventListener("online", connect);
  window.addEventListener("arena-session-started", connect);
  document.addEventListener("visibilitychange", connect);
  connect();
  return () => {
    disposed = true;
    compact.removeEventListener("change", resize);
    disconnect();
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
    window.removeEventListener("offline", connect);
    window.removeEventListener("online", connect);
    window.removeEventListener("arena-session-started", connect);
    document.removeEventListener("visibilitychange", connect);
  };
}
