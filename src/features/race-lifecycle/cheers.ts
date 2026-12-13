import {
  CHEER_COMBO_MS, CHEER_COOLDOWN_MS, CHEER_PHRASES, type CheerEvent, type CheerRequest,
} from "../../shared/cheers";
import { checkRacerIds, MAX_ID_BYTES } from "../../shared/replay/format";
import { simulationTickAtViewingTime } from "../../shared/replay/timing";
import type { CurrentRace } from "./snapshot";

export type CheerLogin = { userId: string; token: string };
export type CheerState = Pick<CurrentRace, "raceStartsAt" | "raceEndsAt" | "endTick" | "eliminations"> & {
  raceId: string | null;
  status: CurrentRace["status"] | null;
  entered: boolean;
  expiresAt: Date | null;
  serverTime: Date;
  sampledAt: number;
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPhrase(value: unknown): value is CheerRequest["phrase"] {
  return typeof value === "string" && Object.hasOwn(CHEER_PHRASES, value);
}

function parseCheer(body: unknown): CheerRequest | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 3) return;
  const { raceId, racerId, phrase } = body as Record<string, unknown>;
  if (typeof raceId !== "string" || !uuid.test(raceId) || typeof racerId !== "string" ||
      Buffer.byteLength(racerId) > MAX_ID_BYTES || !isPhrase(phrase)) return;
  try {
    checkRacerIds([racerId]);
  } catch {
    return;
  }
  return { raceId: raceId.toLowerCase(), racerId, phrase };
}

// 만료 순으로 유지한다. 갱신하는 조합도 삭제 후 맨 뒤에 삽입한다.
function prune(map: Map<string, { until: number }>, now: number) {
  for (const [key, value] of map) {
    if (value.until > now) break;
    map.delete(key);
  }
}

export function createCheerReceiver(
  read: (login: CheerLogin, racerId: string) => Promise<CheerState>,
  broadcast: (event: CheerEvent) => void,
  monotonic = () => performance.now(),
) {
  const accounts = new Map<string, { until: number }>();
  const combos = new Map<string, { until: number; count: number }>();
  let sequence = 0;

  return async function cheer(login: CheerLogin, body: unknown) {
    const input = parseCheer(body);
    if (!input) return { status: 400, body: { code: "INVALID_REQUEST" } };
    try {
      const state = await read(login, input.racerId);
      // 이 지점부터 마지막 판정, 계정 예약, 콤보와 전송까지 한 실행 흐름에서 처리한다.
      const now = monotonic();
      const time = state.serverTime.getTime() + Math.floor(now - state.sampledAt);
      if (!state.expiresAt || time >= state.expiresAt.getTime()) {
        return { status: 401, body: { code: "LOGIN_REQUIRED" } };
      }
      const { raceStartsAt, raceEndsAt, endTick, eliminations } = state;
      if (state.raceId !== input.raceId || state.status !== "RACING" || !raceStartsAt || !raceEndsAt ||
          time < raceStartsAt.getTime() || time >= raceEndsAt.getTime()) {
        return { status: 409, body: { code: "CHEERING_CLOSED" } };
      }
      if (!endTick || !eliminations) throw new Error("경기 재생 정보가 없습니다.");
      const tick = simulationTickAtViewingTime((time - raceStartsAt.getTime()) / 1000, endTick);
      if (!state.entered || eliminations.some(e => e.racerId === input.racerId && e.tick <= tick)) {
        return { status: 409, body: { code: "RACER_UNAVAILABLE" } };
      }

      prune(accounts, now);
      prune(combos, now);
      const active = accounts.get(login.userId);
      if (active) {
        return { status: 429, body: { code: "CHEER_COOLDOWN", retryAfterMs: Math.ceil(active.until - now), retryAtMs: time + Math.ceil(active.until - now) } };
      }
      const key = JSON.stringify([input.raceId, input.racerId, input.phrase]);
      const combo = (combos.get(key)?.count ?? 0) + 1;
      const serverTime = new Date(time).toISOString();
      accounts.set(login.userId, { until: now + CHEER_COOLDOWN_MS });
      combos.delete(key);
      combos.set(key, { until: now + CHEER_COMBO_MS, count: combo });
      broadcast({ ...input, combo, sequence: ++sequence, serverTime });
      return { status: 200, body: { accepted: true, retryAtMs: time + CHEER_COOLDOWN_MS } };
    } catch {
      return { status: 503, body: { code: "CHEER_UNAVAILABLE" } };
    }
  };
}
