import { createHash, randomUUID } from "node:crypto";
import { isPublicNickname } from "../../entities/player-profile/policy";
import {
  CHEER_COOLDOWN_MS, GOLDEN_CHEER_PRICE, isPhrase, isPositivePhrase, reactionKind,
  type CheerEvent, type CheerRequest, type CheerStatusRequest, type GoldenCheerRequest, type Phrase, type ReactionKind,
} from "../../shared/cheers";
import { checkRacerIds, MAX_ID_BYTES } from "../../shared/replay/format";
import { simulationTickAtViewingTime } from "../../shared/replay/timing";
import type { CurrentRace } from "./snapshot";

export type CheerLogin = { userId: string; token: string; scope?: string };
export type CheerState = Pick<CurrentRace, "raceStartsAt" | "raceEndsAt" | "endTick" | "eliminations"> & {
  overtimePlaybackRate: number | null;
  raceId: string | null;
  status: CurrentRace["status"] | null;
  entered: boolean;
  nickname: string | null;
  expiresAt: Date | null;
  realTime?: Date; clock?: { rate: number };
  serverTime: Date;
  sampledAt: number;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Input = (Required<CheerRequest> & { golden?: false }) | GoldenCheerRequest;

function validRacer(racerId: unknown): racerId is string {
  if (typeof racerId !== "string" || Buffer.byteLength(racerId) > MAX_ID_BYTES) return false;
  try {
    checkRacerIds([racerId]);
    return true;
  } catch {
    return false;
  }
}

function parseCheer(body: unknown): Input | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const { raceId, racerId, phrase, proof, requestId, golden, expectedPrice, scope } = body as Record<string, unknown>;
  const size = Object.keys(body).length;
  if (typeof proof !== "string" || !proof || proof.length > 128 ||
      typeof raceId !== "string" || !uuid.test(raceId) || !validRacer(racerId) || !isPhrase(phrase) ||
      (requestId !== undefined && (typeof requestId !== "string" || !uuid.test(requestId)))) return;
  const target = { raceId: raceId.toLowerCase(), racerId, proof };
  if (golden === true) {
    if (size !== 8 || !requestId || !isPositivePhrase(phrase) || typeof scope !== "string" || !scope ||
        typeof expectedPrice !== "number" || !Number.isSafeInteger(expectedPrice)) return;
    return { ...target, phrase, golden, expectedPrice, scope, requestId: requestId.toLowerCase() };
  }
  if (size !== (requestId === undefined ? 4 : 5)) return;
  return { ...target, phrase, requestId: requestId?.toLowerCase() ?? randomUUID() };
}

export function parseCheerStatus(body: unknown): CheerStatusRequest | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const { raceId, scope, requestId, racerId, phrase } = body as Record<string, unknown>;
  if (typeof raceId !== "string" || !uuid.test(raceId) || typeof scope !== "string" || !scope) return;
  const target = { raceId: raceId.toLowerCase(), scope };
  if (Object.keys(body).length === 2) return target;
  if (Object.keys(body).length !== 5 || typeof requestId !== "string" || !uuid.test(requestId) ||
      !validRacer(racerId) || !isPositivePhrase(phrase)) return;
  return { ...target, requestId: requestId.toLowerCase(), racerId, phrase };
}

type Receipt = {
  raceId: string; racerId: string; kind: ReactionKind; acceptedAt: Date; golden?: boolean; phrase?: Phrase | null;
};
export function matchesReceipt(previous: Receipt, input: Pick<Input, "raceId" | "racerId" | "phrase" | "golden">) {
  return previous.raceId === input.raceId && previous.racerId === input.racerId &&
    previous.kind === reactionKind(input.phrase) && !!previous.golden === !!input.golden &&
    (!input.golden || previous.phrase === input.phrase);
}

export function replayCheer(previous: Receipt, input: Input): CheerDecision {
  return matchesReceipt(previous, input) ? accepted(previous.acceptedAt.getTime())
    : { status: 409, body: { code: "KEY_CONFLICT" } };
}

export type CheerDecision = {
  status: number;
  body: { code: string; retryAtMs?: number; retryAfterMs?: number } | { accepted: true; retryAtMs: number };
  fresh?: Receipt & { viewingMs: number; nickname: string; appearance?: { avatar: string; title: string | null } };
};
type Read = (login: CheerLogin, racerId: string) => Promise<CheerState>;
type RecordBroadcast = (userId: string, requestId: string, at: Date) => Promise<void>;

async function confirmBroadcast(record: RecordBroadcast, userId: string, requestId: string, at: Date) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await record(userId, requestId, at);
      return;
    } catch {
      // Only retry the idempotent evidence write, even if its response was lost.
    }
  }
  console.error("황금 응원 최초 송출 시각을 저장하지 못했습니다.");
}

export type CheerStore = {
  recordBroadcast?: RecordBroadcast;
  transact: (login: CheerLogin, input: Input,
    decide: (state: CheerState, previous?: Receipt, until?: number) => CheerDecision) => Promise<CheerDecision>;
};

function accepted(time: number): CheerDecision {
  return { status: 200, body: { accepted: true, retryAtMs: time + CHEER_COOLDOWN_MS } };
}

export function createCheerReceiver(
  store: Read | CheerStore,
  audienceKey: (login: CheerLogin, proof: string) => string | undefined,
  broadcast: (event: CheerEvent, onSent?: (at: Date) => void, onDiscard?: () => void) => void,
  monotonic = () => performance.now(),
) {
  // Compatibility for in-process feeds with only a snapshot reader.
  const accounts = new Map<string, { until: number; requests: Map<string, Receipt> }>();
  let sequence = 0;

  return async function cheer(login: CheerLogin, body: unknown, onDiscard?: () => void) {
    const input = parseCheer(body);
    if (!input) return { status: 400, body: { code: "INVALID_REQUEST" } };
    try {
      const { proof, raceId, racerId, phrase, requestId } = input;
      const kind = reactionKind(phrase);
      if (input.golden) {
        if (input.scope !== login.scope) return { status: 403, body: { code: "SESSION_CHANGED" } };
        if (input.expectedPrice !== GOLDEN_CHEER_PRICE) return { status: 409, body: { code: "PRICE_CHANGED" } };
        // Snapshot-only feeds have no transactional wallet.
        if (typeof store === "function") return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
      }
      const senderKey = audienceKey(login, proof);
      if (!senderKey && !input.golden) return { status: 403, body: { code: "INVALID_AUDIENCE" } };

      const decide = (state: CheerState, previous?: Receipt, until = 0): CheerDecision => {
        const elapsed = Math.floor(monotonic() - state.sampledAt);
        const time = (state.realTime ?? state.serverTime).getTime() + elapsed;
        const raceTime = state.serverTime.getTime() + elapsed * (state.clock?.rate ?? 1);
        if (!state.expiresAt || time >= state.expiresAt.getTime()) {
          return { status: 401, body: { code: "LOGIN_REQUIRED" } };
        }
        if (previous) return replayCheer(previous, input);
        if (!senderKey || audienceKey(login, proof) !== senderKey) {
          return { status: 403, body: { code: "INVALID_AUDIENCE" } };
        }
        const { raceStartsAt, raceEndsAt, endTick, eliminations, nickname } = state;
        if (state.raceId !== raceId || state.status !== "RACING" || !raceStartsAt || !raceEndsAt ||
            raceTime < raceStartsAt.getTime() || raceTime >= raceEndsAt.getTime()) {
          return { status: 409, body: { code: "CHEERING_CLOSED" } };
        }
        if (!endTick || !eliminations || !state.overtimePlaybackRate) throw new Error("경기 재생 정보가 없습니다.");
        const viewingMs = raceTime - raceStartsAt.getTime();
        const tick = simulationTickAtViewingTime(viewingMs / 1000, endTick, state.overtimePlaybackRate);
        if (!state.entered || eliminations.some(e => e.racerId === racerId && e.tick <= tick)) {
          return { status: 409, body: { code: "RACER_UNAVAILABLE" } };
        }
        if (!isPublicNickname(nickname)) return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
        if (until > raceTime) {
          return { status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: until - raceTime, retryAtMs: until } };
        }
        return {
          ...accepted(raceTime),
          fresh: {
            raceId, racerId, nickname, kind, viewingMs, acceptedAt: new Date(raceTime),
            golden: !!input.golden, phrase: input.golden ? input.phrase : null,
          },
        };
      };

      let result: CheerDecision;
      if (typeof store === "function") {
        const state = await store(login, racerId);
        const account = accounts.get(login.userId);
        result = decide(state, account?.requests.get(requestId), account?.until);
        if (result.fresh) {
          const requests = account?.requests ?? new Map<string, Receipt>();
          requests.set(requestId, result.fresh);
          accounts.set(login.userId, { requests, until: result.fresh.acceptedAt.getTime() + CHEER_COOLDOWN_MS });
        }
      } else {
        result = await store.transact(login, input, decide);
      }
      if (result.fresh && senderKey) {
        const { nickname, acceptedAt, appearance } = result.fresh;
        try {
          const base = { raceId, racerId, senderKey, nickname, sequence: ++sequence, serverTime: acceptedAt.toISOString() };
          if (input.golden) {
            // Match goldenCheerId synchronously to preserve commit notification order.
            const publicId = createHash("sha256").update(requestId).digest("hex");
            const record = typeof store !== "function" && store.recordBroadcast;
            const { userId } = login;
            broadcast({ ...base, phrase: input.phrase, golden: true, publicId,
              avatar: appearance?.avatar ?? "default", title: appearance?.title ?? null },
            record ? at => void confirmBroadcast(record, userId, requestId, at) : undefined, onDiscard);
          } else broadcast({ ...base, phrase });
        } catch {
          console.error("수락한 관중 반응을 방송하지 못했습니다.");
        }
      }
      return { status: result.status, body: result.body };
    } catch {
      return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
    }
  };
}
