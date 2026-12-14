import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BetConflict, readBets } from "@/entities/betting/store";
import type { HistoryPage } from "../point-wallet/history-pages";
import { pointsChanged, watchPoints, watchWalletSession } from "../point-wallet/updates";
import { signOut } from "../sign-in/auth-client";
import { GoldenSender } from "./golden-send";
import type { GoldenBoard } from "./golden-board";
import { useGolden } from "./use-golden";
import type { ArenaSync } from "./sync";

type Snapshot = Awaited<ReturnType<typeof readBets>> & { scope: string; expiresAt: string };
type Account = Snapshot & HistoryPage & { walletRead?: { scope: string } };
export type Bet = Account["history"][number];
export type Stake = 1 | 5 | 10 | "ALL-IN";
type Ticket = {
  scope: string;
  round: number;
  name: string;
  body: { raceId: string; racerId: string; amount: Stake; displayedPoints?: number; expectedBet: number; requestId: string };
};
type Submission = { ticket: Ticket; status: "sending" | "unknown" | "accepted" | "rejected"; message: string };
type View = {
  phase: "loading" | "guest" | "error" | "ready" | "moving" | "moveError";
  account?: Account;
};

const conflicts: Record<BetConflict["code"], string> = {
  BET_CHANGED: "이미 접수한 금액이 바뀌었습니다. 예상 지급액을 다시 확인하세요.",
  BALANCE_CHANGED: "잔액이 바뀌었습니다. 전액을 다시 확인하세요.",
  INSUFFICIENT_POINTS: "포인트가 부족합니다. 잔액을 확인하세요.",
  TARGET_LOCKED: "이미 접수한 레이서에만 추가할 수 있습니다.",
  NOT_ENTERED: "이번 경기 출전 명단을 다시 확인하세요.",
  BETTING_CLOSED: "베팅이 마감되었습니다.",
  BET_LIMIT: "베팅 한도를 초과했습니다.",
  KEY_CONFLICT: "이전 요청과 내용이 다릅니다. 내역을 확인하세요.",
};

function request(controller: AbortController, scope?: string, body?: Ticket["body"], cursor?: string) {
  const headers = new Headers();
  if (scope) headers.set("X-Wallet-Scope", scope);
  if (body) headers.set("Content-Type", "application/json");
  return fetch("/api/bets" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), {
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
    cache: "no-store", redirect: "error", credentials: "same-origin", headers,
    method: body ? "POST" : "GET", body: body && JSON.stringify(body),
  });
}

export function useBets(sync: ArenaSync | null, board: GoldenBoard) {
  const [sender] = useState(() => new GoldenSender());
  const [view, setView] = useState<View>({ phase: "loading" });
  const [submission, setSubmission] = useState<Submission>();
  const reading = useRef<{ controller: AbortController; moving: boolean; refresh: boolean } | null>(null);
  const posting = useRef<AbortController | null>(null);
  const sessionChannel = useRef<BroadcastChannel | null>(null);
  const last = useRef<Account | null | undefined>(undefined);

  const session = useCallback((account: Account | null) => {
    const previous = last.current;
    last.current = account;
    if (previous !== undefined && previous?.scope !== account?.scope) {
      posting.current?.abort();
      posting.current = null;
      setSubmission(undefined);
      window.dispatchEvent(new Event("arena-session-changed"));
    } else if (previous && account && previous.points !== account.points) {
      // An open wallet also needs to see spectator relief and settlement.
      pointsChanged("bet", false);
    }
  }, []);

  const read = useCallback(async function read(target?: string[]): Promise<void> {
    if (document.hidden) return;
    const previous = last.current;
    const active = reading.current;
    if (active?.moving && !active.controller.signal.aborted) {
      if (!target) active.refresh = true;
      return;
    }
    active?.controller.abort();
    const controller = new AbortController();
    const walletRead = sender.startWalletRead();
    const attempt = { controller, moving: !!target, refresh: false };
    reading.current = attempt;
    const cursors = target ?? previous?.cursors ?? [];
    const cursor = cursors.at(-1);
    if (target && previous) setView({ phase: "moving", account: previous });

    try {
      const response = await request(controller, previous?.scope, undefined, cursor);
      if (controller.signal.aborted) return;
      if (!response.ok && response.status !== 401 && response.status !== 409) throw new Error();
      const data: Snapshot | null = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      if (!data || (previous && previous.scope !== data.scope)) {
        session(null);
        setView({ phase: "guest" });
        attempt.refresh = response.status !== 401 && !!previous;
        return;
      }
      const account = { ...data, cursors, walletRead };
      session(account);
      setView(current => ({
        phase: !target && current.phase === "moveError" ? "moveError" : "ready", account,
      }));
    } catch {
      if (controller.signal.aborted) return;
      if (target && previous) setView({ phase: "moveError", account: previous });
      else setView(current => current.phase === "moveError" ? current : { phase: "error" });
    } finally {
      if (reading.current === attempt) {
        reading.current = null;
        if (attempt.refresh && !controller.signal.aborted) void read();
      }
    }
  }, [session, sender]);

  const refresh = useCallback(() => void read(), [read]);

  const revalidate = useCallback(() => {
    reading.current?.controller.abort();
    // The server might have committed even when this tab lost the response.
    posting.current?.abort();
    posting.current = null;
    setSubmission(value => value?.status === "sending"
      ? { ...value, status: "unknown", message: "접수 결과를 확인해 주세요." } : value);
    setView({ phase: "loading" });
    void read();
  }, [read]);

  useEffect(() => {
    const channel = window.BroadcastChannel ? new BroadcastChannel("arena-session") : null;
    sessionChannel.current = channel;
    channel?.addEventListener("message", revalidate);
    window.addEventListener("focus", revalidate);
    window.addEventListener("online", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    const stop = watchPoints("claim", () => void read());
    const stopSession = watchWalletSession(scope => {
      if (last.current?.scope !== scope) revalidate();
    });
    return () => {
      sessionChannel.current = null;
      channel?.close();
      stop();
      stopSession();
      window.removeEventListener("focus", revalidate);
      window.removeEventListener("online", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
      reading.current?.controller.abort();
      posting.current?.abort();
    };
  }, [read, revalidate]);

  const race = sync?.snapshot;
  useEffect(() => {
    const timer = window.setTimeout(() => void read(), 0);
    return () => window.clearTimeout(timer);
  }, [read, race?.raceId, race?.status]);

  // Only resolved notices expire. Keep the exact unresolved request above the
  // keyed broadcast and tab panels until this session can retry it.
  useEffect(() => {
    if (submission?.status !== "accepted" && submission?.status !== "rejected") return;
    const timer = window.setTimeout(() => setSubmission(value => value === submission ? undefined : value), 10_000);
    return () => window.clearTimeout(timer);
  }, [submission]);

  const { account } = view;
  const golden = useGolden(sender, board, sync, view.phase === "guest" ? null : account?.scope, account?.points, read);
  // Only drop the fixed preview after React has committed the matching new balance.
  useLayoutEffect(() => {
    if (account?.walletRead) sender.walletRead(account.walletRead, account.scope);
  }, [account, sender]);
  useEffect(() => {
    if (!account) return;
    const remaining = Date.parse(account.expiresAt) - (sync ? performance.now() + sync.offsetMs : Date.now());
    const timer = window.setTimeout(revalidate, Math.min(2_147_483_647, Math.max(1000, remaining)));
    return () => window.clearTimeout(timer);
  }, [account, sync, revalidate]);

  useEffect(() => {
    if (!account || view.phase === "moving") return;
    // A first bet on another device cannot be identified from the public pool.
    if (!account.pending && race?.status !== "BETTING") return;
    const timer = window.setTimeout(() => void read(), 2000);
    return () => window.clearTimeout(timer);
  }, [account, race?.status, read, view.phase]);

  async function logout() {
    if (!account || last.current?.scope !== account.scope) return;
    try {
      await signOut();
    } catch (error) {
      // Other tabs must also check whether the server processed a lost response.
      sessionChannel.current?.postMessage("refresh");
      if (last.current?.scope === account.scope) {
        reading.current?.controller.abort();
        void read();
      }
      throw error;
    }
    if (last.current?.scope !== account.scope) return;
    reading.current?.controller.abort();
    session(null);
    setView({ phase: "guest" });
    // Reuse the listener so this tab does not invalidate its own guest button.
    sessionChannel.current?.postMessage("refresh");
  }

  async function send(ticket: Ticket) {
    if (posting.current || account?.scope !== ticket.scope || last.current?.scope !== ticket.scope) return;
    if (submission?.status === "unknown" && submission.ticket !== ticket) return;
    const attempt = new AbortController();
    posting.current = attempt;
    setSubmission({ ticket, status: "sending", message: "접수 중…" });
    try {
      const response = await request(attempt, ticket.scope, ticket.body);
      const result = await response.json();
      if (attempt.signal.aborted) return;
      if (response.status === 401 || result.code === "SESSION_CHANGED") {
        reading.current?.controller.abort();
        session(null);
        setView({ phase: "loading" });
        void read();
        return;
      }
      if (response.ok) {
        if (result.scope !== ticket.scope || result.receipt.requestId !== ticket.body.requestId) throw new Error();
        setSubmission({ ticket, status: "accepted", message: result.receipt.amount + "P 접수 완료" });
        pointsChanged("bet");
      } else if (response.status < 500) {
        const message = conflicts[result.code as BetConflict["code"]] ?? "접수할 수 없습니다. 내역을 확인하세요.";
        setSubmission({ ticket, status: "rejected", message });
      } else throw new Error();
    } catch {
      if (attempt.signal.aborted) return;
      setSubmission({ ticket, status: "unknown", message: "접수 결과를 확인해 주세요." });
    } finally {
      if (posting.current === attempt) {
        posting.current = null;
        setView({ phase: "loading" });
        void read();
      }
    }
  }

  return {
    ...view, logout, golden,
    account: account && golden.state.scope === account.scope && golden.state.pointsOverride !== undefined
      ? { ...account, points: golden.state.pointsOverride } : account,
    submission: account && submission?.ticket.scope === account.scope ? submission : undefined,
    refresh, move: (cursors: string[]) => void read(cursors), send,
  };
}

export type BetBook = ReturnType<typeof useBets>;
