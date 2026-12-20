import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { CollectionAction, CollectionState } from "@/entities/collection/types";
import { displayLifetime } from "../player-profile/account-cache";
import { accountChanged, watchChanges } from "../player-profile/account-updates";
import { pointsChanged } from "../point-wallet/updates";
import { accountMutation, pageQuery, request, RequestRejected, SessionChanged } from "../player-profile/account-request";
import type { Profile } from "../player-profile/use-account-page";

export type CollectionSession = {
  profile: Profile;
  collection: CollectionState;
  signal: AbortSignal;
};

function locker({ owned, equipped, extraItems }: CollectionState) {
  return { owned, equipped, extraItems };
}

export function lockerQuery(client: QueryClient, scope?: string) {
  return {
    ...pageQuery<CollectionState, ReturnType<typeof locker>>(client, "/api/collection", scope, locker, { locker: true }),
    ...displayLifetime,
  };
}

function updateLocker(client: QueryClient, scope: string, state: CollectionState) {
  const display = lockerQuery(client, scope);
  void client.cancelQueries({ queryKey: display.queryKey, exact: true });
  // A shop visit can precede the first locker observer. Initialize its
  // lifetime before setQueryData would otherwise inherit the zero-GC default.
  client.getQueryCache().build(client, { queryKey: display.queryKey, gcTime: display.gcTime });
  client.setQueryData(display.queryKey, locker(state));
}

export function collectionQuery(client: QueryClient, scope?: string) {
  return pageQuery<CollectionState>(client, "/api/collection", scope, state => {
    if (scope) updateLocker(client, scope, state);
    return state;
  });
}

export function applyCollection(client: QueryClient, scope: string, state: CollectionState) {
  const full = collectionQuery(client, scope).queryKey;
  void client.cancelQueries({ queryKey: full, exact: true });
  client.setQueryData(full, state);
  updateLocker(client, scope, state);
}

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

function notifyChange(action: CollectionAction) {
  if (action.action === "buy") pointsChanged("purchase");
  else accountChanged("equipment");
}

// The parent keys the component by session generation. Never replay a write,
// even if the response was lost after the transaction committed.
export function useCollection(session: CollectionSession | null, refresh: () => void) {
  const client = useQueryClient();
  const state = session?.collection;
  const [reloading, setReloading] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef(false);

  const scope = session?.profile.scope;
  const signal = session?.signal;
  const mutation = useMutation(accountMutation<CollectionState & { purchased: boolean }, CollectionAction>(
    client, "/api/collection", "collection", scope, signal,
  ));
  const [checking, setChecking] = useState(() => scope && unresolved?.scope === scope ? unresolved : undefined);
  const busy = mutation.isPending || reloading || !!checking;
  // A concurrent tab can commit after our write but before its response.
  // In that case reconcile after applying our receipt, even if a GET finished first.
  const deferred = useRef(false);
  useEffect(() => {
    if (!scope || !signal || signal.aborted) return;
    if (!busy && deferred.current) {
      deferred.current = false;
      void client.invalidateQueries({ queryKey: collectionQuery(client, scope).queryKey });
    }
    return watchChanges((change, local) => {
      if ((!local || change === "reward") && (busy || pending.current) &&
          ["equipment", "purchase", "reward", "claim", "bet", "admin", "clock"].includes(change)) {
        deferred.current = true;
      }
    });
  }, [client, scope, signal, busy]);

  useEffect(() => {
    if (!checking || !signal || signal.aborted || checking.scope !== scope) return;
    let stopped = false;
    let timer: number;
    const delays = [400, 1000, 2000, 4000, 8000];
    async function reconcile(intent: Intent, current: AbortSignal, attempt: number) {
      if (stopped || current.aborted) return;
      let latest: CollectionState | undefined;
      try {
        latest = await request<CollectionState>(client, "/api/collection", current, intent.scope, { verify: "collection" });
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
      applyCollection(client, intent.scope, latest);
      if (confirmed) notifyChange(intent.action);
      setChecking(undefined);
      setNotice(confirmed ? "저장 결과를 확인했습니다." : "저장 여부가 불확실합니다. 최신 잔액과 착용 상태를 확인해 주세요.");
    }
    void reconcile(checking, signal, 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [client, checking, signal, scope, refresh]);

  async function change(action: CollectionAction) {
    if (!session || session.signal.aborted || checking || pending.current) return;
    const { profile: { scope }, signal } = session;
    const intent = { scope, action };
    unresolved = intent;
    pending.current = true;
    void client.cancelQueries({ queryKey: collectionQuery(client, scope).queryKey, exact: true });
    void client.cancelQueries({ queryKey: lockerQuery(client, scope).queryKey, exact: true });
    setNotice("저장 중…");
    try {
      const result = await mutation.mutateAsync(action);
      if (signal.aborted) return;
      if (unresolved === intent) unresolved = undefined;
      applyCollection(client, scope, result);
      if (action.action !== "buy" || result.purchased) notifyChange(action);
      setNotice(action.action === "clearTitle" ? "칭호를 해제했습니다."
        : action.action === "equip" ? "장착했습니다."
        : !result.purchased ? "이미 보유한 상품입니다. 현재 착용을 유지했습니다."
        : session.profile.guest ? "구매하고 장착했어요. 계정 메뉴에서 Google로 새 회원이 되면 수집품을 다른 기기에서도 쓸 수 있어요."
        : "구매하고 장착했습니다.");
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
      setReloading(true);
      try {
        const latest = await request<CollectionState>(client, "/api/collection", signal, scope, { verify: "collection" });
        if (signal.aborted) return;
        applyCollection(client, intent.scope, latest);
        setNotice(problems[code] ?? "처리 결과를 확인해 주세요. 잔액과 착용 상태를 다시 불러왔습니다.");
        return { ...latest, error: code };
      } catch {
        if (!signal.aborted) refresh();
      }
    } finally {
      pending.current = false;
      if (!signal.aborted) setReloading(false);
    }
  }

  return { state, busy, notice: checking ? "저장 결과 확인 중…" : notice, change };
}
