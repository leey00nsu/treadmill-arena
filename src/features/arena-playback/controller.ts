import { DISPLAY_MS } from "../../shared/replay/timing";
import type { ReactionKind } from "../../shared/cheers";
import { MarqueeBoard } from "./marquee-board";
import { GoldenBoard } from "./golden-board";
import { CheerBoard } from "./cheer-board";
import { createArenaPlayback, type ArenaPlayback } from "./playback";
import type { PoolStore } from "./pool";
import { createSeatedAudience, type SeatedAudience } from "./seating";
import { claimReload, readyVersion } from "./runtime-update";
import { createArenaSync, type ArenaSync, type MetricsStore } from "./sync";

export type UpdateState = {
  status: "updating";
  delaySeconds?: number;
  retry: () => void;
  manualLoad?: boolean;
  draining?: ArenaSync["snapshot"];
};

type ConnectionState =
  | UpdateState
  | { status: "connecting" | "paused" | "offline" }
  | { status: "retrying"; delaySeconds: number; retry: () => void };

type LiveState = { status: "live"; sync: ArenaSync; playback: ArenaPlayback; metrics: MetricsStore; audience: SeatedAudience };
export type LandingState = ConnectionState | LiveState;
export type ArenaState = ConnectionState | (LiveState & { pool: PoolStore; cheers: CheerBoard; marquee: MarqueeBoard });

const MAX_RTT_MS = 1000;
const TIMEOUT_MS = 10_000;

export function watchLanding(publish: (state: LandingState) => void, version?: string) {
  return watchBroadcast({ connection: publish, live: publish, version });
}

// Only free reactions vote in the crowd window. Golden cues belong to the
// first visible frame, which can be much later than this SSE delivery.
export function receiveReaction(value: unknown, sync: ArenaSync, openedAt: number,
  cheers: CheerBoard, golden: GoldenBoard) {
  if ((value as { golden?: boolean })?.golden === true) {
    golden.receive(value, openedAt);
    return false;
  }
  return cheers.receive(value, sync, openedAt);
}

export function watchArena(publish: (state: ArenaState) => void, crowd: (kind: ReactionKind, sequence: number) => void,
  stopCrowd: () => void, retainCrowd?: (active: ReadonlySet<number>) => void, golden = new GoldenBoard(), version?: string) {
  const marquee = new MarqueeBoard();
  const cheers = new CheerBoard();
  cheers.subscribe(() => {
    const live = cheers.getSnapshot();
    if (!live.length) stopCrowd();
    else retainCrowd?.(new Set(live.map(item => item.sequence)));
  });
  let current: ArenaSync | undefined;
  function clearCheers() {
    current = undefined;
    cheers.clear();
  }
  return watchBroadcast({
    connection: publish, version,
    live(state, pool) {
      if (current && (current.snapshot.raceId !== state.sync.snapshot.raceId ||
          state.sync.snapshot.status !== "RACING")) clearCheers();
      golden.sync(state.sync.snapshot);
      cheers.reconcile(state.sync);
      current = state.sync;
      publish({ ...state, pool, cheers, marquee });
    },
    arena: {
      marquee,
      cheer(value, openedAt) {
        const kind = current && receiveReaction(value, current, openedAt, cheers, golden);
        if (kind) crowd(kind, cheers.getSnapshot().at(-1)!.sequence);
      },
      clear() { clearCheers(); golden.clear(); marquee.clear(); },
      audience(store) {
        cheers.setAudience(store.getSnapshot());
        golden.setAudience(store);
      },
    },
  });
}

// 같은 탭에서 경로 전환 중 두 화면의 마운트가 겹쳐도 이전 구독부터 닫는다.
let stopWatching: (() => void) | undefined;

function watchBroadcast({ connection: publish, live, arena, version }: {
  version?: string;
  connection: (state: ConnectionState) => void;
  live: (state: LiveState, pool: PoolStore) => void;
  arena?: {
    marquee: MarqueeBoard;
    cheer: (value: unknown, openedAt: number) => void;
    clear: () => void;
    audience: (store: SeatedAudience) => void;
  };
}) {
  stopWatching?.();
  const audience = createSeatedAudience();
  const unsubscribe = arena && audience.subscribe(() => arena.audience(audience));
  const clock = createArenaSync();
  let displayedRound: number | undefined;
  let resultTimer: number | undefined;
  const playback = createArenaPlayback((sync, playback) => {
    const race = sync.snapshot;
    // DB의 종료 시각과 탭에서 결과를 처음 받은 시각은 다르다. 재접속으로 표시 시간을 다시 시작하지 않는다.
    if (race.runtime && (race.status === "RESULT" || race.status === "CANCELLED") && displayedRound !== race.roundNumber) {
      displayedRound = race.roundNumber;
      window.clearTimeout(resultTimer);
      resultTimer = window.setTimeout(() => {
        resultTimer = undefined;
        if (updating) connect();
      }, DISPLAY_MS);
    } else if (resultTimer !== undefined && race.roundNumber !== displayedRound) {
      window.clearTimeout(resultTimer);
      resultTimer = undefined;
    }
    live({ status: "live", sync, playback, metrics: clock.metrics, audience }, clock.pool);
  });
  let generation = 0;
  let source: EventSource | undefined;
  let request: AbortController | undefined;
  let retryTimer: number | undefined;
  let streamTimer: number | undefined;
  let sampleTimer: number | undefined;
  let delaySeconds = 1;
  let updating = false;
  let draining: ArenaSync["snapshot"] | undefined;
  let pageHidden = false;
  let disposed = false;

  function disconnect() {
    generation++;
    arena?.clear();
    audience.clear();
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

  function updateNotice(delaySeconds?: number) {
    publish({ status: "updating", delaySeconds, retry: connect, draining });
  }

  function connect() {
    if (disposed) return;
    disconnect();
    if (updating && resultTimer !== undefined) return;
    if ((updating || draining) && (pageHidden || document.hidden || !navigator.onLine)) return updateNotice();
    if (pageHidden || document.hidden) return publish({ status: "paused" });
    if (!navigator.onLine) return publish({ status: "offline" });

    const session = generation;
    const controller = new AbortController();
    request = controller;
    let streaming = false;
    let openedAt = Infinity;
    let pending: ArenaSync | null = null;
    let measured = false;
    if (updating || draining) updateNotice();
    else publish({ status: "connecting" });

    function retry() {
      if (session !== generation) return;
      disconnect();
      retryTimer = window.setTimeout(connect, delaySeconds * 1000);
      if (updating || draining) updateNotice(delaySeconds);
      else publish({ status: "retrying", delaySeconds, retry: connect });
      delaySeconds = Math.min(delaySeconds * 2, 16);
    }

    if (updating) {
      sampleTimer = window.setTimeout(retry, TIMEOUT_MS);
      void readyVersion(controller.signal).then(ready => {
        if (session !== generation) return;
        if (!ready) return retry();
        if (version && ready !== version) {
          disconnect();
          if (claimReload(ready)) window.location.reload();
          else publish({ status: "updating", manualLoad: true, retry: () => window.location.reload() });
          return;
        }
        updating = false;
        connect();
      }).catch(retry);
      return;
    }

    function checkRuntime(sync: ArenaSync) {
      const runtime = sync.snapshot.runtime;
      if (!runtime) return true;
      version ??= runtime.version ?? undefined;
      if (runtime.phase !== "SWITCHING" && runtime.version === version) {
        draining = runtime.phase === "DRAINING" ? sync.snapshot : undefined;
        return true;
      }
      draining = undefined;
      updating = true;
      connect();
      return false;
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
        if (!checkRuntime(sync)) return;
        measured = true;
        if (streaming) delaySeconds = 1;
        // 홈은 현재 조회만 성공한 동안 LIVE를 표시하지 않는다.
        if (streaming || arena) playback.update(sync);
        else pending = sync;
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
          const snapshot = JSON.parse(event.data);
          // Use the first SSE timestamp even if a faster GET advanced the race clock.
          if (!streaming) openedAt = Date.parse(snapshot.serverTime);
          const sync = clock.receive(snapshot, performance.now()) ?? pending;
          pending = null;
          window.clearTimeout(streamTimer);
          streaming = true;
          if (measured) delaySeconds = 1;
          if (sync && checkRuntime(sync)) playback.update(sync);
        } catch {
          retry();
        }
      });
      function receiveAudience(event: MessageEvent) {
        if (session !== generation) return;
        const receive = event.type === "audience-self" ? audience.receiveSelf : audience.receive;
        try {
          if (receive(JSON.parse(event.data))) return;
        } catch {
          // Recover malformed frames and sequence gaps with a fresh private key and roster.
        }
        retry();
      }
      source.addEventListener("audience-self", receiveAudience);
      source.addEventListener("audience", receiveAudience);
      if (arena) source.addEventListener("pool", event => {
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
      if (arena) source.addEventListener("marquee", event => {
        if (session !== generation) return;
        try {
          arena.marquee.receive(JSON.parse(event.data), performance.now(), !document.hidden);
        } catch {
          // 광고 프레임 하나가 손상돼도 경기 중계는 유지한다.
        }
      });
      if (arena) source.addEventListener("cheer", event => {
        if (session !== generation || document.hidden) return;
        try {
          arena.cheer(JSON.parse(event.data), openedAt);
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
  window.addEventListener("arena-session-changed", connect);
  document.addEventListener("visibilitychange", connect);
  function stop() {
    if (disposed) return;
    disposed = true;
    window.clearTimeout(resultTimer);
    stopWatching = undefined;
    disconnect();
    unsubscribe?.();
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
    window.removeEventListener("offline", connect);
    window.removeEventListener("online", connect);
    window.removeEventListener("arena-session-changed", connect);
    document.removeEventListener("visibilitychange", connect);
  }
  stopWatching = stop;
  connect();
  return stop;
}
