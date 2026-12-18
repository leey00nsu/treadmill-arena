import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { syncGameTime, watchGameDeadline } from "@/shared/game-deadline";
import type { readWallet } from "@/entities/wallet/store";
import { mutate, request, RequestRejected, SessionChanged } from "../player-profile/account-request";
import { checkSession, sessionBlocked, watchSession } from "../sign-in/session-events";
import { pointsChanged, walletSession, watchPoints } from "./updates";
import type { HistoryPage } from "./history-pages";

type Wallet = Omit<Awaited<ReturnType<typeof readWallet>>, "lastDailyClaimAt"> & HistoryPage & {
  scope: string;
  expiresAt: string;
};

type State = {
  phase: "loading" | "guest" | "ready" | "claim" | "moving" | "refresh" | "error";
  wallet?: Wallet;
  notice?: string;
  moveError?: boolean;
};

type Action =
  | { kind: "read"; background?: boolean }
  | { kind: "claim" | "refresh"; wallet: Wallet }
  | { kind: "moving"; wallet: Wallet; cursors: string[] };

export function useWallet() {
  const client = useQueryClient();
  const [state, setState] = useState<State>({ phase: "loading" });
  const pending = useRef<{ controller: AbortController; kind: Action["kind"]; refresh: boolean } | null>(null);
  const last = useRef<Wallet | undefined>(undefined);

  // A tab refresh must wait for the POST. Aborting fetch cannot roll back a server credit.
  const claimInFlight = useRef(false);
  const reread = useRef(false);
  const receipt = useRef<Wallet | undefined>(undefined);

  const run = useCallback(async function run(action: Action): Promise<void> {
    const active = pending.current;
    if (active && !active.controller.signal.aborted) {
      if (action.kind !== "read" && active.kind !== "read") return;
      if (action.kind === "read" && action.background && active.kind === "moving") {
        active.refresh = true;
        return;
      }
    }
    if (claimInFlight.current) {
      reread.current = true;
      setState({ phase: "loading" });
      return;
    }
    pending.current?.controller.abort();
    claimInFlight.current = action.kind === "claim";
    const attempt = { controller: new AbortController(), kind: action.kind, refresh: false };
    const { signal } = attempt.controller;
    pending.current = attempt;
    const previous = action.kind === "read" ? last.current : action.wallet;
    let cursors = action.kind === "moving" ? action.cursors : previous?.cursors ?? [];
    const commit = (next: State) => {
      if (signal.aborted || reread.current) return;
      if (next.phase === "ready" || next.phase === "guest") {
        receipt.current = undefined;
        last.current = next.wallet;
        walletSession(next.wallet?.scope);
      }
      if (next.phase === "error") receipt.current = next.wallet;
      setState(next);
    };
    if (action.kind === "read") {
      receipt.current = undefined;
      if (!action.background) setState(current => current.phase === "guest" ? current : { phase: "loading" });
    } else {
      commit({ phase: action.kind, wallet: previous });
    }

    let confirmed = action.kind === "refresh" ? action.wallet : undefined;
    let notice: string | undefined;
    let scope = previous?.scope;
    try {
      let data: Omit<Wallet, "cursors">;
      try {
        if (action.kind === "claim") {
          const result = await mutate<Pick<Wallet, "points" | "date" | "claimedToday" | "expiresAt" | "scope">>(
            client, "/api/wallet/daily", signal, action.wallet.scope, { date: action.wallet.date },
          );
          if (signal.aborted || reread.current) return;
          if (!result.claimedToday) throw new Error();
          // The receipt is final even if the subsequent history read fails.
          cursors = [];
          confirmed = { ...action.wallet, ...result, cursors, entries: [], nextCursor: null };
          last.current = confirmed;
          commit({ phase: "refresh", wallet: confirmed });
        }
        data = await request(client, "/api/wallet", signal, scope, {
          cursor: cursors.at(-1), verify: confirmed ? "daily" : undefined,
        });
      } catch (error) {
        if (signal.aborted || reread.current) return;
        const expired = error instanceof RequestRejected && error.message === "DATE_EXPIRED";
        if (!expired && !(error instanceof SessionChanged)) throw error;
        if (error instanceof SessionChanged && error.guest) return commit({ phase: "guest" });
        confirmed = undefined;
        receipt.current = undefined;
        scope = undefined;
        last.current = undefined;
        if (!expired) walletSession();
        cursors = [];
        notice = expired
          ? "한국 날짜가 바뀌었습니다. 새 날짜를 확인하고 다시 눌러 주세요."
          : "로그인 계정이 바뀌어 지갑을 새로 불러왔습니다.";
        commit({ phase: "loading" });
        data = await request(client, "/api/wallet", signal);
      }
      commit({ phase: "ready", wallet: { ...data, cursors }, notice });
    } catch (error) {
      if (error instanceof SessionChanged) return commit({ phase: "guest" });
      if (action.kind === "moving" && scope) {
        return commit({ phase: "ready", wallet: previous, moveError: true });
      }
      commit({ phase: "error", wallet: confirmed, notice: confirmed
        ? "수령은 완료했지만 내역을 불러오지 못했습니다."
        : action.kind === "claim" ? "수령 결과를 확인할 수 없습니다. 지갑을 다시 조회해 주세요."
          : "지갑을 불러오지 못했습니다." });
    } finally {
      if (action.kind === "claim") pointsChanged("claim");
      if (pending.current === attempt) {
        pending.current = null;
        claimInFlight.current = false;
        const refresh = reread.current;
        reread.current = false;
        if ((refresh || attempt.refresh) && !signal.aborted && !sessionBlocked()) {
          void run({ kind: "read", background: !refresh });
        }
      }
    }
  }, [client]);

  useEffect(() => {
    function hide() {
      receipt.current = undefined;
      if (claimInFlight.current) reread.current = true;
      else pending.current?.controller.abort();
      setState({ phase: "loading" });
    }
    function refresh() {
      if (sessionBlocked()) hide();
      else void run({ kind: "read" });
    }
    const stopWatching = watchSession({ refresh, hide });
    window.addEventListener("online", refresh);
    const stop = watchPoints("bet", () => {
      // 같은 세션의 포인트 갱신이 출석 영수증을 지우지 않도록 범위를 유지한다.
      const wallet = receipt.current;
      if (wallet && !sessionBlocked()) void run({ kind: "refresh", wallet });
      else if (!sessionBlocked()) void run({ kind: "read", background: true });
    });
    refresh();
    return () => {
      stop();
      stopWatching();
      window.removeEventListener("online", refresh);
      pending.current?.controller.abort();
    };
  }, [run]);

  const wallet = state.wallet;
  useEffect(() => {
    if (!wallet) return;
    const refresh = () => void run({ kind: "read" });
    const gameMs = Date.parse(wallet.serverNow);
    if (wallet.clock) syncGameTime(gameMs, wallet.clock);
    const stop = watchGameDeadline(Date.parse(wallet.nextMidnight), refresh, gameMs);
    const realMs = wallet.clock?.sampleMs ?? gameMs;
    const timer = window.setTimeout(checkSession, Math.min(2_147_483_647, Date.parse(wallet.expiresAt) - realMs));
    return () => {
      stop();
      window.clearTimeout(timer);
    };
  }, [run, wallet]);

  return {
    ...state,
    retry: () => run(wallet ? { kind: "refresh", wallet } : { kind: "read" }),
    claim: () => wallet && run({ kind: "claim", wallet }),
    move: (cursors: string[]) => wallet && run({ kind: "moving", wallet, cursors }),
  };
}
