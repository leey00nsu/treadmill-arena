import { hashKey, queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { requestKey } from "@/shared/lib/query/client";
import { gameTime, watchGameDeadline } from "@/shared/game-deadline";
import { rankingPeriodEnd, type Rankings } from "@/shared/rankings";
import { historyLifetime } from "../player-profile/account-cache";
import { accountQuery, menuQuery, SessionChanged } from "../player-profile/account-request";
import { useAccountPage, usePageView } from "../player-profile/use-account-page";
import type { AccountProfile } from "../sign-in/account-menu";

type Query = Pick<Rankings, "category" | "period" | "page"> & {
  snapshot?: Pick<Rankings, "asOf" | "version">;
  changed?: boolean;
};

function selectors({ category, period, page, snapshot }: Query) {
  return { category, period, page, ...snapshot };
}

function periodExpired(data: Rankings, updatedAt: number) {
  const end = rankingPeriodEnd(data);
  return end !== null && gameTime(Date.parse(data.asOf) + Date.now() - updatedAt) >= end;
}

export function rankingQuery(client: QueryClient, scope: string | null | undefined, query: Query, snapshotAt?: number, guest = false) {
  const { category, period, page, snapshot } = query;
  const params = selectors(query);
  return queryOptions<Rankings | "changed">({
    queryKey: requestKey(client, { area: "account", endpoint: "/api/rankings", scope, params, contract: "page" }),
    gcTime: scope === undefined || category === "points" ? 0 : historyLifetime.gcTime,
    staleTime: ({ state }) => {
      const data = state.data;
      return scope === undefined || category === "points" || !data || data === "changed" || state.error ||
        periodExpired(data, snapshotAt ?? state.dataUpdatedAt) ? 0 : historyLifetime.staleTime;
    },
    queryFn: async ({ signal }) => {
      const search = new URLSearchParams({ ...params, page: String(page) });
      const response = await fetch("/api/rankings?" + search, {
        cache: "no-store", credentials: "same-origin", redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
      if (snapshot && response.status === 409) {
        signal.throwIfAborted();
        // A changed snapshot also invalidates the otherwise fresh first page.
        void client.invalidateQueries({
          queryKey: requestKey(client, {
            area: "account", endpoint: "/api/rankings", scope, contract: "page", params: { category, period },
          }),
          refetchType: "none",
        });
        return "changed" as const;
      }
      if (!response.ok) throw new Error("Rankings unavailable");
      const data: Rankings = await response.json();
      if (data.category !== category || data.period !== period || data.page !== page || !Array.isArray(data.items)) {
        throw new Error("Unexpected rankings page");
      }
      signal.throwIfAborted();
      if (scope === undefined) return { ...data, me: null };
      if ((!!scope && !guest) !== !!data.me) throw new SessionChanged();
      return data;
    },
  });
}

export function useRankings() {
  const client = useQueryClient();
  const { view: account, scope, refresh, logout, logoutError } = useAccountPage();
  const menu = useQuery(menuQuery(client, scope));
  const view = usePageView(account, !menu.isFetching && menu.data ? { account: menu.data } : undefined, menu.error);
  const [{ query, snapshotAt }, select] = useState<{ query: Query; snapshotAt?: number }>({
    query: { category: "hitRate", period: "week", page: 1 },
  });
  const access = view.phase === "ready" ? scope : view.phase === "guest" ? null : undefined;
  const enabled = view.phase !== "loading" && !(view.phase === "guest" && view.checking);
  const options = rankingQuery(client, access, query, snapshotAt, view.phase === "ready" && view.profile.guest);
  const ranking = useQuery({ ...options, enabled });
  const result = enabled && !ranking.isFetching && !ranking.error ? ranking.data : undefined;

  // Rankings have no scope field. Recheck the cookie after the selected page
  // arrives, separately from the menu read and even on a repeat selection.
  const verifyScope = access && result && result !== "changed" ? access : undefined;
  const verify = useQuery({
    ...accountQuery<AccountProfile>(client, "/shop/account", verifyScope),
    queryKey: requestKey(client, {
      area: "account", endpoint: "/shop/account", scope: verifyScope, contract: "rankings",
      params: { ...selectors(query), updatedAt: ranking.dataUpdatedAt },
    }),
  });
  const changed = enabled && (ranking.error instanceof SessionChanged ||
    (!!verifyScope && verify.error instanceof SessionChanged));
  useEffect(() => {
    if (changed) refresh();
  }, [changed, refresh]);

  const { category, period } = query;
  const { refetch, isStale } = ranking;
  const { refetch: recheck } = verify;
  // All pages in a snapshot use the first page’s server time reference.
  const updatedAt = snapshotAt ?? ranking.dataUpdatedAt;
  const setQuery = useCallback((next: Query) => {
    if (enabled && hashKey([selectors(query)]) === hashKey([selectors(next)])) {
      if (isStale || next.changed) void refetch({ cancelRefetch: false });
      else if (verifyScope) void recheck();
    }
    select({ query: next, snapshotAt: next.snapshot ? updatedAt : undefined });
  }, [enabled, query, refetch, isStale, verifyScope, recheck, updatedAt]);

  if (result === "changed") select({ query: { category, period, page: 1, changed: true } });
  const data = !enabled || changed || ranking.isFetching || result === "changed" ? undefined
    : ranking.error ? null
    : !result || (access && (verify.isPending || verify.isFetching)) ? undefined
    : access && verify.error ? null : result;
  useEffect(() => {
    if (!data) return;
    const end = rankingPeriodEnd(data);
    if (end === null) return;
    return watchGameDeadline(end, () => {
      setQuery({ category, period, page: 1, changed: true });
    }, Date.parse(data.asOf) + Date.now() - updatedAt);
  }, [category, period, data, updatedAt, setQuery]);
  return { query, setQuery, data: data && periodExpired(data, updatedAt) ? undefined : data, view, refresh, logout, logoutError };
}
