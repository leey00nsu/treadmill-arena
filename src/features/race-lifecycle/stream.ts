import type { AudiencePending, AudienceSelf, AudienceTransition } from "../../shared/audience";
import type { MarqueeEvent } from "../../shared/marquee";
import { CHEER_LIFETIME_MS, type CheerEvent } from "../../shared/cheers";
import { createAudience, type AudienceLogin, type ReadAudience, type ReadAudienceName } from "./audience";
import type { CheerLogin } from "./cheers";
import { handoffFrame } from "./handoff";
import { displayDeadline, raceSnapshot, type RaceMetrics, type RaceRead, type RaceSnapshot } from "./snapshot";

const POLL_MS = 200;
const OPENING_DRAIN_MS = 1000;
const KEEPALIVE_MS = 15_000;
const cacheHeaders = { "Cache-Control": "no-store, no-transform" };
const unavailable = { code: "RACE_UNAVAILABLE", retryable: true };
const encoder = new TextEncoder();

function retryResponse() {
  return Response.json(unavailable, { status: 503, headers: { ...cacheHeaders, "Retry-After": "1" } });
}

function changedAfter(previous: RaceSnapshot, next: RaceSnapshot) {
  return next.roundNumber > previous.roundNumber ||
    (next.roundNumber === previous.roundNumber && next.sequence > previous.sequence);
}

function frame(snapshot: RaceSnapshot) {
  const id = `${snapshot.roundNumber}.${snapshot.sequence}`;
  return `id: ${id}\nevent: race\ndata: ${JSON.stringify(snapshot)}\n\n`;
}

export type BettingObserver = (
  event: { raceId: string; reason: "ENTER" | "NEW_ROUND" },
  active: () => boolean,
) => Promise<void>;

type FeedState = { snapshot: RaceSnapshot; participantCount: number };
type PendingCheer = {
  chunk: string; stallAt: number; expiresAt: number; raceId: string; golden: boolean; onSent?: (at: Date) => void;
  unsent?: { references: number; discard: () => void };
};

// A buffered event can still reach another stream. Only the last discard
// before the first enqueue proves that no broadcast took place.
function releaseCheer(item: PendingCheer) {
  if (item.unsent && --item.unsent.references === 0) item.unsent.discard();
}

type Sign = { revision: number; version: number; frame: Uint8Array };
type FeedUpdate = FeedState | PendingCheer | Sign | null;
type Listener = (state: FeedUpdate) => void;

export function createRaceFeed(
  read: () => Promise<RaceRead>,
  monotonic = () => performance.now(),
  readAudience?: ReadAudience,
  readName?: ReadAudienceName,
  readMarquee?: () => Promise<MarqueeEvent & { waiting?: number }>,
) {
  const audience = createAudience<Listener>(monotonic, readAudience);
  const { connections } = audience;
  let internal = 0;
  const streamCount = () => connections.size - internal;

  // Internal viewers use the same session lookup and roster, without an HTTP
  // stream or a delivery acknowledgement for paid reactions.
  function subscribeSpectator(login: CheerLogin, openedAt: number) {
    const member = audience.join(() => {}, login, openedAt);
    internal++;
    return {
      member,
      close() {
        if (!connections.has(member.proof)) return;
        audience.leave(member.proof, false);
        internal--;
      },
    };
  }

  // Stop old tabs immediately on a local credential change. Other workers
  // still verify live sessions on admission and every roster refresh.
  function revokeSession(token: string) {
    for (const connection of connections.values()) {
      if (connection.login?.token === token) connection.listener(null);
    }
  }

  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<FeedState | null> | undefined;

  async function readOnce() {
    const start = monotonic();
    const data = await read();
    const elapsed = Math.ceil(monotonic() - start);
    const now = data.serverTime.getTime();
    const race = data.race;
    // 조회 중 마감 등을 지났을 가능성이 있으면 DB 시각으로 다시 판정한다.
    const boundaries = [race?.bettingEndsAt.getTime(), race?.raceStartsAt?.getTime(),
      race?.raceEndsAt?.getTime(), displayDeadline(data)];
    if (elapsed > 250 || boundaries.some((at) => at != null && now < at && at <= now + elapsed * (data.clock?.rate ?? 1))) return null;
    const snapshot = raceSnapshot(data);
    return { snapshot, participantCount: race && snapshot.raceId !== null ? race.participantCount : 0 };
  }

  // 동시 요청과 모든 구독자가 진행 중인 조회 하나를 공유하되 완료된 상태는 캐시하지 않는다.
  async function latest(needed: () => boolean) {
    for (let attempt = 0; attempt < 2 && needed(); attempt++) {
      pending ??= readOnce().finally(() => { pending = undefined; });
      const state = await pending;
      if (state) return state;
    }
    throw new Error("경기 조회가 지연되거나 중단되었습니다.");
  }

  // A slow or unavailable advertising store must never hold up the race read.
  let readingSign = false;
  let newestRevision = -1;
  let boundary: ReturnType<typeof setTimeout> | undefined;
  async function pollSign() {
    if (!readMarquee || readingSign || !streamCount()) return;
    readingSign = true;
    try {
      const start = monotonic();
      const { revision, serverTimeMs, clock, paused, active, waiting = 0 } = await readMarquee();
      if (!streamCount() || revision < newestRevision) return;
      newestRevision = revision;
      clearTimeout(boundary);
      if (active?.endsAtMs != null && clock?.rate !== 0) {
        const left = (active.endsAtMs - serverTimeMs) / (clock?.rate ?? 1) - (monotonic() - start);
        if (left < POLL_MS) boundary = setTimeout(pollSign, Math.max(1, Math.ceil(left)));
        if (left <= 0) return;
      }
      const value: MarqueeEvent = {
        revision, serverTimeMs, ...(clock && { clock }), paused,
        ...(active && waiting > 0 && !paused ? { hasNext: true } : {}),
        active: active && {
          nickname: active.nickname, title: active.title, message: active.message,
          startedAtMs: active.startedAtMs, remainingMs: active.remainingMs, endsAtMs: active.endsAtMs,
        },
      };
      const sign = { revision, version: clock?.version ?? 0, frame: encoder.encode(`event: marquee\ndata: ${JSON.stringify(value)}\n\n`) };
      for (const { listener } of connections.values()) listener(sign);
    } catch {
      // The next shared poll retries. Clients expire the last interval independently.
    } finally {
      readingSign = false;
    }
  }

  let polling = false;
  async function poll() {
    void pollSign();
    if (polling) return;
    polling = true;
    void audience.refresh();
    const state = await latest(() => streamCount() > 0).catch(() => null);
    polling = false;
    for (const { listener } of connections.values()) listener(state);
  }

  function broadcastCheer(event: CheerEvent): void;
  function broadcastCheer(event: CheerEvent, onSent?: (at: Date) => void, onDiscard?: () => void): void;
  function broadcastCheer(event: CheerEvent, onSent?: (at: Date) => void, onDiscard?: () => void) {
    const chunk = `event: cheer\ndata: ${JSON.stringify(event)}\n\n`;
    // One shared acknowledgement per reaction, never serialized into the public event.
    const pending: PendingCheer = {
      chunk, stallAt: monotonic() + CHEER_LIFETIME_MS, expiresAt: Date.parse(event.serverTime) + CHEER_LIFETIME_MS,
      raceId: event.raceId, golden: !!event.golden,
      onSent: event.golden && typeof onSent === "function" ? onSent : undefined,
      unsent: event.golden && typeof onDiscard === "function" ? { references: 1, discard: onDiscard } : undefined,
    };
    for (const { listener } of connections.values()) listener(pending);
    releaseCheer(pending);
  }

  async function overview(seatCapacity: number) {
    const { snapshot, participantCount } = await latest(() => true);
    return {
      ...(snapshot.clock && { clock: snapshot.clock, raceId: snapshot.raceId }),
      asOf: snapshot.serverTime, status: snapshot.status, viewerCount: streamCount(),
      seatCount: Math.min(audience.count, seatCapacity), seatCapacity,
      roundDate: snapshot.status === "WAITING" ? null : snapshot.roundDate,
      dailyRoundNumber: snapshot.status === "WAITING" ? null : snapshot.dailyRoundNumber,
      roundNumber: snapshot.raceId ? snapshot.roundNumber : null,
      participantCount: snapshot.raceId ? participantCount : null,
    };
  }

  async function current(request?: Request) {
    try {
      return Response.json((await latest(() => !request?.signal.aborted)).snapshot, { headers: cacheHeaders });
    } catch {
      return retryResponse();
    }
  }

  async function audienceName(request: Request) {
    const headers = { "Cache-Control": "private, no-store" };
    const params = new URL(request.url).searchParams;
    const key = params.get("key");
    if (!key || params.size !== 1) return new Response(null, { status: 400, headers });
    try {
      const nickname = readName && !request.signal.aborted && await audience.nickname(key, readName);
      if (nickname && !request.signal.aborted) return Response.json({ nickname }, { headers });
      return new Response(null, { status: 204, headers });
    } catch {
      return new Response(null, { status: 503, headers });
    }
  }

  async function events(request: Request, onBetting?: BettingObserver, identify?: AudienceLogin) {
    const { signal } = request;
    if (signal.aborted) return new Response(null, { status: 204 });
    let initial: FeedState;
    try {
      initial = await latest(() => !signal.aborted);
    } catch {
      return retryResponse();
    }

    if (signal.aborted) return new Response(null, { status: 204 });
    const headers = {
      "Cache-Control": "private, no-store, no-transform",
      "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no",
    };
    // HEAD는 초기 조회로 가용성만 확인한다. 본문이 없어 구독을 정리할 기회가 없다.
    if (request.method === "HEAD") return new Response(null, { headers });

    // Admission and the first DB read can straddle the ownership change.
    const runtime = initial.snapshot.runtime;
    if (runtime && (runtime.phase === "SWITCHING" ||
        (process.env.RUNTIME_VERSION && runtime.version !== process.env.RUNTIME_VERSION))) {
      return new Response(handoffFrame, { headers });
    }

    let unsubscribe: () => void;
    const cheers: PendingCheer[] = [];
    let flush: () => void;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let lastSent = monotonic();
        let opening = true;
        let pendingState: FeedState | undefined;
        let previous = initial.snapshot;
        let sampledAt = lastSent;
        let participantCount = initial.participantCount;
        let viewerCount = 0;
        let cursor = 0;
        let lastKey: string | undefined;
        let firstKey: string | undefined;
        let signRevision = -1;
        let signVersion = -1;
        let pendingSign: Sign | undefined;
        let signBuffered = false;

        function metrics() {
          viewerCount = audience.count;
          const value: RaceMetrics = { raceId: previous.raceId, viewerCount, participantCount };
          return `event: metrics\ndata: ${JSON.stringify(value)}\n\n`;
        }

        function observe(snapshot: RaceSnapshot, reason: "ENTER" | "NEW_ROUND") {
          if (onBetting && snapshot.status === "BETTING") {
            const active = () => !signal.aborted && connections.has(self.proof) &&
              previous.raceId === snapshot.raceId && previous.status === "BETTING";
            void onBetting({ raceId: snapshot.raceId, reason }, active).catch(() => {
              console.error("관전 구제 처리를 완료하지 못했습니다.");
            });
          }
        }

        function close() {
          unsubscribe();
          controller.close();
        }

        // Legacy clients listen only to audience-self (once) and audience (requires
        // that same key). Keep other snapshots and deltas on a separate channel.
        function roster(initial = false) {
          const { key, proof } = self;
          const changed = key !== lastKey;
          let personal = "";
          if (initial && !key) {
            personal = `event: audience-pending\ndata: ${JSON.stringify({ proof } satisfies AudiencePending)}\n\n`;
          } else if (key && !firstKey) {
            firstKey = key;
            personal = `event: audience-self\ndata: ${JSON.stringify({ key, proof } satisfies AudienceSelf)}\n\n`;
          } else if (changed) {
            const transition: AudienceTransition = { key: key ?? null };
            personal = `event: audience-transition\ndata: ${JSON.stringify(transition)}\n\n`;
          }
          const channel = key && key === firstKey ? "audience" : "audience-preview";
          const changes = initial || changed ? audience.snapshot(channel) : audience.changesAfter(cursor, channel);
          cursor = audience.sequence;
          lastKey = key;
          return personal + changes;
        }

        function drain() {
          if (!cheers.length || previous.status === "LOCKED" || previous.status === "BETTING") return [];
          const now = monotonic();
          const gameMs = previous.clock && Date.parse(previous.serverTime) + (now - sampledAt) * previous.clock.rate;
          // A last-tick commit may reach the listener after the RESULT frame.
          const live = cheers.filter(item => {
            const eligible = item.raceId === previous.raceId && (item.golden
              ? previous.status === "RACING" || previous.status === "RESULT"
              : previous.status === "RACING" && (gameMs === undefined ? now < item.stallAt : gameMs < item.expiresAt));
            if (!eligible) releaseCheer(item);
            return eligible;
          });
          cheers.length = 0;
          return live;
        }

        function enqueue(prefix: string, live: PendingCheer[], suffix = "") {
          const chunk = prefix + live.map(item => item.chunk).join("") + suffix;
          try {
            controller.enqueue(encoder.encode(chunk || ": keep-alive\n\n"));
          } catch (error) {
            live.forEach(releaseCheer);
            throw error;
          }
          const at = new Date();
          for (const item of live) {
            item.unsent = undefined;
            const record = item.onSent;
            if (!record) continue;
            item.onSent = undefined;
            record(at);
          }
        }

        // A sender may have joined between polls. Deliver its public key first.
        flush = () => {
          if ((controller.desiredSize ?? 0) <= 0) return;
          opening = false;
          if (pendingState) {
            const state = pendingState;
            pendingState = undefined;
            receive(state);
            if ((controller.desiredSize ?? 0) <= 0) return;
          }
          signBuffered = false;
          const live = drain();
          if (live.length) enqueue(roster(), live, viewerCount !== audience.count ? metrics() : "");
          if (pendingSign && controller.desiredSize) {
            controller.enqueue(pendingSign.frame);
            signBuffered = !controller.desiredSize;
            pendingSign = undefined;
          }
        };

        function receive(state: FeedUpdate) {
          try {
            if (state && "revision" in state) {
              // Hold only the newest frame while the initial race chunk drains.
              if (state.revision > signRevision || state.version > signVersion) {
                signVersion = state.version;
                signRevision = state.revision;
                pendingSign = state;
                flush();
              }
              return;
            }
            // Bound stalled subscriptions by elapsed time, not by burst size.
            if (cheers.length && cheers[0].stallAt <= monotonic() && (controller.desiredSize ?? 0) <= 0) return close();
            if (state && "chunk" in state) {
              if (state.unsent) state.unsent.references++;
              cheers.push(state);
              flush();
              return;
            }
            if (!state) {
              if ((controller.desiredSize ?? 0) > 0) {
                controller.enqueue(encoder.encode(`event: unavailable\ndata: ${JSON.stringify(unavailable)}\n\n`));
              }
              return close();
            }
            const next = state.snapshot;
            // Preserve the terminal race transition for existing clients, then relinquish
            // the seat. Never forward a new owner's state on the previous subscription.
            const switching = next.runtime?.phase === "SWITCHING";
            if (switching || next.runtime?.version !== previous.runtime?.version) {
              if ((controller.desiredSize ?? 0) > 0 || signBuffered || opening) {
                controller.enqueue(encoder.encode((switching ? frame(next) : "") + handoffFrame));
              }
              return close();
            }
            // HTTP may not have pulled the opening chunk when a shared poll finishes.
            // Keep only the latest state and compute roster changes on the first pull.
            if (opening && (controller.desiredSize ?? 0) <= 0) {
              if (monotonic() - lastSent >= OPENING_DRAIN_MS) return close();
              pendingState = state;
              return;
            }
            const clockChanged = next.clock?.version !== previous.clock?.version;
            const changed = changedAfter(previous, next);
            const sameRace = next.raceId === previous.raceId;
            const runtimeChanged = next.roundNumber === previous.roundNumber && next.sequence === previous.sequence &&
              next.runtime?.phase !== previous.runtime?.phase;
            const increased = (next.status === "BETTING" || next.status === "LOCKED") && previous.status === next.status &&
              sameRace && next.totalBetPool > previous.totalBetPool;
            const newRace = changed && !sameRace;
            const moreBettors = sameRace && state.participantCount > participantCount;
            const updateMetrics = viewerCount !== audience.count || newRace || moreBettors;
            if (!changed && !clockChanged && !runtimeChanged && !increased && !updateMetrics && cursor === audience.sequence && lastKey === self.key &&
                monotonic() - lastSent < KEEPALIVE_MS) return;
            // 느린 소비자는 이전 상태를 쌓지 않고 새 연결에서 현재 상태를 받는다.
            // Never let a sign chunk consume the one slot reserved for race updates.
            if ((controller.desiredSize ?? 0) <= 0 && !signBuffered) return close();
            signBuffered = false;
            let chunk = "";
            if (changed || runtimeChanged || clockChanged) {
              previous = next;
              sampledAt = monotonic();
              if (next.clock && onBetting) audience.updateClock(self.proof, Date.parse(next.serverTime), next.clock.rate);
              chunk = frame(next);
            } else if (increased) {
              previous = next;
              sampledAt = monotonic();
              const pool = {
                ...(next.status === "LOCKED" ? { status: "LOCKED" } : {}),
                raceId: next.raceId, totalBetPool: next.totalBetPool,
                entries: next.entries.map(({ racerId, userBetPool }) => ({ racerId, userBetPool })),
              };
              chunk = `event: pool\ndata: ${JSON.stringify(pool)}\n\n`;
            }
            if (newRace || moreBettors) participantCount = state.participantCount;
            enqueue(chunk + roster(), drain(), updateMetrics ? metrics() : "");
            if (changed) observe(next, "NEW_ROUND");
            lastSent = monotonic();
          } catch {
            unsubscribe();
            controller.error(new Error("경기 중계가 중단되었습니다."));
          }
        }

        const self = audience.join(receive, identify, onBetting ? Date.parse(initial.snapshot.serverTime) : undefined);
        if (initial.snapshot.clock && onBetting) {
          audience.updateClock(self.proof, Date.parse(initial.snapshot.serverTime), initial.snapshot.clock.rate);
        }
        unsubscribe = () => {
          // 연결이 끝날 때까지 원본 요청을 유지해 중단 신호를 받는다.
          request.signal.removeEventListener("abort", close);
          pendingState = undefined;
          cheers.forEach(releaseCheer);
          cheers.length = 0;
          audience.leave(self.proof);
          if (!streamCount()) {
            clearTimeout(boundary);
            clearInterval(timer);
            timer = undefined;
          }
        };
        if (signal.aborted) return close();
        signal.addEventListener("abort", close, { once: true });
        controller.enqueue(encoder.encode(frame(previous) + roster(true) + metrics()));
        observe(previous, "ENTER");
        void pollSign();
        timer ??= setInterval(poll, POLL_MS);
      },
      pull() { flush(); },
      cancel() { unsubscribe(); },
    });
    return new Response(stream, { headers });
  }

  return {
    current, overview, events, revokeSession, audienceName, broadcastCheer, audienceKey: audience.audienceKey, viewProof: audience.viewProof,
    audienceMembers: audience.members, subscribeSpectator, refreshAudience: audience.refresh, get audienceCount() { return audience.count; },
  };
}
