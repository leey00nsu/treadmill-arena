import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { deadlineDelay, useGameClockVersion } from "@/shared/game-deadline";
import { newerMarquee, type MarqueeEvent } from "@/shared/marquee";
import { pointsChanged } from "../point-wallet/updates";
import { AccountChanged, confirmedPurchase, readShop, resolveAction, type Action, type Purchase, type ReviewLimit } from "./shop";

// Like the collection checkout, keep only an unresolved intent across focus checks.
let pending: { scope: string; input: Purchase } | undefined;

type Snapshot = Awaited<ReturnType<typeof readShop>> & { sampledAt: number };
type Feedback = { cancel: boolean; error: boolean; text: string };

export type ShopAccess = {
  scope?: string;
  visible: boolean;
  refresh: () => void;
  onBalanceChange?: () => void;
};

// The caller keys the editor by account. Hiding a panel suspends reads only.
export function useMarqueeShop({ scope, visible, refresh, onBalanceChange }: ShopAccess) {
  const client = useQueryClient();
  const [uncertain, setUncertain] = useState(() => scope && pending?.scope === scope ? pending.input : undefined);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [history, setHistory] = useState<string[]>([]);
  const [notice, setNotice] = useState<Feedback>();
  const [limit, setLimit] = useState<ReviewLimit & { receivedAt: number }>();
  const [priceChanged, setPriceChanged] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<Action["kind"]>();
  const [version, setVersion] = useState(0);
  const clockVersion = useGameClockVersion();
  const [now, setNow] = useState(0);
  const latest = useRef<MarqueeEvent>(undefined);
  const writing = useRef<AbortController | null>(null);
  const awaitingRefund = useRef(new Set<string>());
  const cursor = history.at(-1);
  // A hidden tab may miss a charge, refund or the start of a waiting order.
  if (!visible && snapshot) setSnapshot(undefined);

  useLayoutEffect(() => {
    if (pending && pending.scope !== scope) pending = undefined;
    return () => writing.current?.abort();
  }, [scope]);

  // Guests can return without a session transition to restart their poll.
  useEffect(() => {
    if (scope || !visible) return;
    function resume() {
      if (!document.hidden) setVersion(v => v + 1);
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, [scope, visible]);

  useEffect(() => {
    if (!visible || busy) return;
    const controller = new AbortController();
    const active = controller.signal;
    let timer: number;
    async function load() {
      if (active.aborted || document.hidden) return;
      let delay = 3000;
      try {
        const sent = performance.now();
        const result = await readShop(client, active, scope, cursor);
        const received = performance.now();
        if (active.aborted || writing.current) return;
        const board = result.marquee;
        if (newerMarquee(latest.current, board) ||
            (latest.current?.revision === board.revision && latest.current.serverTimeMs === board.serverTimeMs)) {
          latest.current = board;
          const sampledAt = received - Math.min((received - sent) / 2, 500);
          setSnapshot({ ...result, sampledAt });
          setFailed(false);
          for (const row of result.page?.items ?? []) {
            if (row.status === "WAITING" || !awaitingRefund.current.delete(row.id)) continue;
            const refunded = row.status === "CANCELLED";
            setNotice({ cancel: true, error: !refunded, text: refunded
              ? "내 주문에서 취소와 환급을 확인했습니다." : "이미 송출이 시작되어 취소되지 않았습니다." });
            if (refunded) {
              pointsChanged("bet");
              onBalanceChange?.();
            }
          }
          if (uncertain && result.page && confirmedPurchase(result.page.items, uncertain)) {
            if (pending?.scope === scope && pending?.input.requestId === uncertain.requestId) pending = undefined;
            setUncertain(undefined);
            setNotice({ cancel: false, error: false, text: "내 주문에서 접수를 확인했습니다." });
            pointsChanged("bet");
            onBalanceChange?.();
          }
          const rate = board.clock?.rate ?? 1;
          const at = board.serverTimeMs + (received - sampledAt) * rate;
          setNow(at);
          if (board.active?.endsAtMs != null) {
            delay = Math.max(150, Math.min(delay, deadlineDelay(board.active.endsAtMs, at, rate) + 50));
          }
        }
      } catch (error) {
        if (active.aborted || writing.current) return;
        if (error instanceof AccountChanged) return refresh();
        setFailed(true);
      }
      if (!active.aborted) timer = window.setTimeout(load, delay);
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [client, scope, cursor, busy, version, clockVersion, refresh, visible, uncertain, onBalanceChange]);

  useEffect(() => {
    if (!visible || !snapshot?.marquee.active || snapshot.marquee.paused) return;
    const { marquee, sampledAt } = snapshot;
    if (marquee.clock?.rate === 0) return;
    const timer = window.setInterval(() => {
      setNow(marquee.serverTimeMs + (performance.now() - sampledAt) * (marquee.clock?.rate ?? 1));
    }, 250);
    return () => window.clearInterval(timer);
  }, [snapshot, visible]);

  function page(next?: string) {
    setHistory(current => next ? [...current, next] : current.slice(0, -1));
    setSnapshot(undefined);
    setFailed(false);
  }

  function forget() {
    if (pending?.scope === scope) pending = undefined;
    setUncertain(undefined);
  }

  async function act(action: Action) {
    if (!visible || !scope || writing.current) return;
    const controller = new AbortController();
    const active = controller.signal;
    const cancel = action.kind === "cancel";
    writing.current = controller;
    if (action.kind === "buy") pending = { scope, input: action.input };
    if (!cancel) setLimit(undefined);
    setBusy(action.kind);
    setNotice(undefined);
    try {
      const outcome = await resolveAction(client, scope, active, action);
      if (active.aborted) return;
      if (outcome.kind === "confirmed" || outcome.kind === "unknown") {
        pointsChanged("bet");
        onBalanceChange?.();
      }
      if (outcome.kind === "unknown") {
        if (!cancel) setUncertain(action.input);
        else {
          awaitingRefund.current.add(action.input.id);
          setNotice({ cancel, error: true, text: "취소 결과가 불확실합니다. 내 주문 상태를 확인해 주세요." });
        }
        return;
      }
      if (cancel && outcome.kind === "confirmed") awaitingRefund.current.delete(action.input.id);
      if (!cancel) forget();
      if (outcome.kind === "limited") {
        setLimit({ ...outcome.limit, receivedAt: performance.now() });
        return;
      }
      if (outcome.kind === "failed") {
        if (outcome.priceChanged) setPriceChanged(true);
        setNotice({ cancel, error: true, text: outcome.text });
        return;
      }
      const { points, marquee } = outcome.data;
      if (newerMarquee(latest.current, marquee)) latest.current = marquee;
      if (!cancel) setHistory([]);
      // Refresh the whole page together. A refund can move every following row.
      setSnapshot(undefined);
      setNotice({ cancel, error: false, text: `${outcome.text} · 당시 잔액 ${points.toLocaleString("ko-KR")}P` });
    } catch (error) {
      if (active.aborted) return;
      if (error instanceof DOMException && error.name === "AbortError") {
        // The editor survives a focus check. Reconcile only if its owner returns.
        if (cancel) awaitingRefund.current.add(action.input.id);
        else setUncertain(action.input);
        return;
      }
      if (error instanceof AccountChanged) {
        forget();
        return refresh();
      }
      throw error;
    } finally {
      writing.current = null;
      if (!controller.signal.aborted) {
        setBusy(undefined);
        setVersion(v => v + 1);
      }
    }
  }

  return {
    snapshot, now, failed, busy, notice, limit, uncertain, priceChanged, act, forget,
    page, pageNumber: history.length + 1, reload: () => setVersion(v => v + 1),
    dismiss: () => setNotice(undefined),
  };
}
