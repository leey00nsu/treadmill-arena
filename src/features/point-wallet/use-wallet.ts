import { useCallback, useEffect, useRef, useState } from "react";
import { syncGameTime, watchGameDeadline } from "@/shared/game-deadline";
import { watchSession } from "../sign-in/session-events";
import { pointsChanged, walletSession, watchPoints } from "./updates";
import type { HistoryPage } from "./history-pages";
import type { readWallet } from "@/entities/wallet/store";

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

async function request(signal: AbortSignal, scope?: string, cursor?: string | null, date?: string) {
  const path = date ? "/daily" : cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
  const headers = new Headers();
  if (scope) headers.set("X-Wallet-Scope", scope);
  if (date) headers.set("Content-Type", "application/json");
  return fetch("/api/wallet" + path, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    cache: "no-store", redirect: "error", credentials: "same-origin", headers,
    method: date ? "POST" : "GET", body: date ? JSON.stringify({ date }) : undefined,
  });
}

export function useWallet() {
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
      let response = await request(signal, scope, cursors.at(-1),
        action.kind === "claim" ? previous?.date : undefined);
      if (signal.aborted || reread.current) return;
      if (action.kind === "claim" && response.ok) {
        const result = await response.json();
        if (result.scope !== action.wallet.scope || !result.claimedToday) throw new Error();
        // The receipt is final even if the subsequent history read fails.
        cursors = [];
        confirmed = { ...action.wallet, ...result, cursors, entries: [], nextCursor: null };
        last.current = confirmed;
        commit({ phase: "refresh", wallet: confirmed });
        response = await request(signal, result.scope);
      }
      if (response.status === 409) {
        const { code } = await response.json();
        if (signal.aborted || reread.current) return;
        confirmed = undefined;
        receipt.current = undefined;
        scope = undefined;
        last.current = undefined;
        if (code === "SESSION_CHANGED") walletSession();
        cursors = [];
        notice = code === "DATE_EXPIRED"
          ? "한국 날짜가 바뀌었습니다. 새 날짜를 확인하고 다시 눌러 주세요."
          : "로그인 계정이 바뀌어 지갑을 새로 불러왔습니다.";
        commit({ phase: "loading" });
        response = await request(signal);
      }
      if (response.status === 401) return commit({ phase: "guest" });
      if (!response.ok) throw new Error();
      const wallet: Wallet = { ...await response.json(), cursors };
      if (signal.aborted || reread.current) return;
      if (scope && wallet.scope !== scope) {
        last.current = undefined;
        walletSession();
        return run({ kind: "read" });
      }
      commit({ phase: "ready", wallet, notice });
    } catch {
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
        if ((refresh || attempt.refresh) && !signal.aborted && !document.hidden) {
          void run({ kind: "read", background: !refresh });
        }
      }
    }
  }, []);

  useEffect(() => {
    function hide() {
      receipt.current = undefined;
      if (claimInFlight.current) reread.current = true;
      else pending.current?.controller.abort();
      setState({ phase: "loading" });
    }
    function refresh() {
      if (document.hidden) hide();
      else void run({ kind: "read" });
    }
    const stopWatching = watchSession({ refresh, hide });
    window.addEventListener("online", refresh);
    const stop = watchPoints("bet", () => {
      // 같은 세션의 포인트 갱신이 출석 영수증을 지우지 않도록 범위를 유지한다.
      const wallet = receipt.current;
      if (wallet && !document.hidden) void run({ kind: "refresh", wallet });
      else if (!document.hidden) void run({ kind: "read", background: true });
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
    const timer = window.setTimeout(refresh, Math.min(2_147_483_647, Date.parse(wallet.expiresAt) - realMs));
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
