import { useCallback, useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import type { CheerStatusRequest, GoldenCheerRequest } from "@/shared/cheers";
import { pointsChanged } from "../point-wallet/updates";
import type { GoldenBoard } from "./golden-board";
import type { GoldenAttempt, GoldenSender } from "./golden-send";
import type { ArenaSync } from "./sync";

async function post(body: CheerStatusRequest | GoldenCheerRequest) {
  try {
    const response = await fetch("/api/races/cheers" + ("golden" in body ? "" : "/status"), {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { "Content-Type": "application/json", "X-Wallet-Scope": body.scope },
      body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json() };
  } catch {
    return { status: 0, data: undefined };
  }
}

export function useGolden(sender: GoldenSender, board: GoldenBoard, sync: ArenaSync | null,
  scope: string | null | undefined, points: number | undefined, read: () => Promise<void>) {
  const state = useSyncExternalStore(sender.subscribe, sender.getSnapshot, sender.getSnapshot);
  const raceId = sync?.snapshot.raceId;
  const stage = sync?.snapshot.status;
  useLayoutEffect(() => {
    const previous = sender.getSnapshot();
    const stale = sender.sync(scope === undefined ? previous.scope : scope,
      raceId === undefined ? previous.raceId : raceId);
    if (stale) board.cancel(stale);
  }, [board, sender, scope, raceId]);

  useLayoutEffect(() => {
    function reset() {
      const stale = sender.sync(null, null);
      if (stale) board.cancel(stale);
    }
    window.addEventListener("arena-session-changed", reset);
    return () => {
      window.removeEventListener("arena-session-changed", reset);
      reset();
    };
  }, [sender, board]);

  const finish = useCallback((result: ReturnType<GoldenSender["response"]>) => {
    if (!result) return;
    if (result.cancel) board.cancel(result.cancel);
    // All wallet readers fetch their own server snapshot. Reward notifications
    // continue through the standard achievement claim/ack poll.
    void read();
    pointsChanged("bet", !result.cancel);
  }, [board, read]);

  const check = useCallback(async () => {
    const previous = sender.getSnapshot();
    const current = sender.startCheck();
    if (!current) return;
    const { status, data } = await post(current.body);
    if (status === 200) finish(sender.checked(current, data));
    else if ((status === 401 || status === 403) && previous === sender.getSnapshot()) void read();
  }, [sender, finish, read]);

  const send = useCallback(async (attempt: GoldenAttempt) => {
    const { status, data } = await post(attempt.request);
    finish(sender.response(attempt, status, data));
  }, [sender, finish]);

  const retry = useCallback((attempt: GoldenAttempt) => {
    const next = sender.retry(attempt);
    if (next) void send(next);
  }, [send, sender]);

  useEffect(() => {
    if (!scope || !raceId || (stage !== "RACING" && stage !== "RESULT")) return;
    if (state.phase === "sending") return;
    void check();
    if (state.phase !== "unknown") return;
    // A missing receipt may precede commit. Keep checking while unresolved,
    // including on RESULT. Explicit retries always reuse the original request.
    const timer = window.setInterval(() => void check(), 6000);
    return () => window.clearInterval(timer);
  }, [check, raceId, scope, stage, state.phase, points]);

  return { state, sender, board, send, check, retry };
}
