import { reportPlayback } from "../../shared/local-dev/telemetry";
import { setBroadcastWaiting } from "../../shared/broadcast-wait";
import { isDailyRound } from "../../shared/daily-round";
import { DISPLAY_MS } from "../../shared/replay/timing";
import type { ReactionKind } from "../../shared/cheers";
import { MarqueeBoard } from "./marquee-board";
import { GoldenBoard } from "./golden-board";
import { CheerBoard } from "./cheer-board";
import { createArenaPlayback, type ArenaPlayback } from "./playback";
import type { PoolStore } from "./pool";
import { createSeatedAudience, type SeatedAudience } from "./seating";
import { claimReload, compatibleBuild, directSource, readReady, readyVersion, type RuntimeBuild } from "./runtime-update";
import { createArenaSync, readEnvelope, type ArenaSync, type MetricsStore } from "./sync";

export type UpdateState = {
  status: "updating";
  delaySeconds?: number;
  retry: () => void;
  manualLoad?: boolean;
  holding: boolean;
  delayed: boolean;
};

type ConnectionState =
  | UpdateState
  | { status: "connecting" | "paused" | "offline" }
  | { status: "retrying"; delaySeconds: number; retry: () => void };

type LiveState = { resultVisible?: () => void; status: "live"; sync: ArenaSync; playback: ArenaPlayback; metrics: MetricsStore; audience: SeatedAudience };
type BroadcastState<T> = T | (ConnectionState & { frame?: T });
type ArenaLive = LiveState & { pool: PoolStore; cheers: CheerBoard; marquee: MarqueeBoard };
export type LandingState = BroadcastState<LiveState>;
export type ArenaState = BroadcastState<ArenaLive>;

const MAX_RTT_MS = 1000;
const TIMEOUT_MS = 10_000;

export function watchLanding(publish: (state: LandingState) => void, version?: string) {
  let frame: LiveState | undefined;
  return watchBroadcast({
    connection: state => publish({ ...state, frame }), version,
    live(state) { frame = state; publish(state); },
  });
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
  let frame: ArenaLive | undefined;
  let current: ArenaSync | undefined;
  function clearCheers() {
    current = undefined;
    cheers.clear();
  }
  return watchBroadcast({
    connection: state => publish({ ...state, frame }), version,
    live(state, pool) {
      if (current && (current.snapshot.raceId !== state.sync.snapshot.raceId ||
          state.sync.snapshot.status !== "RACING")) clearCheers();
      golden.sync(state.sync.snapshot, state.sync);
      cheers.reconcile(state.sync);
      current = state.sync;
      frame = { ...state, pool, cheers, marquee };
      publish(frame);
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
  let audience = createSeatedAudience();
  const trackAudience = () => arena && audience.subscribe(() => arena.audience(audience));
  let unsubscribe = trackAudience();
  let clock = createArenaSync();
  let displayedRound: number | undefined;
  let draining = false;
  let displayUntil = 0;
  let resultVisible: (() => void) | undefined;
  const playback = createArenaPlayback((sync, playback) => {
    if (process.env.NODE_ENV === "development") reportPlayback("offset", sync.offsetMs - performance.timeOrigin);
    const race = sync.snapshot;
    draining = race.runtime?.phase === "DRAINING";
    if (race.runtime && (race.status === "RESULT" || race.status === "CANCELLED") && displayedRound !== race.roundNumber) {
      displayedRound = race.roundNumber;
      displayUntil = performance.now() + DISPLAY_MS;
      // The React commit may trail delivery. Extend once from the first
      // visible result, keeping the delivery deadline for headless clients.
      const visible = () => {
        if (disposed || resultVisible !== visible) return;
        resultVisible = undefined;
        displayUntil = performance.now() + DISPLAY_MS;
        if (waitingSince !== undefined) updateNotice();
      };
      resultVisible = visible;
    } else if (race.roundNumber !== displayedRound) {
      displayUntil = 0;
      resultVisible = undefined;
    }
    live({ status: "live", sync, playback, metrics: clock.metrics, audience, resultVisible }, clock.pool);
  });
  let generation = 0;
  let source: EventSource | undefined;
  let request: AbortController | undefined;
  let retryTimer: number | undefined;
  let streamTimer: number | undefined;
  let sampleTimer: number | undefined;
  let noticeTimer: number | undefined;
  let delaySeconds = 1;
  let waitingSince: number | undefined;
  let page: RuntimeBuild | undefined = version ? { version } : undefined;
  let pageHidden = false;
  let disposed = false;

  function clearLive() {
    arena?.clear();
    audience.clear();
    clock.pause(performance.now());
    if (disposed) playback.clear();
    else playback.pause();
    request?.abort();
    window.clearTimeout(sampleTimer);
  }

  function disconnect() {
    generation++;
    clearLive();
    if (process.env.NODE_ENV === "development" && source) reportPlayback("disconnect");
    source?.close();
    source = undefined;
    window.clearTimeout(retryTimer);
    window.clearTimeout(streamTimer);
    window.clearTimeout(noticeTimer);
  }

  function suspended() {
    return pageHidden || document.hidden || !navigator.onLine;
  }

  // A heartbeat only proves that the waiting connection is alive. Both UI
  // deadlines survive retries and suspension, including a backgrounded tab.
  function updateNotice(delaySeconds?: number, manualLoad = false) {
    const now = performance.now();
    waitingSince ??= now;
    setBroadcastWaiting(true);
    const remaining = waitingSince + 30_000 - now;
    const holding = displayUntil > now;
    window.clearTimeout(noticeTimer);
    if (!suspended() && !manualLoad && (holding || remaining > 0)) {
      noticeTimer = window.setTimeout(() => updateNotice(delaySeconds), holding ? displayUntil - now : remaining);
    }
    const session = generation;
    publish({ status: "updating", delaySeconds, holding, delayed: remaining <= 0, manualLoad,
      retry() {
        if (session !== generation || disposed || waitingSince === undefined) return;
        if (manualLoad) window.location.reload();
        else connect(true);
      },
    });
  }

  function connect(probeFirst = false) {
    if (disposed) return;
    disconnect();
    if (waitingSince !== undefined) updateNotice();
    else if (pageHidden || document.hidden) return publish({ status: "paused" });
    else if (!navigator.onLine) return publish({ status: "offline" });
    else publish({ status: "connecting" });
    if (suspended()) return;

    const session = generation;
    const controller = new AbortController();
    request = controller;
    let waitingStream = false;
    let streaming = false;
    let openedAt = Infinity;
    let pending: ArenaSync | null = null;
    let measured = false;
    let verifying = false;
    let verified: Awaited<ReturnType<typeof readyVersion>>;
    const stale = () => session !== generation || controller.signal.aborted;

    function retry() {
      if (session !== generation) return;
      if (process.env.NODE_ENV === "development") reportPlayback("retry");
      disconnect();
      const retryGeneration = generation;
      function retryNow() {
        if (generation !== retryGeneration) return;
        // Only the interrupted DRAINING stream needs a preflight. A failed
        // probe must fall back to the gateway's waiting GET on the next try.
        connect(draining && streaming && !waitingStream && displayUntil <= performance.now());
      }
      retryTimer = window.setTimeout(retryNow, delaySeconds * 1000);
      if (waitingSince !== undefined || version) updateNotice(delaySeconds);
      else publish({ status: "retrying", delaySeconds, retry: retryNow });
      delaySeconds = Math.min(delaySeconds * 2, 16);
    }

    function watchStream() {
      window.clearTimeout(streamTimer);
      streamTimer = window.setTimeout(retry, TIMEOUT_MS);
    }

    function handoff() {
      if (!waitingStream) {
        waitingStream = true;
        draining = false;
        clearLive();
        updateNotice();
      }
      watchStream();
    }

    function resume() {
      if (!verified || !pending || !streaming) return;
      const { snapshot, sentAt, receivedAt } = verified;
      const race = pending.snapshot;
      if (race.runtime?.version !== verified.version || race.raceId !== snapshot.raceId ||
          race.roundNumber !== snapshot.roundNumber || race.sequence !== snapshot.sequence ||
          race.status !== snapshot.status) return retry();
      // A later SSE timestamp wins the stage, but the earlier GET midpoint
      // is still a valid calibration for the same stage.
      // A slow GET proves identity but cannot calibrate the stream clock.
      const slow = receivedAt - sentAt > MAX_RTT_MS;
      const sync = slow ? pending :
        clock.receive(snapshot, receivedAt, sentAt) ?? clock.calibrate(snapshot, receivedAt, sentAt);
      version = verified.version;
      if (page && page.version === version) page.buildId ??= verified.buildId;
      waitingSince = undefined;
      setBroadcastWaiting(false);
      verified = undefined;
      pending = null;
      window.clearTimeout(noticeTimer);
      delaySeconds = 1;
      measured = !slow;
      if (slow) sampleTimer = window.setTimeout(measure, 1000);
      playback.update(sync);
    }

    async function verify() {
      if (verifying || stale()) return;
      // Keep a late-arriving result on screen for the full display interval.
      const remaining = displayUntil - performance.now();
      if (remaining > 0 && (!pending || pending.snapshot.roundNumber !== displayedRound ||
          pending.snapshot.runtime?.version !== version ||
          (pending.snapshot.status !== "RESULT" && pending.snapshot.status !== "CANCELLED"))) {
        window.clearTimeout(sampleTimer);
        sampleTimer = window.setTimeout(verify, remaining);
        return;
      }
      verifying = true;
      window.clearTimeout(sampleTimer);
      sampleTimer = window.setTimeout(retry, TIMEOUT_MS);
      try {
        const ready = await readyVersion(controller.signal);
        if (stale()) return;
        window.clearTimeout(sampleTimer);
        if (!ready) return retry();
        if (pending && pending.snapshot.runtime?.version !== ready.version) return retry();
        if (!page || !compatibleBuild(page, ready)) {
          disconnect();
          if (claimReload(ready.version)) window.location.reload();
          else updateNotice(undefined, true);
          return;
        }
        verified = ready;
        if (streaming) resume();
        else open();
      } catch {
        if (!stale()) retry();
      }
    }

    function baseline(runtime: ArenaSync["snapshot"]["runtime"]) {
      if (!runtime?.version) return;
      version ??= runtime.version;
      page ??= { version };
      if (page.buildId || !directSource(page.version) || runtime.version !== page.version) return;
      const original = page;
      void readReady(AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT_MS)])).then(ready => {
        if (!stale() && ready?.version === original.version) original.buildId = ready.buildId;
      }).catch(() => {});
    }

    async function measure() {
      if (stale()) return;
      sampleTimer = window.setTimeout(retry, TIMEOUT_MS);
      const sentAt = performance.now();
      try {
        const response = await fetch("/api/races/current", { cache: "no-store", signal: controller.signal });
        if (stale()) return;
        if (!response.ok) return retry();
        const body = readEnvelope(await response.json());
        if (stale()) return;
        const receivedAt = performance.now();
        window.clearTimeout(sampleTimer);
        if (body.runtime?.phase === "SWITCHING" || (version && body.runtime?.version !== version)) {
          waitingSince ??= receivedAt;
          return connect(body.runtime?.phase !== "SWITCHING");
        }
        const sync = receivedAt - sentAt <= MAX_RTT_MS ? clock.receive(body, receivedAt, sentAt) : null;
        if (!sync) {
          sampleTimer = window.setTimeout(measure, 1000);
          return;
        }
        measured = true;
        if (streaming) delaySeconds = 1;
        // Even when the arena renders GET immediately, an equal or older opening
        // race frame must acknowledge the stream and cancel the startup timeout.
        if (!streaming) pending = sync;
        if (streaming || (arena && !body.runtime)) playback.update(sync);
      } catch {
        if (!stale()) retry();
      }
    }

    function open() {
      try {
        if (process.env.NODE_ENV === "development") reportPlayback("connect");
        source = new EventSource("/api/races/events");
        watchStream();
        source.addEventListener("handoff", event => {
          if (session !== generation) return;
          try {
            if (JSON.parse(event.data)?.waiting === true) return handoff();
          } catch { /* Reopen malformed streams. */ }
          retry();
        });
        source.addEventListener("reconnect", () => {
          if (session === generation && waitingStream) connect(true);
        });
        source.addEventListener("race", event => {
          if (stale()) return;
          try {
            const snapshot = readEnvelope(JSON.parse(event.data));
            if (process.env.NODE_ENV === "development") reportPlayback("receive");
            const runtime = snapshot.runtime;
            if (runtime?.phase === "SWITCHING") return handoff();
            if (waitingSince === undefined && version && runtime?.version !== version) {
              waitingSince = performance.now();
              return connect(true);
            }
            // After a lost handoff the old build may not know daily labels.
            // Probe before decoding its payload. Never feed it into playback.
            if (waitingSince !== undefined && !verified && snapshot.status !== "WAITING" && !isDailyRound(snapshot)) {
              if (!verifying) connect(true);
              return;
            }
            // Returning from an accelerated local round can move server time
            // backwards. A future subscription floor would hide new reactions.
            if (snapshot.clock) openedAt = Math.min(openedAt, Date.parse(snapshot.serverTime));
            if (!streaming) {
              openedAt = Date.parse(snapshot.serverTime);
              if (waitingSince === undefined) baseline(runtime);
            }
            const sync = clock.receive(snapshot, performance.now()) ?? pending;
            if (!sync) return;
            window.clearTimeout(streamTimer);
            streaming = true;
            if (waitingSince !== undefined) {
              pending = sync;
              if (verified) resume();
              else void verify();
              return;
            }
            pending = null;
            if (measured) delaySeconds = 1;
            playback.update(sync);
          } catch {
            retry();
          }
        });
        const audienceEvents = new Map([
          ["audience-pending", audience.receivePending],
          ["audience-self", audience.receiveSelf],
          ["audience-transition", audience.receiveTransition],
          ["audience-preview", audience.receive],
          ["audience", audience.receive],
        ]);
        function receiveAudience(event: MessageEvent) {
          if (stale()) return;
          try {
            if (audienceEvents.get(event.type)?.(JSON.parse(event.data))) return;
          } catch {
            // Recover malformed frames and sequence gaps with a fresh private key and roster.
          }
          retry();
        }
        for (const type of audienceEvents.keys()) source.addEventListener(type, receiveAudience);
        if (arena) source.addEventListener("pool", event => {
          if (stale()) return;
          try {
            clock.receivePool(JSON.parse(event.data));
          } catch {
            // 잘못된 금액 프레임은 버리고 기존 중계를 계속 사용한다.
          }
        });
        source.addEventListener("metrics", event => {
          if (stale()) return;
          try {
            clock.receiveMetrics(JSON.parse(event.data));
          } catch {
            // 손상된 지표는 건너뛰고 중계를 유지한다.
          }
        });
        if (arena) source.addEventListener("marquee", event => {
          if (stale()) return;
          try {
            arena.marquee.receive(JSON.parse(event.data), performance.now(), waitingSince === undefined && !document.hidden);
          } catch {
            // 광고 프레임 하나가 손상돼도 경기 중계는 유지한다.
          }
        });
        if (arena) source.addEventListener("cheer", event => {
          if (stale() || waitingSince !== undefined || document.hidden) return;
          try {
            arena.cheer(JSON.parse(event.data), openedAt);
          } catch {
            // 응원 프레임 하나가 손상돼도 경기 피드는 유지한다.
          }
        });
        source.addEventListener("unavailable", retry);
        source.onerror = retry;
      } catch {
        retry();
      }
    }

    if (waitingSince !== undefined) {
      // Start a new sequence and clock baseline without mutating the held frame.
      unsubscribe?.();
      audience = createSeatedAudience();
      unsubscribe = trackAudience();
      clock = createArenaSync();
      if (probeFirst) return void verify();
    }
    open();
    if (waitingSince === undefined) void measure();
  }

  function restart() {
    if (draining || displayUntil > performance.now()) waitingSince ??= performance.now();
    connect();
  }

  function reloadMedia() {
    playback.clear();
    restart();
  }

  function hide() {
    pageHidden = true;
    restart();
  }

  function show() {
    if (!pageHidden) return;
    pageHidden = false;
    connect();
  }

  if (process.env.NODE_ENV === "development") window.addEventListener("arena-reload-media", reloadMedia);
  window.addEventListener("pagehide", hide);
  window.addEventListener("pageshow", show);
  window.addEventListener("offline", restart);
  window.addEventListener("online", restart);
  window.addEventListener("arena-session-changed", restart);
  document.addEventListener("visibilitychange", restart);
  function stop() {
    if (disposed) return;
    disposed = true;
    stopWatching = undefined;
    disconnect();
    unsubscribe?.();
    setBroadcastWaiting(false);
    if (process.env.NODE_ENV === "development") window.removeEventListener("arena-reload-media", reloadMedia);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("pageshow", show);
    window.removeEventListener("offline", restart);
    window.removeEventListener("online", restart);
    window.removeEventListener("arena-session-changed", restart);
    document.removeEventListener("visibilitychange", restart);
  }
  stopWatching = stop;
  connect();
  return stop;
}
