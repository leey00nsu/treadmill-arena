import { isPublicNickname } from "../../entities/player-profile/policy";
import {
  CHEER_COOLDOWN_MS, isPhrase, type CheerEvent, type CheerRequest,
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

function parseCheer(body: unknown): CheerRequest | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 4) return;
  const { raceId, racerId, phrase, proof } = body as Record<string, unknown>;
  if (typeof proof !== "string" || !proof || proof.length > 128 ||
      typeof raceId !== "string" || !uuid.test(raceId) || typeof racerId !== "string" ||
      Buffer.byteLength(racerId) > MAX_ID_BYTES || !isPhrase(phrase)) return;
  try {
    checkRacerIds([racerId]);
  } catch {
    return;
  }
  return { raceId: raceId.toLowerCase(), racerId, phrase, proof };
}

// 만료 순으로 유지한다.
function prune(map: Map<string, { until: number }>, now: number) {
  for (const [key, value] of map) {
    if (value.until > now) break;
    map.delete(key);
  }
}

export function createCheerReceiver(
  read: (login: CheerLogin, racerId: string) => Promise<CheerState>,
  audienceKey: (login: CheerLogin, proof: string) => string | undefined,
  broadcast: (event: CheerEvent) => void,
  monotonic = () => performance.now(),
) {
  const accounts = new Map<string, { until: number }>();
  let sequence = 0;

  return async function cheer(login: CheerLogin, body: unknown) {
    const input = parseCheer(body);
    if (!input) return { status: 400, body: { code: "INVALID_REQUEST" } };
    try {
      const { proof, raceId, racerId, phrase } = input;
      const senderKey = audienceKey(login, proof);
      if (!senderKey) return { status: 403, body: { code: "INVALID_AUDIENCE" } };
      const state = await read(login, racerId);
      // 이 지점부터 마지막 판정, 계정 예약과 전송까지 한 실행 흐름에서 처리한다.
      const now = monotonic();
      const time = state.serverTime.getTime() + Math.floor(now - state.sampledAt);
      if (!state.expiresAt || time >= state.expiresAt.getTime()) {
        return { status: 401, body: { code: "LOGIN_REQUIRED" } };
      }
      if (audienceKey(login, proof) !== senderKey) {
        return { status: 403, body: { code: "INVALID_AUDIENCE" } };
      }
      const { raceStartsAt, raceEndsAt, endTick, eliminations } = state;
      if (state.raceId !== raceId || state.status !== "RACING" || !raceStartsAt || !raceEndsAt ||
          time < raceStartsAt.getTime() || time >= raceEndsAt.getTime()) {
        return { status: 409, body: { code: "CHEERING_CLOSED" } };
      }
      if (!endTick || !eliminations) throw new Error("경기 재생 정보가 없습니다.");
      const tick = simulationTickAtViewingTime((time - raceStartsAt.getTime()) / 1000, endTick);
      if (!state.entered || eliminations.some(e => e.racerId === racerId && e.tick <= tick)) {
        return { status: 409, body: { code: "RACER_UNAVAILABLE" } };
      }

      const { nickname } = state;
      if (!isPublicNickname(nickname)) return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
      prune(accounts, now);
      const active = accounts.get(login.userId);
      if (active) {
        return { status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: Math.ceil(active.until - now), retryAtMs: time + Math.ceil(active.until - now) } };
      }
      const serverTime = new Date(time).toISOString();
      accounts.set(login.userId, { until: now + CHEER_COOLDOWN_MS });
      broadcast({ raceId, racerId, phrase, senderKey, nickname, sequence: ++sequence, serverTime });
      return { status: 200, body: { accepted: true, retryAtMs: time + CHEER_COOLDOWN_MS } };
    } catch {
      return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
    }
  };
}
