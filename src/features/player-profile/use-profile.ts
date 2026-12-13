import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { readBets } from "@/entities/betting/store";
import type { publicProfile } from "@/entities/player-profile/policy";
import type { readWallet } from "@/entities/wallet/store";
import { signOut } from "../sign-in/auth-client";

type Session = { scope: string; expiresAt: string };
export type Profile = Session & {
  publicProfile: ReturnType<typeof publicProfile>;
  isDefault: boolean;
  nextChangeAt: string | null;
};
export type Bets = Pick<Awaited<ReturnType<typeof readBets>>, "record" | "profile" | "history" | "nextCursor">;
type Wallet = Pick<Awaited<ReturnType<typeof readWallet>>, "points" | "entries" | "nextCursor">;
type History = { bets: Bets; wallet: Wallet };
type Positions = { scope: string; bets: string[]; wallet: string[]; tab: string };
export type Ready = History & {
  phase: "ready";
  profile: Profile;
  generation: number;
  positions: Positions;
  remember: (change: Partial<Omit<Positions, "scope">>) => void;
  signal: AbortSignal;
};
type View = Ready | { phase: "loading" | "guest" | "error" };

class SessionChanged extends Error {}
export class NicknameRejected extends Error {}

const messages: Record<string, string> = {
  INVALID_NICKNAME: "한글 완성형, 영문, 숫자만 2~10자로 입력해 주세요.",
  RESERVED_NICKNAME: "운영진을 나타내는 이름은 사용할 수 없습니다.",
  PROHIBITED_NICKNAME: "금칙어가 포함되어 있습니다.",
  NICKNAME_TAKEN: "이미 사용 중인 닉네임입니다. 다른 이름을 입력해 주세요.",
};

async function request<T>(path: string, signal: AbortSignal, scope?: string, nickname?: string): Promise<T> {
  const headers = new Headers();
  if (scope) headers.set("X-Wallet-Scope", scope);
  if (nickname !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch("/api/" + path, {
    cache: "no-store", credentials: "same-origin", redirect: "error", headers,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    method: nickname === undefined ? "GET" : "POST",
    body: nickname === undefined ? undefined : JSON.stringify({ nickname }),
  });
  if (response.status === 401) throw new SessionChanged();
  const data = await response.json();
  if (data.code === "SESSION_CHANGED") throw new SessionChanged();
  if (!response.ok) {
    if (nickname !== undefined && messages[data.code]) throw new NicknameRejected(messages[data.code]);
    // Another window may have saved first. Reload the canonical name and deadline.
    if (data.code === "NICKNAME_COOLDOWN") throw new SessionChanged();
    throw new Error();
  }
  if (!data.scope || (scope && scope !== data.scope) || !(Date.parse(data.expiresAt) > Date.now())) {
    throw new SessionChanged();
  }
  return data;
}

function history<K extends keyof History>(kind: K, positions: Positions, signal: AbortSignal, cursors = positions[kind]) {
  const cursor = cursors.at(-1);
  return request<History[K]>(kind + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""), signal, positions.scope);
}

export function useProfile() {
  const [view, setView] = useState<View>({ phase: "loading" });
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const positions = useRef<Positions | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  // All reads and edits belong to one generation. Only cursor positions may
  // survive a focus check, and only after the server confirms the same scope.
  const refresh = useCallback(async function refresh() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const currentGeneration = ++generation.current;
    setView(current => current.phase === "guest" ? current : { phase: "loading" });
    if (document.hidden) return;
    let profile: Profile | undefined;
    try {
      profile = await request<Profile>("profile", signal);
      if (signal.aborted) return;
      const saved = positions.current;
      const pages = saved?.scope === profile.scope ? saved : { scope: profile.scope, bets: [], wallet: [], tab: "wallet" };
      positions.current = pages;
      const [bets, wallet] = await Promise.all([history("bets", pages, signal), history("wallet", pages, signal)]);
      if (signal.aborted) return;
      if (Date.parse(profile.expiresAt) <= Date.now()) throw new SessionChanged();
      setView({
        phase: "ready", profile, bets, wallet, positions: pages, signal, generation: currentGeneration,
        remember(change) {
          if (!signal.aborted && positions.current) positions.current = { ...positions.current, ...change };
        },
      });
    } catch (error) {
      if (signal.aborted) return;
      controller.abort();
      if (error instanceof SessionChanged) {
        positions.current = null;
        if (profile) return void refresh();
        setView({ phase: "guest" });
      } else setView({ phase: "error" });
    }
  }, []);

  useEffect(() => {
    const listener = window.BroadcastChannel ? new BroadcastChannel("arena-session") : null;
    channel.current = listener;
    function hide() {
      active.current?.abort();
      // Drop private DOM before the browser freezes a back/forward cache entry.
      flushSync(() => setView({ phase: "loading" }));
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void refresh();
    }
    listener?.addEventListener("message", refresh);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = window.setTimeout(refresh, 0);
    return () => {
      window.clearTimeout(timer);
      listener?.close();
      channel.current = null;
      active.current?.abort();
      active.current = null;
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);

  const expiresAt = view.phase === "ready" ? view.profile.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setTimeout(refresh, Math.min(2_147_483_647, Date.parse(expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt, refresh]);

  async function logout() {
    if (view.phase !== "ready" || view.signal.aborted) return;
    try {
      await signOut();
    } catch (error) {
      // Keep the menu's retry button only if the failed logout really left
      // this session active. A lost response may still have revoked it.
      const current = await request<Profile>("profile", view.signal, view.profile.scope).catch(() => null);
      if (current) throw error;
    } finally {
      channel.current?.postMessage("refresh");
    }
    // A focus refresh can replace the original view before sign-out finishes.
    if (active.current) void refresh();
  }

  return { view, refresh, logout };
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
    return await request<Profile>("profile", signal, profile.scope, nickname);
  } catch (error) {
    if (signal.aborted) return;
    if (error instanceof SessionChanged) refresh();
    else throw error;
  }
}
