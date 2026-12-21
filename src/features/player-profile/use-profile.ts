import { useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { readBets } from "@/entities/betting/store";
import type { readWallet } from "@/entities/wallet/store";
import { lockerQuery } from "../collection/use-collection";
import { historyLifetime } from "./account-cache";
import { useCollectionUpdates } from "./account-updates";
import { pageQuery, SessionChanged } from "./account-request";
import { useAccountPage, usePageView } from "./use-account-page";

export type Bets = Pick<Awaited<ReturnType<typeof readBets>>, "date" | "record" | "profile" | "history" | "nextCursor">;
type Wallet = Pick<Awaited<ReturnType<typeof readWallet>>, "date" | "points" | "entries" | "nextCursor">;
type History = { bets: Bets; wallet: Wallet };
type Position = { scope: string; cursors: string[] };
const first: string[] = [];

export function currentQuery<K extends keyof History>(client: QueryClient, kind: K, scope?: string) {
  return pageQuery<History[K]>(client, "/api/" + kind, scope, data => data);
}

export function historyQuery<K extends keyof History>(client: QueryClient, kind: K, scope: string | undefined, cursor: string) {
  return {
    ...pageQuery<History[K], Pick<Wallet, "entries" | "nextCursor"> | Pick<Bets, "history" | "nextCursor">>(
      client, "/api/" + kind, scope, data => "entries" in data
        ? { entries: data.entries, nextCursor: data.nextCursor }
        : { history: data.history, nextCursor: data.nextCursor }, { cursor }),
    ...historyLifetime,
  };
}

// The first page owns the fresh balance, record and account menu throughout
// pagination. Cursor snapshots contain rows only and cannot roll them back.
function useHistory<K extends keyof History>(kind: K, scope?: string) {
  const client = useQueryClient();
  const [visited, setVisited] = useState<Position>();
  const [target, setTarget] = useState<Position>();
  const [failedScope, setFailedScope] = useState<string>();
  const cursors = visited && visited.scope === scope ? visited.cursors : first;
  const cursor = cursors.at(-1);
  const next = target?.scope === scope ? target?.cursors.at(-1) : undefined;
  const [failedReturn, setFailedReturn] = useState<Error>();
  const head = useQuery(currentQuery(client, kind, scope));
  const pages = useQueries({
    queries: [cursor, next].filter((value): value is string => !!value)
      .map(value => historyQuery(client, kind, scope, value)),
  });
  const current = cursor ? pages[0] : head;
  const moving = next ? pages.at(-1) : head;

  if (target && target.scope !== scope) {
    setTarget(undefined);
    setFailedScope(undefined);
  } else if (target && moving && !moving.isFetching && !moving.isPending && !(moving.error instanceof SessionChanged)) {
    if (moving.isSuccess) setVisited(target);
    setFailedReturn(!next && moving.isError ? moving.error : undefined);
    setFailedScope(moving.isError ? scope : undefined);
    setTarget(undefined);
  }

  // A failed move back to the head leaves the current rows and retry
  // controls usable. Other errors, including a revoked scope, still propagate.
  const returning = !!cursor && !!target && target.scope === scope && !next;
  const navigationError = cursor && head.data && !(head.error instanceof SessionChanged) &&
    (returning || head.error === failedReturn);
  return {
    page: (returning || !head.isFetching) && head.data && current.data && !current.isFetching
      ? { ...head.data, ...current.data } : undefined,
    error: moving?.error instanceof SessionChanged ? moving.error : navigationError ? current.error : head.error ?? current.error,
    controls: {
      page: { cursors, nextCursor: current.data?.nextCursor ?? null },
      busy: !!target || current.isFetching,
      failed: !!scope && failedScope === scope,
      onMove(next: string[]) {
        if (scope && !target) {
          if (!next.length && Date.now() - head.dataUpdatedAt >= historyLifetime.staleTime) {
            void head.refetch({ cancelRefetch: false });
          }
          setFailedScope(undefined);
          setTarget({ scope, cursors: next });
        }
      },
    },
  };
}

export function useProfile() {
  const { view: account, scope, ...page } = useAccountPage();
  const client = useQueryClient();
  const [tab, setTab] = useState<{ scope: string; value: string }>();
  const bets = useHistory("bets", scope);
  const wallet = useHistory("wallet", scope);
  const collection = useQuery(lockerQuery(client, scope));
  const view = usePageView(account, scope && bets.page && wallet.page && collection.data && !collection.isFetching ? {
    bets: { ...bets, page: bets.page },
    wallet: { ...wallet, page: wallet.page },
    collection: { ...collection.data, points: wallet.page.points },
    tab: tab?.scope === scope ? tab.value : "wallet",
    selectTab: (value: string) => setTab({ scope, value }),
  } : undefined, bets.error, wallet.error, collection.error);
  useCollectionUpdates("profile", page.refresh);
  return { ...page, view };
}

export type Ready = Extract<ReturnType<typeof useProfile>["view"], { phase: "ready" }>;
