import { randomUUID } from "node:crypto";
import { isPublicNickname } from "../../entities/player-profile/policy";
import {
  CHEER_COOLDOWN_MS, isPhrase, reactionKind, type CheerEvent, type CheerRequest, type ReactionKind,
} from "../../shared/cheers";
import { checkRacerIds, MAX_ID_BYTES } from "../../shared/replay/format";
import { simulationTickAtViewingTime } from "../../shared/replay/timing";
import type { CurrentRace } from "./snapshot";

export type CheerLogin = { userId: string; token: string };
export type CheerState = Pick<CurrentRace, "raceStartsAt" | "raceEndsAt" | "endTick" | "eliminations"> & {
  raceId: string | null;
  status: CurrentRace["status"] | null;
  entered: boolean;
  nickname: string | null;
  expiresAt: Date | null;
  serverTime: Date;
  sampledAt: number;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Input = Required<CheerRequest>;

function parseCheer(body: unknown): Input | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const { raceId, racerId, phrase, proof, requestId } = body as Record<string, unknown>;
  if (Object.keys(body).length !== (requestId === undefined ? 4 : 5) ||
      (requestId !== undefined && (typeof requestId !== "string" || !uuid.test(requestId))) ||
      typeof proof !== "string" || !proof || proof.length > 128 ||
      typeof raceId !== "string" || !uuid.test(raceId) || typeof racerId !== "string" ||
      Buffer.byteLength(racerId) > MAX_ID_BYTES || !isPhrase(phrase)) return;
  try {
    checkRacerIds([racerId]);
  } catch {
    return;
  }
  return { raceId: raceId.toLowerCase(), racerId, phrase, proof, requestId: requestId?.toLowerCase() ?? randomUUID() };
}

type Receipt = { raceId: string; racerId: string; kind: ReactionKind; acceptedAt: Date };
type Decision = {
  status: number;
  body: { code: string; retryAtMs?: number; retryAfterMs?: number } | { accepted: true; retryAtMs: number };
  fresh?: Receipt & { viewingMs: number; nickname: string };
};
type Read = (login: CheerLogin, racerId: string) => Promise<CheerState>;
export type CheerStore = {
  transact: (login: CheerLogin, input: Input,
    decide: (state: CheerState, previous?: Receipt, until?: number) => Decision) => Promise<Decision>;
};

function accepted(time: number): Decision {
  return { status: 200, body: { accepted: true, retryAtMs: time + CHEER_COOLDOWN_MS } };
}

export function createCheerReceiver(
  store: Read | CheerStore,
  audienceKey: (login: CheerLogin, proof: string) => string | undefined,
  broadcast: (event: CheerEvent) => void,
  monotonic = () => performance.now(),
) {
  // Compatibility for in-process feeds with only a snapshot reader.
  const accounts = new Map<string, { until: number; requests: Map<string, Receipt> }>();
  let sequence = 0;

  return async function cheer(login: CheerLogin, body: unknown) {
    const input = parseCheer(body);
    if (!input) return { status: 400, body: { code: "INVALID_REQUEST" } };
    try {
      const { proof, raceId, racerId, phrase, requestId } = input;
      const kind = reactionKind(phrase);
      const senderKey = audienceKey(login, proof);
      if (!senderKey) return { status: 403, body: { code: "INVALID_AUDIENCE" } };

      function decide(state: CheerState, previous?: Receipt, until = 0): Decision {
        const time = state.serverTime.getTime() + Math.floor(monotonic() - state.sampledAt);
        if (!state.expiresAt || time >= state.expiresAt.getTime()) {
          return { status: 401, body: { code: "LOGIN_REQUIRED" } };
        }
        if (audienceKey(login, proof) !== senderKey) {
          return { status: 403, body: { code: "INVALID_AUDIENCE" } };
        }
        if (previous) {
          if (previous.raceId !== raceId || previous.racerId !== racerId || previous.kind !== kind) {
            return { status: 409, body: { code: "KEY_CONFLICT" } };
          }
          return accepted(previous.acceptedAt.getTime());
        }
        const { raceStartsAt, raceEndsAt, endTick, eliminations, nickname } = state;
        if (state.raceId !== raceId || state.status !== "RACING" || !raceStartsAt || !raceEndsAt ||
            time < raceStartsAt.getTime() || time >= raceEndsAt.getTime()) {
          return { status: 409, body: { code: "CHEERING_CLOSED" } };
        }
        if (!endTick || !eliminations) throw new Error("경기 재생 정보가 없습니다.");
        const viewingMs = time - raceStartsAt.getTime();
        const tick = simulationTickAtViewingTime(viewingMs / 1000, endTick);
        if (!state.entered || eliminations.some(e => e.racerId === racerId && e.tick <= tick)) {
          return { status: 409, body: { code: "RACER_UNAVAILABLE" } };
        }
        if (!isPublicNickname(nickname)) return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
        if (until > time) {
          return { status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: until - time, retryAtMs: until } };
        }
        return { ...accepted(time), fresh: { raceId, racerId, nickname, kind, viewingMs, acceptedAt: new Date(time) } };
      }

      let result: Decision;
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
      if (result.fresh) {
        const { nickname, acceptedAt } = result.fresh;
        try {
          broadcast({ raceId, racerId, phrase, senderKey, nickname, sequence: ++sequence, serverTime: acceptedAt.toISOString() });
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
