import { useCallback, useEffect, useRef, useState } from "react";
import type { readWallet } from "@/entities/wallet/store";

type Wallet = Omit<Awaited<ReturnType<typeof readWallet>>, "lastDailyClaimAt"> & {
  scope: string;
  expiresAt: string;
};

type State = {
  phase: "loading" | "guest" | "ready" | "claim" | "more" | "refresh" | "error";
  wallet?: Wallet;
  notice?: string;
};

type Action = { kind: "read" } | { kind: "claim" | "more" | "refresh"; wallet: Wallet };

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
  const pending = useRef<AbortController | null>(null);

  // A tab refresh must wait for the POST. Aborting fetch cannot roll back a server credit.
  const claimInFlight = useRef(false);
  const reread = useRef(false);

  const run = useCallback(async function run(action: Action): Promise<void> {
    if (action.kind !== "read" && pending.current) return;
    if (claimInFlight.current) {
      reread.current = true;
      setState({ phase: "loading" });
      return;
    }
    pending.current?.abort();
    claimInFlight.current = action.kind === "claim";
    const attempt = new AbortController();
    const { signal } = attempt;
    pending.current = attempt;
    const previous = action.kind === "read" ? undefined : action.wallet;
    const commit = (next: State) => {
      if (!signal.aborted && !reread.current) setState(next);
    };
    if (action.kind === "read") {
      setState(current => current.phase === "guest" ? current : { phase: "loading" });
    } else {
      commit({ phase: action.kind, wallet: previous });
    }

    let confirmed = action.kind === "refresh" ? action.wallet : undefined;
    let notice: string | undefined;
    let append = action.kind === "more";
    try {
      let response = await request(signal, previous?.scope,
        action.kind === "more" ? previous?.nextCursor : null,
        action.kind === "claim" ? previous?.date : undefined);
      if (signal.aborted || reread.current) return;
      if (action.kind === "claim" && response.ok) {
        const result = await response.json();
        if (result.scope !== action.wallet.scope || !result.claimedToday) throw new Error();
        // The receipt is final even if the subsequent history read fails.
        confirmed = { ...action.wallet, ...result, entries: [], nextCursor: null };
        commit({ phase: "refresh", wallet: confirmed });
        response = await request(signal, result.scope);
      }
      if (response.status === 409) {
        const { code } = await response.json();
        confirmed = undefined;
        append = false;
        notice = code === "DATE_EXPIRED"
          ? "한국 날짜가 바뀌었습니다. 새 날짜를 확인하고 다시 눌러 주세요."
          : "로그인 계정이 바뀌어 지갑을 새로 불러왔습니다.";
        commit({ phase: "loading" });
        response = await request(signal);
      }
      if (response.status === 401) return commit({ phase: "guest" });
      if (!response.ok) throw new Error();
      const wallet: Wallet = await response.json();
      if (append && previous) {
        // A concurrent credit can change the first page while this page is loading.
        if (previous.scope !== wallet.scope || previous.points !== wallet.points ||
            previous.claimedToday !== wallet.claimedToday || previous.date !== wallet.date) {
          return run({ kind: "read" });
        }
        wallet.entries = [...previous.entries, ...wallet.entries];
      }
      commit({ phase: "ready", wallet, notice });
    } catch {
      if (append && previous) {
        return commit({ phase: "ready", wallet: previous,
          notice: "추가 내역을 불러오지 못했습니다. 내역 더 보기를 다시 눌러 주세요." });
      }
      commit({ phase: "error", wallet: confirmed, notice: confirmed
        ? "수령은 완료했지만 내역을 불러오지 못했습니다."
        : action.kind === "claim" ? "수령 결과를 확인할 수 없습니다. 지갑을 다시 조회해 주세요."
          : "지갑을 불러오지 못했습니다." });
    } finally {
      if (pending.current === attempt) {
        pending.current = null;
        claimInFlight.current = false;
        const refresh = reread.current;
        reread.current = false;
        if (refresh && !signal.aborted && !document.hidden) void run({ kind: "read" });
      }
    }
  }, []);

  useEffect(() => {
    function refresh() {
      if (document.hidden) {
        if (claimInFlight.current) reread.current = true;
        else pending.current?.abort();
        setState({ phase: "loading" });
      } else {
        void run({ kind: "read" });
      }
    }
    const channel = window.BroadcastChannel ? new BroadcastChannel("arena-session") : null;
    channel?.addEventListener("message", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      channel?.close();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      pending.current?.abort();
    };
  }, [run]);

  const wallet = state.wallet;
  useEffect(() => {
    if (!wallet) return;
    const end = Math.min(Date.parse(wallet.nextMidnight), Date.parse(wallet.expiresAt));
    const timer = window.setTimeout(() => void run({ kind: "read" }),
      Math.max(0, end - Date.parse(wallet.serverNow)));
    return () => window.clearTimeout(timer);
  }, [run, wallet]);

  return {
    ...state,
    retry: () => run(wallet ? { kind: "refresh", wallet } : { kind: "read" }),
    claim: () => wallet && run({ kind: "claim", wallet }),
    more: () => wallet && run({ kind: "more", wallet }),
  };
}
