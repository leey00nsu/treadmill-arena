import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { readCheerStatus, submitCheer } from "./cheer-requests";
import { pointsChanged } from "../point-wallet/updates";
import type { GoldenBoard } from "./golden-board";
import type { GoldenAttempt, GoldenSender } from "./golden-send";
import type { ArenaSync } from "./sync";

export function useGolden(sender: GoldenSender, board: GoldenBoard, sync: ArenaSync | null,
  scope: string | null | undefined, points: number | undefined, read: () => Promise<void>) {
  const client = useQueryClient();
  const state = useSyncExternalStore(sender.subscribe, sender.getSnapshot, sender.getSnapshot);
  const raceId = sync?.snapshot.raceId;
  const stage = sync?.snapshot.status;
  const checks = useRef<AbortController | null>(null);
  const stopChecks = useCallback(() => {
    checks.current?.abort();
    checks.current = null;
  }, []);
  useLayoutEffect(() => stopChecks, [scope, raceId, stopChecks]);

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
    const controller = checks.current ??= new AbortController();
    const result = await readCheerStatus(client, controller.signal, current.body).catch(() => undefined);
    if (!result) return;
    const { status, data } = result;
    if (status === 200) finish(sender.checked(current, data));
    else if ((status === 401 || status === 403) && previous === sender.getSnapshot()) void read();
  }, [client, sender, finish, read]);

  const send = useCallback(async (attempt: GoldenAttempt) => {
    // A retry must never join a "missing" check started before this send.
    stopChecks();
    // A session recheck can interrupt a committed payment. Keep its original
    // attempt pending until the same account can resolve it by receipt.
    const { status, data } = await submitCheer(client, new AbortController().signal, attempt.request.scope, attempt.request)
      .catch(() => ({ status: 0, data: undefined }));
    finish(sender.response(attempt, status, data));
  }, [client, sender, finish, stopChecks]);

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
