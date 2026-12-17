import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { broadcastWaiting } from "@/shared/broadcast-wait";
import type { BetConflict, readBets } from "@/entities/betting/store";
import type { HistoryPage } from "../point-wallet/history-pages";
import { pointsChanged, watchPoints, watchWalletSession } from "../point-wallet/updates";
import { signOut } from "../sign-in/auth-client";
import { watchSession } from "../sign-in/session-events";
import { GoldenSender } from "./golden-send";
import type { GoldenBoard } from "./golden-board";
import { useGolden } from "./use-golden";
import { acceptedAmount, canSendTicket, clearTicket, hasTicket, restoreTicket, saveTicket, type Ticket } from "./bet-ticket";
import { raceDelay, realTimeAt, serverTimeAt, type ArenaSync } from "./sync";

type Snapshot = Awaited<ReturnType<typeof readBets>> & { scope: string; expiresAt: string };
type Account = Snapshot & HistoryPage & { walletRead?: { scope: string } };
export type Bet = Account["history"][number];
export type { Stake } from "./bet-ticket";
type Submission = {
  ticket: Ticket;
  status: "sending" | "unknown" | "accepted" | "rejected";
  message: string;
  openRaceId?: string;
  receiptUnavailable?: boolean;
  result?: { amount: number } | { code: BetConflict["code"] };
};

function checking(ticket: Ticket): Submission {
  return { ticket, status: "unknown", message: "접수 결과 확인 중…" };
}

type View = {
  phase: "loading" | "guest" | "error" | "ready" | "moving" | "moveError";
  account?: Account;
};

const conflicts: Record<BetConflict["code"], string> = {
  BET_CHANGED: "베팅 정보가 일치하지 않습니다. 다시 선택하세요.",
  BALANCE_CHANGED: "잔액이 바뀌었습니다. 전액을 다시 확인하세요.",
  INSUFFICIENT_POINTS: "포인트가 부족합니다. 잔액을 확인하세요.",
  TARGET_LOCKED: "베팅 대상이 일치하지 않습니다. 다시 선택하세요.",
  NOT_ENTERED: "이번 경기 출전 명단을 다시 확인하세요.",
  BETTING_CLOSED: "베팅이 마감되었습니다.",
  BET_LIMIT: "베팅 한도를 초과했습니다.",
  KEY_CONFLICT: "이전 요청과 내용이 다릅니다. 내역을 확인하세요.",
};

function confirmed(ticket: Ticket, amount: number): Submission {
  return { ...checking(ticket), result: { amount }, message: "접수 완료 · 잔액 확인 중…" };
}

function afterRefresh(submission: Submission, account: Account): Submission | undefined {
  const { ticket, result } = submission;
  if (!result || ticket.scope !== account.scope) return;
  const sameRace = account.currentRaceId === ticket.body.raceId;
  if ("amount" in result) {
    // Older receipts can represent just one part of a historical total.
    if (sameRace && (account.currentBet?.racerId !== ticket.body.racerId ||
        account.currentBet.amount < result.amount)) throw new Error("Missing confirmed bet");
    return { ticket, status: "accepted", message: result.amount + "P 접수 완료" };
  }
  const duplicate = result.code === "BET_CHANGED" || result.code === "TARGET_LOCKED";
  const message = duplicate && sameRace && account.currentBet ? "이미 이번 경기에 베팅했습니다." :
    conflicts[result.code] ?? "접수할 수 없습니다. 내역을 확인하세요.";
  return { ticket, status: "rejected", message };
}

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

export function useBets(sync: ArenaSync | null, board: GoldenBoard, suspended = false) {
  const [sender] = useState(() => new GoldenSender());
  const [view, setView] = useState<View>({ phase: "loading" });
  const [submission, setSubmission] = useState<Submission>();
  const reading = useRef<{ controller: AbortController; moving: boolean; refresh: boolean } | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const posting = useRef<AbortController | null>(null);
  const last = useRef<Account | null | undefined>(undefined);

  // Close the send gate synchronously, including between a fetch completing
  // and React committing its next render. Only a fresh wallet can release it.
  const unresolved = useRef<Submission | undefined>(undefined);
  const publish = useCallback((next?: Submission) => {
    unresolved.current = next?.status === "sending" || next?.status === "unknown" ? next : undefined;
    setSubmission(next);
  }, []);

  const latestSync = useRef(sync);
  useLayoutEffect(() => { latestSync.current = sync; }, [sync]);

  const interruptedFirstRead = useRef(false);
  const session = useCallback((account: Account | null) => {
    // The event stream may have authenticated before the first account response.
    const reconnect = interruptedFirstRead.current;
    interruptedFirstRead.current = false;
    const previous = last.current;
    last.current = account;
    if (previous === undefined && !account) clearTicket();
    if (previous === undefined && account) {
      const ticket = restoreTicket(account.scope);
      if (ticket) publish(checking(ticket));
    }
    const changed = previous !== undefined && previous?.scope !== account?.scope;
    if (changed) {
      clearTicket();
      lookup.current?.abort();
      posting.current?.abort();
      posting.current = null;
      publish();
    }
    if (reconnect || changed) {
      window.dispatchEvent(new Event("arena-session-changed"));
    } else if (previous && account && previous.points !== account.points) {
      // An open wallet also needs to see spectator relief and settlement.
      pointsChanged("bet", false);
    }
  }, [publish]);

  const read = useCallback(async function read(target?: string[], onFresh?: (account: Account) => void): Promise<void> {
    if (suspended || broadcastWaiting() || document.hidden) return;
    const previous = last.current;
    const active = reading.current;
    if (active?.moving && !active.controller.signal.aborted) {
      if (!target) active.refresh = true;
      return;
    }
    active?.controller.abort();
    const controller = new AbortController();
    const resolving = unresolved.current;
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
      if (response.ok && (!data || !data.scope || (previous && previous.scope !== data.scope) ||
          !Number.isSafeInteger(data.points) || data.currentRaceId === undefined ||
          (data.currentBet !== null && data.currentBet?.raceId !== data.currentRaceId))) throw new Error("Unexpected wallet");
      if (!data) {
        session(null);
        setView({ phase: "guest" });
        attempt.refresh = response.status !== 401 && !!previous;
        return;
      }
      const account = { ...data, cursors, walletRead };
      // A read started before the POST (or receipt) cannot settle that request.
      const resolved = resolving && resolving === unresolved.current ? afterRefresh(resolving, account) : undefined;
      session(account);
      setView(current => ({
        phase: !target && current.phase === "moveError" ? "moveError" : "ready", account,
      }));
      if (resolved) {
        clearTicket();
        publish(resolved);
        if (resolved.status === "accepted") pointsChanged("bet");
      }
      // The receipt endpoint can be down while the wallet is healthy. Never
      // attribute another tab's stake to this ticket. Retire the local lock
      // only with a matching live round and a verified account snapshot.
      const activeTicket = unresolved.current;
      if (activeTicket && activeTicket.ticket.scope === account.scope && account.currentRaceId &&
          account.currentRaceId === latestSync.current?.snapshot.raceId &&
          (activeTicket.ticket.body.raceId !== account.currentRaceId ||
           (activeTicket.receiptUnavailable && account.currentBet))) {
        lookup.current?.abort();
        posting.current?.abort();
        posting.current = null;
        clearTicket();
        const { ticket } = activeTicket;
        const { raceId, racerId, amount, displayedPoints } = ticket.body;
        const otherBet = account.currentRaceId === raceId && account.currentBet &&
          (account.currentBet.racerId !== racerId || account.currentBet.amount !== (displayedPoints ?? amount));
        publish(otherBet ? { ticket, status: "rejected", message: "이미 이번 경기에 베팅했습니다." } : undefined);
        return;
      }
      onFresh?.(account);
    } catch {
      if (controller.signal.aborted) return;
      if (unresolved.current) setView({ phase: "error" });
      else if (target && previous) setView({ phase: "moveError", account: previous });
      else setView(current => current.phase === "moveError" ? current : { phase: "error" });
    } finally {
      if (reading.current === attempt) {
        reading.current = null;
        if (attempt.refresh && !controller.signal.aborted) void read();
      }
    }
  }, [session, sender, suspended, publish]);

  const refresh = useCallback(() => void read(), [read]);

  const hide = useCallback(() => {
    if (last.current === undefined) interruptedFirstRead.current = true;
    reading.current?.controller.abort();
    // The server might have committed even when this tab lost the response.
    posting.current?.abort();
    posting.current = null;
    lookup.current?.abort();
    const active = unresolved.current;
    if (active && !active.result) publish(checking({ ...active.ticket }));
    setView(current => current.phase === "guest" ? current : { phase: "loading" });
  }, [publish]);

  const revalidate = useCallback(() => {
    hide();
    void read();
  }, [hide, read]);

  // Drop private snapshots before painting the held scene. The durable
  // ticket is rechecked by GET only after a fresh, matching login.
  if (suspended && view.phase !== "guest" && view.phase !== "loading") setView({ phase: "loading" });
  if (suspended && submission) setSubmission(undefined);
  useLayoutEffect(() => {
    if (!suspended) return;
    reading.current?.controller.abort();
    posting.current?.abort();
    posting.current = null;
    lookup.current?.abort();
    unresolved.current = undefined;
    last.current = undefined;
  }, [suspended]);

  useEffect(() => {
    const stopWatching = watchSession({ refresh: revalidate, hide });
    window.addEventListener("online", revalidate);
    const stop = watchPoints("claim", () => void read());
    const stopSession = watchWalletSession(scope => {
      if (last.current?.scope !== scope) revalidate();
    });
    return () => {
      stopWatching();
      stop();
      stopSession();
      window.removeEventListener("online", revalidate);
      reading.current?.controller.abort();
      posting.current?.abort();
    };
  }, [hide, read, revalidate]);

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

  const account = suspended ? undefined : view.account;
  const golden = useGolden(sender, board, sync, view.phase === "guest" ? null : account?.scope, account?.points, read);
  // Only drop the fixed preview after React has committed the matching new balance.
  useLayoutEffect(() => {
    if (account?.walletRead) sender.walletRead(account.walletRead, account.scope);
  }, [account, sender]);
  useEffect(() => {
    if (!account) return;
    const remaining = Date.parse(account.expiresAt) - (sync ? realTimeAt(sync, performance.now()) : Date.now());
    const timer = window.setTimeout(revalidate, Math.min(2_147_483_647, Math.max(1000, remaining)));
    return () => window.clearTimeout(timer);
  }, [account, sync, revalidate]);

  useEffect(() => {
    if (!account || view.phase === "moving") return;
    // A first bet on another device cannot be identified from the public pool.
    if (!account.pending && race?.status !== "BETTING" && submission?.status !== "unknown") return;
    // A slow receipt must not prevent wallet polling or abort an in-flight read.
    const timer = window.setTimeout(() => {
      if (!reading.current) void read();
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [account, race?.status, read, view.phase, submission?.status]);

  const pending = submission?.status === "unknown" ? submission.ticket : undefined;
  const toCheck = submission?.result ? undefined : pending;
  const scope = account?.scope;
  // A handoff can also interrupt the first authenticated read. Retry each
  // failed snapshot without exposing the ticket before the scope is known.
  useEffect(() => {
    if (view.phase !== "error" || document.hidden || (!pending && !hasTicket())) return;
    const timer = window.setTimeout(refresh, 2000);
    return () => window.clearTimeout(timer);
  }, [pending, refresh, view]);

  useEffect(() => {
    if (!toCheck || document.hidden || scope !== toCheck.scope) return;
    const ticket = toCheck;
    const controller = new AbortController();
    lookup.current = controller;
    const { requestId, raceId } = ticket.body;
    let timer: number;
    async function check() {
      if (controller.signal.aborted) return;
      if (unresolved.current?.openRaceId) publish(checking(ticket));
      try {
        const response = await fetch("/api/bets/receipt", {
          cache: "no-store", redirect: "error", credentials: "same-origin",
          headers: { "X-Wallet-Scope": ticket.scope, "X-Bet-Request-Id": requestId },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        });
        if (controller.signal.aborted) return;
        if (response.status === 401 || response.status === 409) {
          reading.current?.controller.abort();
          session(null);
          setView({ phase: "loading" });
          void read();
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (data.scope !== ticket.scope || data.requestId !== requestId) throw new Error();
        if (data.receipt !== null) {
          const amount = acceptedAmount(ticket, data);
          publish(confirmed(ticket, amount));
          void read();
          return;
        }
        const { openRaceId } = data;
        if (openRaceId !== null && typeof openRaceId !== "string") throw new Error();
        // Never infer closure from null. The server also hides the open race
        // when a different request has already won the account lock.
        await read(undefined, fresh => {
          if (controller.signal.aborted || fresh.scope !== ticket.scope) return;
          const sameRace = fresh.currentRaceId === raceId;
          if (openRaceId === raceId) {
            // A commit between the two reads needs another receipt lookup.
            if (!sameRace || fresh.currentBet !== null) return;
            if (ticket.body.expectedBet === 0) {
              publish({ ...checking(ticket), openRaceId, message: "아직 접수되지 않았습니다." });
              return;
            }
          }
          controller.abort();
          clearTicket();
          const message = sameRace && fresh.currentBet ? "이미 이번 경기에 베팅했습니다." :
            openRaceId === raceId ? conflicts.BET_CHANGED : "미접수 · 베팅이 마감되었습니다.";
          publish({ ticket, status: "rejected", message });
        });
      } catch {
        if (controller.signal.aborted) return;
        publish({ ...checking(ticket), receiptUnavailable: true, message: "접수 결과 확인 중… 조회에 실패해 다시 확인합니다." });
      }
      if (controller.signal.aborted) return;
      // A missing receipt can precede a late commit. Poll until the server
      // observes the deadline under the wallet lock or returns the receipt.
      timer = window.setTimeout(check, 2000);
    }
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [toCheck, scope, race?.raceId, race?.status, session, read, publish]);

  const [expired, setExpired] = useState<ArenaSync>();
  useEffect(() => {
    if (!sync || !pending || race?.status !== "BETTING" || race.raceId !== pending.body.raceId) return;
    const delay = raceDelay(sync, Date.parse(race.bettingEndsAt) - serverTimeAt(sync, performance.now()));
    if (!Number.isFinite(delay)) return;
    const timer = window.setTimeout(() => setExpired(sync), delay);
    return () => window.clearTimeout(timer);
  }, [pending, sync, race]);

  async function logout() {
    if (!account || last.current?.scope !== account.scope) return;
    try {
      await signOut();
    } catch (error) {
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
  }

  async function send(ticket: Ticket) {
    const current = latestSync.current;
    const active = unresolved.current;
    if (!current || !account || posting.current || broadcastWaiting() || document.hidden) return;
    if (account.scope !== ticket.scope || active !== (pending ? submission : undefined)) return;
    if (active && lookup.current?.signal.aborted !== false) return;
    if (!canSendTicket(ticket, last.current ?? undefined, current.snapshot,
      serverTimeAt(current, performance.now()), active, realTimeAt(current, performance.now()))) return;
    if (!saveTicket(ticket, account.expiresAt)) {
      const message = "요청을 저장할 수 없습니다. 브라우저 저장을 허용한 뒤 다시 시도하세요.";
      publish(active ? { ...active, message } : { ticket, status: "rejected", message });
      return;
    }
    lookup.current?.abort();
    const attempt = new AbortController();
    posting.current = attempt;
    publish({ ticket, status: "sending", message: "접수 중…" });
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
        const amount = acceptedAmount(ticket, result);
        publish(confirmed(ticket, amount));
      } else if ([400, 403, 409].includes(response.status)) {
        // Rejection is definitive. Keep the in-memory refresh gate, but
        // never restore this request as an uncertain delivery after reload.
        clearTicket();
        publish({ ...checking(ticket), result: { code: result.code } });
      } else throw new Error();
    } catch {
      if (attempt.signal.aborted) return;
      publish(checking(ticket));
    } finally {
      if (posting.current === attempt) {
        posting.current = null;
        reading.current?.controller.abort();
        setView({ phase: "loading" });
        void read();
      }
    }
  }

  return {
    ...view, logout, golden,
    account: account && golden.state.scope === account.scope && golden.state.pointsOverride !== undefined
      ? { ...account, points: golden.state.pointsOverride } : account,
    canRetry: !!(pending && submission && sync && sync !== expired &&
      canSendTicket(pending, account, race, serverTimeAt(sync, sync.receivedAt), submission, realTimeAt(sync, sync.receivedAt))),
    submission: account && submission?.ticket.scope === account.scope ? submission : undefined,
    refresh, move: (cursors: string[]) => void read(cursors), send,
  };
}

export type BetBook = ReturnType<typeof useBets>;
