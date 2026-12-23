import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RankingVisibility } from "@/shared/rankings";
import type { publicProfile } from "@/entities/player-profile/policy";
import { useAccountLogout } from "../sign-in/auth-client";
import { checkSession, confirmScope, sessionBlocked, watchSession } from "../sign-in/session-events";
import { retainAccountPages } from "./account-cache";
import { accountQuery, SessionChanged } from "./account-request";

type Session = { scope: string; expiresAt: string };
export type Profile = Session & RankingVisibility & {
  guest?: boolean;
  publicProfile: ReturnType<typeof publicProfile>;
  isDefault: boolean;
  nextChangeAt: string | null;
};
type Check = { generation: number; signal: AbortSignal };
export type SessionView = Check & { phase: "ready"; profile: Profile };
type View = SessionView | { phase: "loading" | "error" } | { phase: "guest"; checking: boolean };

export function profileQuery(client: QueryClient) {
  return accountQuery<Profile>(client, "/api/profile");
}

// The profile GET is also the cookie check shared with notification polling.
// Don't expose its previous value while a new check is pending.
export function useAccountPage() {
  const client = useQueryClient();
  const [check, setCheck] = useState<Check | "hidden">();
  const active = useRef<AbortController | null>(null);
  const generation = useRef(0);

  const [retain, setRetain] = useState(false);
  const restart = useCallback((keepLayout: boolean, hidden = false) => {
    active.current?.abort();
    setRetain(keepLayout);
    setCheck(hidden || sessionBlocked() ? "hidden" : undefined);
  }, []);
  const refresh = useCallback(() => {
    confirmScope(null);
    restart(false);
  }, [restart]);
  const recheck = useCallback(() => restart(true), [restart]);

  useEffect(() => {
    const stop = watchSession({
      refresh, recheck, resume: refresh,
      hide: () => restart(false, true),
      pause: () => restart(true, true),
    });
    window.addEventListener("arena-session-changed", refresh);
    return () => {
      window.removeEventListener("arena-session-changed", refresh);
      active.current?.abort();
      stop();
    };
  }, [refresh, recheck, restart]);

  // Commit the disabled state before starting another check, including
  // when a local retry keeps the same QueryClient generation.
  useEffect(() => {
    if (check !== undefined) return;
    const timer = window.setTimeout(() => {
      if (sessionBlocked()) return setCheck("hidden");
      active.current = new AbortController();
      setCheck({ signal: active.current.signal, generation: ++generation.current });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [check]);

  const enabled = !!check && check !== "hidden" && !check.signal.aborted;
  const result = useQuery({ ...profileQuery(client), enabled, subscribed: enabled });
  // A focus check must not unmount a guest's open login dialog or cancel
  // an OAuth attempt. Keep only the dialog, never enable reads on that basis.
  const [keepLogin, setKeepLogin] = useState(false);
  const checking = !enabled || result.isPending || result.isFetching;
  const showLogin = checking ? keepLogin && (retain || check !== "hidden") : result.error instanceof SessionChanged;
  if (showLogin !== keepLogin) setKeepLogin(showLogin);
  const view: View = showLogin ? { phase: "guest", checking }
    : checking ? { phase: "loading" }
    : result.isError ? { phase: "error" }
    : { ...check, phase: "ready", profile: result.data };
  const profile = view.phase === "ready" ? view.profile : undefined;
  const verifiedScope = profile?.scope ?? (view.phase === "guest" && !view.checking ? null : undefined);
  useLayoutEffect(() => {
    if (verifiedScope === undefined) return;
    confirmScope(verifiedScope);
    retainAccountPages(client, verifiedScope);
  }, [client, verifiedScope]);
  useEffect(() => {
    if (!profile) return;
    const timer = window.setTimeout(checkSession, Math.min(2_147_483_647, Date.parse(profile.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [profile]);

  const menu = useAccountLogout(profile?.scope);
  return { view, scope: profile?.scope, retain: retain || (enabled && result.isFetching), recheck, refresh, ...menu };
}

// Only mount the private screen once all of its required reads have succeeded.
export function usePageView<T extends object>(view: View, data: T | undefined, ...errors: (Error | null)[]) {
  const changed = view.phase === "ready" && errors.some(error => error instanceof SessionChanged);
  useLayoutEffect(() => {
    if (!changed) return;
    confirmScope(null);
    const timer = window.setTimeout(checkSession, 0);
    return () => window.clearTimeout(timer);
  }, [changed]);

  if (view.phase !== "ready") return view;
  if (changed) return { phase: "loading", revoked: true } as const;
  if (errors.some(Boolean)) return { phase: "error" } as const;
  if (!data) return { phase: "loading" } as const;
  return { ...view, ...data };
}
