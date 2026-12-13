import type { CheerEvent } from "../../shared/cheers";
import { raceSnapshot, type RaceMetrics, type RaceRead, type RaceSnapshot } from "./snapshot";
import { DISPLAY_MS } from "./transition";

const MAX_PENDING_CHEERS = 32;
const POLL_MS = 200;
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
type Listener = (state: FeedState | string | null) => void;

export function createRaceFeed(read: () => Promise<RaceRead>, monotonic = () => performance.now()) {
  const listeners = new Set<Listener>();
  let timer: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<FeedState | null> | undefined;

  async function readOnce() {
    const start = monotonic();
    const data = await read();
    const elapsed = Math.ceil(monotonic() - start);
    const now = data.serverTime.getTime();
    const race = data.race;
    const terminal = race?.cancelledAt ?? race?.raceEndsAt;
    // 조회 중 마감 등을 지났을 가능성이 있으면 DB 시각으로 다시 판정한다.
    const boundaries = [race?.bettingEndsAt.getTime(), race?.raceStartsAt?.getTime(),
      race?.raceEndsAt?.getTime(), terminal && terminal.getTime() + DISPLAY_MS];
    if (elapsed > 250 || boundaries.some((at) => at != null && now < at && at <= now + elapsed)) return null;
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

  let polling = false;
  async function poll() {
    if (polling) return;
    polling = true;
    const state = await latest(() => listeners.size > 0).catch(() => null);
    polling = false;
    for (const listener of listeners) listener(state);
  }

  function broadcastCheer(event: CheerEvent) {
    const chunk = `event: cheer\ndata: ${JSON.stringify(event)}\n\n`;
    for (const listener of listeners) listener(chunk);
  }

  async function current(request?: Request) {
    try {
      return Response.json((await latest(() => !request?.signal.aborted)).snapshot, { headers: cacheHeaders });
    } catch {
      return retryResponse();
    }
  }

  async function events(request: Request, onBetting?: BettingObserver) {
    const { signal } = request;
    if (signal.aborted) return new Response(null, { status: 204 });
    let initial: FeedState;
    try {
      initial = await latest(() => !signal.aborted);
    } catch {
      return retryResponse();
    }

    const headers = { ...cacheHeaders, "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no" };
    // HEAD는 초기 조회로 가용성만 확인한다. 본문이 없어 구독을 정리할 기회가 없다.
    if (request.method === "HEAD") return new Response(null, { headers });

    let unsubscribe: () => void;
    const cheers: string[] = [];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let lastSent = monotonic();
        let previous = initial.snapshot;
        let participantCount = initial.participantCount;
        let viewerCount = 0;

        function metrics() {
          viewerCount = listeners.size;
          const value: RaceMetrics = { raceId: previous.raceId, viewerCount, participantCount };
          return `event: metrics\ndata: ${JSON.stringify(value)}\n\n`;
        }

        function observe(snapshot: RaceSnapshot, reason: "ENTER" | "NEW_ROUND") {
          if (onBetting && snapshot.status === "BETTING") {
            const active = () => !signal.aborted && listeners.has(receive) &&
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

        function receive(state: FeedState | string | null) {
          try {
            // 한꺼번에 도착한 응원은 다음 읽기에서 한 청크로 보낸다. 정체된 구독만 종료한다.
            if (typeof state === "string") {
              if (controller.desiredSize && !cheers.length) controller.enqueue(encoder.encode(state));
              else if (cheers.length < MAX_PENDING_CHEERS) cheers.push(state);
              else return close();
              return;
            }
            if (!state) {
              if (controller.desiredSize) {
                controller.enqueue(encoder.encode(`event: unavailable\ndata: ${JSON.stringify(unavailable)}\n\n`));
              }
              return close();
            }
            const next = state.snapshot;
            const changed = changedAfter(previous, next);
            const sameRace = next.raceId === previous.raceId;
            const increased = (next.status === "BETTING" || next.status === "LOCKED") && previous.status === next.status &&
              sameRace && next.totalBetPool > previous.totalBetPool;
            const newRace = changed && !sameRace;
            const moreBettors = sameRace && state.participantCount > participantCount;
            const updateMetrics = viewerCount !== listeners.size || newRace || moreBettors;
            if (!changed && !increased && !updateMetrics && monotonic() - lastSent < KEEPALIVE_MS) return;
            // 느린 소비자는 이전 상태를 쌓지 않고 새 연결에서 현재 상태를 받는다.
            if (!controller.desiredSize) return close();
            let chunk = "";
            if (changed) {
              previous = next;
              chunk = frame(next);
            } else if (increased) {
              previous = next;
              const pool = {
                ...(next.status === "LOCKED" ? { status: "LOCKED" } : {}),
                raceId: next.raceId, totalBetPool: next.totalBetPool,
                entries: next.entries.map(({ racerId, userBetPool }) => ({ racerId, userBetPool })),
              };
              chunk = `event: pool\ndata: ${JSON.stringify(pool)}\n\n`;
            }
            if (updateMetrics) {
              if (newRace || moreBettors) participantCount = state.participantCount;
              chunk += metrics();
            }
            controller.enqueue(encoder.encode(chunk || ": keep-alive\n\n"));
            if (changed) observe(next, "NEW_ROUND");
            lastSent = monotonic();
          } catch {
            unsubscribe();
            controller.error(new Error("경기 중계가 중단되었습니다."));
          }
        }

        unsubscribe = () => {
          // 연결이 끝날 때까지 원본 요청을 유지해 중단 신호를 받는다.
          request.signal.removeEventListener("abort", close);
          listeners.delete(receive);
          if (!listeners.size) {
            clearInterval(timer);
            timer = undefined;
          }
        };
        if (signal.aborted) return close();
        signal.addEventListener("abort", close, { once: true });
        listeners.add(receive);
        // 한 번의 조회에서 나온 이벤트는 한 청크로 전송해 큐를 하나만 사용한다.
        controller.enqueue(encoder.encode(frame(previous) + metrics()));
        observe(previous, "ENTER");
        timer ??= setInterval(poll, POLL_MS);
      },
      pull(controller) {
        if (cheers.length) {
          controller.enqueue(encoder.encode(cheers.join("")));
          cheers.length = 0;
        }
      },
      cancel() { unsubscribe(); },
    });
    return new Response(stream, { headers });
  }

  return { current, events, broadcastCheer };
}
