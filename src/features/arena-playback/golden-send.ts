import {
  GOLDEN_CHEER_PRICE, type CheerStatus, type CheerStatusRequest, type GoldenCheerRequest,
} from "../../shared/cheers";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";

export type GoldenAttempt = {
  readonly request: Readonly<GoldenCheerRequest>;
  readonly senderKey: string;
  readonly publicId: string;
};

type Check = { body: CheerStatusRequest };
type State = {
  scope: string | null;
  raceId: string | null;
  goldenUsed: boolean;
  retryAtMs: number;
  // A fixed value, never a delta against a potentially already refreshed wallet.
  pointsOverride?: number;
  phase: "idle" | "sending" | "unknown" | "accepted" | "rejected";
  code?: string;
  pending?: GoldenAttempt;
};

const refusals = new Set([
  "INVALID_ORIGIN", "INVALID_REQUEST", "INVALID_AUDIENCE", "CHEERING_CLOSED", "RACER_UNAVAILABLE", "CHEER_COOLDOWN",
  "SESSION_CHANGED", "LOGIN_REQUIRED", "SCOPE_REQUIRED", "GOLDEN_ALREADY_USED", "INSUFFICIENT_POINTS",
  "PRICE_CHANGED", "KEY_CONFLICT",
]);

// Keep above the keyed stage. Pass the exact object captured when starting
// each asynchronous operation, including after A -> B -> A account changes.
export class GoldenSender {
  private state: State = { scope: null, raceId: null, phase: "idle", goldenUsed: false, retryAtMs: 0 };
  private check?: Check;
  private wallet?: { scope: string };
  private listeners = new Set<() => void>();

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(next: State) {
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  // Keep the same race through RESULT. A transient loading state is not a logout.
  sync(scope: string | null, raceId: string | null) {
    const previous = this.state;
    if (scope === previous.scope && raceId === previous.raceId) return;
    this.check = this.wallet = undefined;
    this.publish({ scope, raceId, phase: "idle", goldenUsed: false,
      retryAtMs: scope === previous.scope ? previous.retryAtMs : 0 });
    return previous.pending;
  }

  // Prepare publicId with goldenCheerId before enabling the phrase buttons.
  // The caller verifies the live target and calls board.optimistic before POST.
  begin(input: GoldenAttempt, points: number, race: RaceSnapshot, serverNow: number) {
    const { request } = input;
    const s = this.state;
    if (race.status !== "RACING" || race.raceId !== request.raceId ||
        !(serverNow >= Date.parse(race.raceStartsAt) && serverNow < Date.parse(race.raceEndsAt)) ||
        !s.scope || s.scope !== request.scope || s.raceId !== request.raceId ||
        s.pending || s.goldenUsed || serverNow < s.retryAtMs ||
        request.expectedPrice !== GOLDEN_CHEER_PRICE || points < GOLDEN_CHEER_PRICE) return;
    const pending = { ...input, request: { ...request } };
    this.check = this.wallet = undefined;
    this.publish({ ...s, pending, phase: "sending", code: undefined, pointsOverride: points - GOLDEN_CHEER_PRICE });
    return pending;
  }

  retry(attempt: GoldenAttempt) {
    if (this.state.pending !== attempt || this.state.phase !== "unknown") return;
    // Keep the original proof and seat paired, even if the stream reconnected.
    const pending = { ...attempt };
    this.check = undefined;
    this.publish({ ...this.state, phase: "sending", pending });
    return pending;
  }

  private settle(attempt: GoldenAttempt, retryAtMs: number, code?: string, used = false) {
    this.check = this.wallet = undefined;
    const s = this.state;
    this.publish({
      ...s, pending: undefined, code, phase: code ? "rejected" : "accepted",
      retryAtMs: Math.max(s.retryAtMs, retryAtMs),
      goldenUsed: s.goldenUsed || used || !code || code === "GOLDEN_ALREADY_USED",
      pointsOverride: code ? undefined : s.pointsOverride,
    });
    // Only this transition asks the caller to refresh wallet/history and status.
    return { refresh: true, cancel: code ? attempt : undefined } as const;
  }

  // Pass status 0 for timeout, abort or transport loss. Missing or malformed
  // replies cannot prove that the transaction rolled back.
  response(attempt: GoldenAttempt, status: number, body?: unknown) {
    if (this.state.pending !== attempt) return;
    const result = body as { accepted?: boolean; code?: string; retryAtMs?: number } | undefined;
    const until = result?.retryAtMs;
    if (status === 200 && result?.accepted === true && typeof until === "number" && Number.isFinite(until)) {
      return this.settle(attempt, until);
    }
    if (status >= 400 && status < 500 && result?.code && refusals.has(result.code)) {
      return this.settle(attempt, until && Number.isFinite(until) ? until : 0, result.code);
    }
    this.publish({ ...this.state, phase: "unknown" });
  }

  startCheck() {
    const { scope, raceId, pending } = this.state;
    if (!scope || !raceId) return;
    const body: CheerStatusRequest = pending ? {
      raceId, scope, requestId: pending.request.requestId, racerId: pending.request.racerId, phrase: pending.request.phrase,
    } : { raceId, scope };
    this.check = { body };
    return this.check;
  }

  checked(check: Check, status: CheerStatus) {
    if (this.check !== check) return;
    this.check = undefined;
    const s = this.state;
    if (typeof status?.goldenUsed !== "boolean" || !Number.isFinite(status.retryAtMs)) return;
    const goldenUsed = s.goldenUsed || status.goldenUsed;
    const retryAtMs = Math.max(s.retryAtMs, status.retryAtMs);
    if (s.pending && status.requestStatus === "accepted") return this.settle(s.pending, retryAtMs);
    if (s.pending && status.requestStatus === "conflict") {
      return this.settle(s.pending, retryAtMs, "KEY_CONFLICT", goldenUsed);
    }
    // "missing" can race an in-flight commit. Keep the pending request.
    this.publish({ ...s, goldenUsed, retryAtMs, code: goldenUsed ? undefined : s.code });
  }

  startWalletRead() {
    if (!this.state.scope) return;
    this.wallet = { scope: this.state.scope };
    return this.wallet;
  }

  walletRead(read: { scope: string }, scope: string) {
    if (this.wallet !== read || scope !== read.scope) return false;
    this.wallet = undefined;
    if (!this.state.pending && this.state.pointsOverride !== undefined) {
      this.publish({ ...this.state, pointsOverride: undefined });
    }
    return true;
  }
}
