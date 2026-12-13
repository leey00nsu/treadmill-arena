import { useCallback, useRef, useState } from "react";
import type { readBets } from "@/entities/betting/store";
import type { CollectionState } from "@/entities/collection/types";
import type { readWallet } from "@/entities/wallet/store";
import { request, SessionChanged, useAccountPage, type Profile, type SessionView } from "./use-account-page";

export type Bets = Pick<Awaited<ReturnType<typeof readBets>>, "record" | "profile" | "history" | "nextCursor">;
type Wallet = Pick<Awaited<ReturnType<typeof readWallet>>, "points" | "entries" | "nextCursor">;
type History = { bets: Bets; wallet: Wallet };
type Positions = { scope: string; bets: string[]; wallet: string[]; tab: string };
export type Ready = SessionView & History & {
  collection: CollectionState;
  positions: Positions;
  remember: (change: Partial<Omit<Positions, "scope">>) => void;
};

function history<K extends keyof History>(kind: K, positions: Positions, signal: AbortSignal, cursors = positions[kind]) {
  const cursor = cursors.at(-1);
  return request<History[K]>("/api/" + kind + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), signal, positions.scope);
}

export function useProfile() {
  const positions = useRef<Positions | null>(null);
  const load = useCallback(async ({ scope }: Profile, signal: AbortSignal) => {
    const saved = positions.current;
    const pages = saved?.scope === scope ? saved : { scope, bets: [], wallet: [], tab: "wallet" };
    positions.current = pages;
    const [bets, wallet, collection] = await Promise.all([
      history("bets", pages, signal), history("wallet", pages, signal),
      request<CollectionState>("/api/collection", signal, scope),
    ]);
    return {
      bets, wallet, collection, positions: pages,
      remember(change: Partial<Omit<Positions, "scope">>) {
        if (!signal.aborted && positions.current) positions.current = { ...positions.current, ...change };
      },
    };
  }, []);
  return useAccountPage(load);
}

export function useHistory<K extends keyof History>(kind: K, session: Ready, refresh: () => void) {
  const { positions, signal } = session;
  const [page, setPage] = useState<History[K]>(session[kind]);
  const [visited, setVisited] = useState(positions[kind]);
  const [phase, setPhase] = useState<"ready" | "moving" | "failed">("ready");

  async function move(cursors: string[]) {
    if (phase === "moving" || signal.aborted) return;
    setPhase("moving");
    try {
      const data = await history(kind, positions, signal, cursors);
      if (signal.aborted) return;
      session.remember({ [kind]: cursors });
      setVisited(cursors);
      setPage(data);
      setPhase("ready");
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SessionChanged) refresh();
      else setPhase("failed");
    }
  }

  return {
    page,
    controls: {
      page: { cursors: visited, nextCursor: page.nextCursor },
      busy: phase === "moving", failed: phase === "failed", onMove: move,
    },
  };
}

export async function saveNickname(profile: Profile, nickname: string, signal: AbortSignal, refresh: () => void) {
  if (signal.aborted) return;
  try {
    return await request<Profile>("/api/profile", signal, profile.scope, { nickname });
  } catch (error) {
    if (signal.aborted) return;
    if (error instanceof SessionChanged) refresh();
    else throw error;
  }
}
