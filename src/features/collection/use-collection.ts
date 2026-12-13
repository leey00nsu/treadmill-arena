import { useEffect, useRef, useState } from "react";
import type { CollectionAction, CollectionState } from "@/entities/collection/types";
import { request, RequestRejected, SessionChanged, type Profile } from "../player-profile/use-account-page";

export type CollectionSession = {
  profile: Profile;
  collection: CollectionState;
  signal: AbortSignal;
};

const problems: Record<string, string> = {
  PRICE_CHANGED: "가격이 바뀌었습니다. 새 가격을 확인하고 다시 구매해 주세요.",
  NOT_FOR_SALE: "판매가 종료되었습니다.",
  NOT_OWNED: "보유한 상품만 장착할 수 있습니다.",
  INSUFFICIENT_POINTS: "잔액이 부족합니다. 보유 포인트를 확인해 주세요.",
};

// Keep only the intent across focus-driven remounts, never a balance or profile.
type Intent = { scope: string; action: CollectionAction };
let unresolved: Intent | undefined;

function reflected(state: CollectionState, action: CollectionAction) {
  if (action.action === "clearTitle") return state.equipped.title === null;
  if (action.action === "buy") return state.owned.includes(action.itemId);
  return state.equipped.avatar === action.itemId || state.equipped.title === action.itemId;
}

// The parent keys the component by session generation. Never replay a write,
// even if the response was lost after the transaction committed.
export function useCollection(session: CollectionSession | null, refresh: () => void) {
  const [state, setState] = useState(session?.collection);
  const [saving, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef(false);

  const scope = session?.profile.scope;
  const signal = session?.signal;
  const [checking, setChecking] = useState(() => scope && unresolved?.scope === scope ? unresolved : undefined);
  const busy = saving || !!checking;
  const [rewardPending, setRewardPending] = useState(false);

  useEffect(() => {
    const invalidate = () => setRewardPending(true);
    const channel = window.BroadcastChannel ? new BroadcastChannel("arena-reward") : null;
    channel?.addEventListener("message", invalidate);
    window.addEventListener("arena-reward", invalidate);
    return () => {
      channel?.close();
      window.removeEventListener("arena-reward", invalidate);
    };
  }, []);

  useEffect(() => {
    if (!rewardPending || busy || !scope || !signal || signal.aborted) return;
    let stopped = false;
    void request<CollectionState>("/api/collection", signal, scope).then(latest => {
      if (stopped || signal.aborted || pending.current) return;
      setState(latest);
      setRewardPending(false);
    }, () => {
      if (!stopped && !signal.aborted && !pending.current) refresh();
    });
    return () => { stopped = true; };
  }, [rewardPending, busy, scope, signal, refresh]);

  useEffect(() => {
    if (!checking || !signal || signal.aborted || checking.scope !== scope) return;
    let stopped = false;
    let timer: number;
    const delays = [400, 1000, 2000, 4000, 8000];
    async function reconcile(intent: Intent, current: AbortSignal, attempt: number) {
      if (stopped || current.aborted) return;
      let latest: CollectionState | undefined;
      try {
        latest = await request<CollectionState>("/api/collection", current, intent.scope);
      } catch (error) {
        if (stopped || current.aborted) return;
        if (error instanceof SessionChanged) return void refresh();
      }
      if (stopped || current.aborted) return;
      const confirmed = latest && reflected(latest, intent.action);
      if (!confirmed && attempt < delays.length) {
        timer = window.setTimeout(() => void reconcile(intent, current, attempt + 1), delays[attempt]);
        return;
      }
      if (unresolved === intent) unresolved = undefined;
      if (!latest) return void refresh();
      setState(latest);
      setChecking(undefined);
      setNotice(confirmed ? "저장 결과를 확인했습니다." : "저장 여부가 불확실합니다. 최신 잔액과 착용 상태를 확인해 주세요.");
    }
    void reconcile(checking, signal, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [checking, signal, scope, refresh]);

  async function change(action: CollectionAction) {
    if (!session || session.signal.aborted || checking || pending.current) return;
    const { profile: { scope }, signal } = session;
    const intent = { scope, action };
    unresolved = intent;
    pending.current = true;
    setBusy(true);
    setNotice("저장 중…");
    try {
      const result = await request<CollectionState & { purchased: boolean }>("/api/collection", signal, scope, action);
      if (signal.aborted) return;
      if (unresolved === intent) unresolved = undefined;
      setState(result);
      setNotice(action.action === "clearTitle" ? "칭호를 해제했습니다."
        : action.action === "equip" ? "장착했습니다."
        : result.purchased ? "구매하고 장착했습니다." : "이미 보유한 상품입니다. 현재 착용을 유지했습니다.");
      return result;
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SessionChanged) {
        if (unresolved === intent) unresolved = undefined;
        return void refresh();
      }
      const code = error instanceof RequestRejected ? error.message : "";
      if (!problems[code]) {
        setChecking(intent);
        return;
      }
      if (unresolved === intent) unresolved = undefined;
      try {
        const latest = await request<CollectionState>("/api/collection", signal, scope);
        if (signal.aborted) return;
        setState(latest);
        setNotice(problems[code] ?? "처리 결과를 확인해 주세요. 잔액과 착용 상태를 다시 불러왔습니다.");
        return { ...latest, error: code };
      } catch {
        if (!signal.aborted) refresh();
      }
    } finally {
      pending.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  return { state, busy, notice: checking ? "저장 결과 확인 중…" : notice, change };
}
