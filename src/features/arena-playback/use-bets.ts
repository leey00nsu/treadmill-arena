import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BetConflict } from "@/entities/betting/store";
import type { HistoryPage } from "../point-wallet/history-pages";
import { pointsChanged, watchPoints, watchWalletSession } from "../point-wallet/updates";
import { useAccountLogout } from "../sign-in/auth-client";
import { SessionChanged } from "../player-profile/account-request";
import { sessionBlocked, watchSession } from "../sign-in/session-events";
import { GoldenSender } from "./golden-send";
import type { GoldenBoard } from "./golden-board";
import { useGolden } from "./use-golden";
import { betPollDelay, recoveryInterval } from "./bet-poll";
import { lookupBet, readBetBook, submitBet } from "./bet-requests";
import { canSendTicket, clearTicket, hasTicket, restoreTicket, saveTicket, type Ticket } from "./bet-ticket";
import { raceDelay, realTimeAt, serverTimeAt, type ArenaSync } from "./sync";

type Snapshot = Awaited<ReturnType<typeof readBetBook>>;
type Account = Snapshot & HistoryPage & { walletRead?: { scope: string } };
export type Bet = Account["history"][number];
export type { Stake } from "./bet-ticket";
type Submission = {
  ticket: Ticket;
  status: "sending" | "unknown" | "accepted" | "rejected";
  message: string;
  openRaceId?: string;
  missing?: string | null;
  receiptUnavailable?: boolean;
  result?: { amount: number } | { code: BetConflict["code"] };
};

function checking(ticket: Ticket): Submission {
  return { ticket, status: "unknown", message: "접수 결과 확인 중…" };
}

type View = {
  phase: "loading" | "guest" | "error" | "ready" | "moving" | "moveError";
  account?: Account;
  recoveringScope?: string;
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
  if (ticket.scope !== account.scope) return;
  const sameRace = account.currentRaceId === ticket.body.raceId;
  if (!result) {
    // A missing receipt only permits retry after a later wallet snapshot.
    // Another tab may have won the account lock in between.
    if (submission.missing === undefined) return;
    const open = submission.missing === ticket.body.raceId;
    if (open) {
      if (!sameRace || account.currentBet !== null) return;
      if (ticket.body.expectedBet === 0) {
        return { ...submission, openRaceId: ticket.body.raceId, message: "아직 접수되지 않았습니다." };
      }
    }
    const message = sameRace && account.currentBet ? "이미 이번 경기에 베팅했습니다." :
      open ? conflicts.BET_CHANGED : "미접수 · 베팅이 마감되었습니다.";
    return { ticket, status: "rejected", message };
  }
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

export function useBets(sync: ArenaSync | null, board: GoldenBoard, suspended = false) {
  const client = useQueryClient();
  const [sender] = useState(() => new GoldenSender());
  const [view, setView] = useState<View>({ phase: "loading" });
  const [submission, setSubmission] = useState<Submission>();
  const lastRead = useRef<{ raceId?: string | null; stage?: string; started: number } | null>(null);
  const reading = useRef<{ controller: AbortController; moving: boolean; refresh: boolean } | null>(null);
  const lookup = useRef<AbortController | null>(null);
  const posting = useRef<AbortController | null>(null);
  const last = useRef<Account | null | undefined>(undefined);

  // Close the send gate synchronously, including between a fetch completing
  // and React committing its next render. Only a fresh wallet can release it.
  const receiptBusy = useRef(false);
  const unresolved = useRef<Submission | undefined>(undefined);
  const publish = useCallback((next?: Submission) => {
    unresolved.current = next?.status === "sending" || next?.status === "unknown" ? next : undefined;
    setSubmission(next);
  }, []);

  const latestSync = useRef(sync);
  useLayoutEffect(() => { latestSync.current = sync; }, [sync]);

  const interruptedFirstRead = useRef(false);
  const session = useCallback((account: Account | null, accepted = false) => {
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
    } else if (accepted) {
      pointsChanged("bet");
    } else if (previous?.pending && account && !account.pending) {
      // A loss can settle with no balance change. Refresh history and
      // rankings in other tabs without scheduling another arena read here.
      pointsChanged("bet");
    } else if (previous && account && previous.points !== account.points) {
      // An open wallet also needs to see spectator relief and settlement.
      pointsChanged("bet", false);
    }
  }, [publish]);

  const read = useCallback(async function read(target?: string[]): Promise<void> {
    if (suspended || sessionBlocked()) return;
    const previous = last.current;
    const active = reading.current;
    if (active && (active.moving || (!target && unresolved.current)) && !active.controller.signal.aborted) {
      if (!target) active.refresh = true;
      return;
    }
    active?.controller.abort();
    const controller = new AbortController();
    const race = latestSync.current?.snapshot;
    lastRead.current = { raceId: race?.raceId, stage: race?.status, started: performance.now() };
    const resolving = unresolved.current;
    const walletRead = sender.startWalletRead();
    const attempt = { controller, moving: !!target, refresh: false };
    reading.current = attempt;
    const cursors = target ?? previous?.cursors ?? [];
    const cursor = cursors.at(-1);
    if (target && previous) setView({ phase: "moving", account: previous });

    try {
      const data = await readBetBook(client, controller.signal, previous?.scope, cursor, !!resolving);
      if (controller.signal.aborted) return;
      const account = { ...data, cursors, walletRead };
      // A read started before the POST (or receipt) cannot settle that request.
      const resolved = resolving && resolving === unresolved.current && !receiptBusy.current
        ? afterRefresh(resolving, account) : undefined;
      session(account, resolved?.status === "accepted");
      setView(current => ({
        phase: !target && current.phase === "moveError" ? "moveError" : "ready", account,
      }));
      if (resolved) {
        if (resolved.status !== "unknown") {
          lookup.current?.abort();
          clearTicket();
        }
        publish(resolved);
      }
      // A matching stake is not proof of which ticket was charged. Keep
      // checking after a timeout, including when the round has closed.
      const active = unresolved.current;
      if (active && active.ticket.scope === account.scope && account.currentRaceId &&
          account.currentRaceId === latestSync.current?.snapshot.raceId) {
        const { ticket } = active;
        const { raceId, racerId, amount, displayedPoints } = ticket.body;
        const otherBet = active.receiptUnavailable && account.currentRaceId === raceId && account.currentBet &&
          (account.currentBet.racerId !== racerId || account.currentBet.amount !== (displayedPoints ?? amount));
        // A new round says nothing about the previous request. Only its receipt
        // and the subsequent wallet read can close that ticket.
        if (otherBet) {
          lookup.current?.abort();
          posting.current?.abort();
          posting.current = null;
          clearTicket();
          publish({ ticket, status: "rejected", message: "이미 이번 경기에 베팅했습니다." });
        }
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof SessionChanged) {
        session(null);
        setView({ phase: "guest" });
        attempt.refresh = !error.guest && !!previous;
        return;
      }
      if (unresolved.current) {
        setView(current => ({ phase: "error", recoveringScope: current.account?.scope ?? current.recoveringScope }));
      } else if (target && previous) setView({ phase: "moveError", account: previous });
      else setView(current => current.phase === "moveError" ? { ...current } : { phase: "error" });
    } finally {
      if (reading.current === attempt) {
        reading.current = null;
        if (attempt.refresh && !controller.signal.aborted) void read();
      }
    }
  }, [client, session, sender, suspended, publish]);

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
    lastRead.current = null;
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
      lookup.current?.abort();
      lastRead.current = null;
    };
  }, [hide, read, revalidate]);

  const race = sync?.snapshot;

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

  const pending = submission?.status === "unknown" ? submission.ticket : undefined;
  const toCheck = submission?.result ? undefined : pending;
  const scope = account?.scope ?? view.recoveringScope;

  // One reservation for entry, stage changes, polling and interrupted
  // ticket recovery. Every completed read publishes a view and rearms it.
  useEffect(() => {
    if (suspended || sessionBlocked()) return;
    let timer: number;
    function wake() {
      if (sessionBlocked() || reading.current) return;
      const lastRequest = lastRead.current;
      if (!lastRequest || lastRequest.stage !== sync?.snapshot.status || lastRequest.raceId !== sync?.snapshot.raceId) {
        void read();
        return;
      }
      const retry = view.phase === "error" && (pending || hasTicket() || last.current?.pending);
      if (!view.account && !retry) return;
      const delay = betPollDelay(sync, performance.now(), lastRequest.started,
        !!view.account?.pending, !!pending || !!retry || submission?.status === "sending");
      if (!delay) void read();
      else if (Number.isFinite(delay)) timer = window.setTimeout(wake, Math.ceil(delay));
    }
    timer = window.setTimeout(wake, 0);
    return () => window.clearTimeout(timer);
  }, [sync, view, pending, submission?.status, read, suspended]);

  useEffect(() => {
    if (!toCheck || sessionBlocked() || scope !== toCheck.scope) return;
    const ticket = toCheck;
    const controller = new AbortController();
    lookup.current = controller;
    let timer: number;
    async function check() {
      if (controller.signal.aborted) return;
      // Revoke the last retry grant synchronously, including for a click
      // dispatched before React has committed the disabled button.
      receiptBusy.current = true;
      if (unresolved.current?.openRaceId || unresolved.current?.receiptUnavailable) {
        publish(checking(ticket));
      }
      try {
        const result = await lookupBet(client, controller.signal, ticket);
        if (controller.signal.aborted) return;
        if ("amount" in result) {
          publish(confirmed(ticket, result.amount));
          void read();
          return;
        }
        // Identical missing verdicts share one pending reconciliation. Do not
        // invalidate a slow wallet read every two seconds. A changed verdict
        // requires a subsequent snapshot, queued by read() if still busy.
        if (unresolved.current?.missing !== result.openRaceId) {
          publish({ ...checking(ticket), missing: result.openRaceId });
        }
        void read();
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SessionChanged) {
          reading.current?.controller.abort();
          session(null);
          setView({ phase: "loading" });
          void read();
          return;
        }
        publish({ ...checking(ticket), receiptUnavailable: true, message: "접수 결과 확인 중… 조회에 실패해 다시 확인합니다." });
      } finally {
        if (lookup.current === controller) receiptBusy.current = false;
      }
      if (controller.signal.aborted) return;
      // A missing receipt can precede a late commit. Poll until the server
      // observes the deadline under the wallet lock or returns the receipt.
      timer = window.setTimeout(check, recoveryInterval);
    }
    void check();
    return () => {
      if (lookup.current === controller) receiptBusy.current = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [client, toCheck, scope, session, read, publish]);

  const [expired, setExpired] = useState<ArenaSync>();
  useEffect(() => {
    if (!sync || !pending || race?.status !== "BETTING" || race.raceId !== pending.body.raceId) return;
    const delay = raceDelay(sync, Date.parse(race.bettingEndsAt) - serverTimeAt(sync, performance.now()));
    if (!Number.isFinite(delay)) return;
    const timer = window.setTimeout(() => setExpired(sync), delay);
    return () => window.clearTimeout(timer);
  }, [pending, sync, race]);

  const { logout, logoutError } = useAccountLogout(account?.scope);

  async function send(ticket: Ticket) {
    const current = latestSync.current;
    const active = unresolved.current;
    if (!current || !account || posting.current || sessionBlocked()) return;
    if (account.scope !== ticket.scope || active !== (pending ? submission : undefined)) return;
    if (active && (receiptBusy.current || lookup.current?.signal.aborted !== false)) return;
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
      const result = await submitBet(client, attempt.signal, ticket);
      if (attempt.signal.aborted) return;
      if ("amount" in result) {
        publish(confirmed(ticket, result.amount));
      } else {
        // A definitive rejection is never restored as an uncertain delivery.
        clearTicket();
        publish({ ...checking(ticket), result });
      }
    } catch (error) {
      if (attempt.signal.aborted) return;
      if (error instanceof SessionChanged) {
        reading.current?.controller.abort();
        session(null);
        setView({ phase: "loading" });
        void read();
        return;
      }
      publish(checking(ticket));
    } finally {
      if (posting.current === attempt) {
        posting.current = null;
        reading.current?.controller.abort();
        // This session was verified for the POST. Start receipt recovery
        // even if the post-transaction wallet snapshot is delayed.
        setView({ phase: "loading", recoveringScope: ticket.scope });
        void read();
      }
    }
  }

  return {
    phase: view.phase, logout, logoutError, golden,
    currentRound: race?.status === "WAITING" ? undefined : race,
    account: account && golden.state.scope === account.scope && golden.state.pointsOverride !== undefined
      ? { ...account, points: golden.state.pointsOverride } : account,
    canRetry: !!(pending && submission && sync && sync !== expired &&
      canSendTicket(pending, account, race, serverTimeAt(sync, sync.receivedAt), submission, realTimeAt(sync, sync.receivedAt))),
    submission: account && submission?.ticket.scope === account.scope ? submission : undefined,
    refresh, move: (cursors: string[]) => void read(cursors), send,
  };
}

export type BetBook = ReturnType<typeof useBets>;
