import { useEffect, useState } from "react";
import { watchGameDeadline } from "@/shared/game-deadline";
import { rankingPeriodEnd, type Rankings } from "@/shared/rankings";
import { request, SessionChanged, useAccountPage, type Profile } from "../player-profile/use-account-page";
import type { AccountProfile } from "../sign-in/account-menu";

type Query = Pick<Rankings, "category" | "period" | "page"> & {
  snapshot?: Pick<Rankings, "asOf" | "version">;
  changed?: boolean;
};

async function loadAccount({ scope }: Profile, signal: AbortSignal) {
  return { account: await request<AccountProfile>("/shop/account", signal, scope) };
}

async function readPage({ category, period, page, snapshot }: Query, signal: AbortSignal) {
  const params = new URLSearchParams({ category, period, page: String(page), ...snapshot });
  const response = await fetch("/api/rankings?" + params, {
    cache: "no-store", credentials: "same-origin", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (snapshot && response.status === 409) return "changed";
  if (!response.ok) throw new Error("Rankings unavailable");
  const data: Rankings = await response.json();
  if (data.category !== category || data.period !== period || data.page !== page || !Array.isArray(data.items)) {
    throw new Error("Unexpected rankings page");
  }
  return data;
}

export function useRankings() {
  const { view, refresh, logout } = useAccountPage(loadAccount);
  const [query, setQuery] = useState<Query>({ category: "hitRate", period: "week", page: 1 });
  const [result, setResult] = useState<{ query: Query; view: typeof view; data: Rankings | null }>();

  useEffect(() => {
    if (view.phase === "loading") return;
    const controller = new AbortController();
    const signal = view.phase === "ready" ? AbortSignal.any([controller.signal, view.signal]) : controller.signal;
    async function load() {
      try {
        const data = await readPage(query, signal);
        if (signal.aborted) return;
        if (data === "changed") {
          setQuery(current => current === query
            ? { category: query.category, period: query.period, page: 1, changed: true } : current);
          return;
        }
        // Rankings expose no session identifiers. Verify the current cookie still
        // belongs to the header's login before showing a private card or highlight.
        if (view.phase === "ready") {
          if (!data.me) throw new SessionChanged();
          await request<AccountProfile>("/shop/account", signal, view.profile.scope);
        } else if (view.phase === "guest" && data.me) {
          throw new SessionChanged();
        }
        if (!signal.aborted) setResult({ query, view, data: view.phase === "error" ? { ...data, me: null } : data });
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SessionChanged) void refresh();
        else setResult({ query, view, data: null });
      }
    }
    void load();
    return () => controller.abort();
  }, [query, view, refresh]);

  // A changed filter or login must hide the previous result on the very first render.
  const data = result?.query === query && result.view === view ? result.data : undefined;
  useEffect(() => {
    if (!data) return;
    const end = rankingPeriodEnd(data);
    if (end === null) return;
    return watchGameDeadline(end, () => {
      setQuery(current => current === query
        ? { category: query.category, period: query.period, page: 1, changed: true } : current);
    }, Date.parse(data.asOf));
  }, [data, query]);
  return { query, setQuery, data, view, refresh, logout };
}
