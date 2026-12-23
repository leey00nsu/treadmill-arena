"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { broadcastWaiting, onBroadcastWaitChange } from "@/shared/broadcast-wait";
import { GoogleDialog } from "./google-dialog";
import { request, SessionChanged } from "../player-profile/account-request";
import { announceSession, checkSession, confirmScope, sessionBlocked, watchSession } from "./session-events";
import { AccountButton, AccountMenu, type AccountProfile } from "./account-menu";
import { useAccountLogout } from "./auth-client";

export const LoginFailurePending = createContext<((pending?: boolean) => void) | null>(null);

export function LoginDialog({ loginFailed = false, defaultOpen = false, onDismiss, trigger }: {
  loginFailed?: boolean;
  defaultOpen?: boolean;
  trigger?: ReactElement;
  onDismiss?: () => void;
}) {
  return <GoogleDialog loginFailed={loginFailed} defaultOpen={defaultOpen} onDismiss={onDismiss}
    trigger={trigger ?? <AccountButton aria-label="계정 로그인" />} />;
}

type Account = AccountProfile & { guest?: boolean; scope: string; expiresAt: string };

// Announce an OAuth return once per document. Never use this flag to trust a session.
let visited = false;

export function AuthEntry({ scope, loginFailed, notifySession = false }: {
  scope?: string;
  loginFailed: boolean;
  notifySession?: boolean;
}) {
  const client = useQueryClient();
  // A streamed response can predate a cookie change even on the first mount.
  const [current, setCurrent] = useState<Account | null | "error">();
  const [dismissed, setDismissed] = useState(false);
  const showFailure = loginFailed && !dismissed;
  const reportPending = useContext(LoginFailurePending);
  useLayoutEffect(() => {
    if (notifySession && reportPending) return () => reportPending(undefined);
  }, [notifySession, reportPending]);
  useLayoutEffect(() => {
    if (!notifySession || !reportPending) return;
    if (!showFailure || current !== undefined) {
      reportPending(showFailure && (current === null || (current !== "error" && !!current?.guest)));
      return;
    }
    // Keep the last decision during a session refresh. A broadcast handoff
    // can suspend the check entirely, in which case there is no login dialog.
    const release = () => { if (broadcastWaiting()) reportPending(false); };
    release();
    return onBroadcastWaitChange(release);
  }, [current, showFailure, notifySession, reportPending]);

  const previous = useRef(scope);
  const active = useRef<AbortController | null>(null);

  const hide = useCallback(() => {
    active.current?.abort();
    // The guest dialog has no private snapshot. Keep its pending login alive.
    setCurrent(value => value === null ? null : undefined);
  }, []);
  const refresh = useCallback(async () => {
    hide();
    if (sessionBlocked()) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    try {
      // The scoped menu endpoint checks the cookie itself. Only discover
      // a new scope when the cached one is absent or no longer matches.
      if (previous.current) {
        try {
          const fresh = await request<Account>(client, "/shop/account", signal, previous.current);
          if (!signal.aborted) setCurrent(fresh);
          return;
        } catch (error) {
          if (signal.aborted || !(error instanceof SessionChanged)) throw error;
          confirmScope(null);
        }
      }
      const { scope } = await request<{ scope: string }>(client, "/api/profile", signal);
      if (signal.aborted) return;
      confirmScope(scope);
      const fresh = await request<Account>(client, "/shop/account", signal, scope);
      if (!signal.aborted) setCurrent(fresh);
    } catch (error) {
      if (!signal.aborted) setCurrent(error instanceof SessionChanged ? null : "error");
    }
  }, [client, hide]);

  useEffect(() => {
    // Only a verified change should give this tab a new place in admission order.
    if (current === undefined || current === "error") return;
    if (notifySession && previous.current !== current?.scope) {
      window.dispatchEvent(new Event("arena-session-changed"));
    }
    previous.current = current?.scope;
    if (!current) return;
    const timer = window.setTimeout(checkSession, Math.min(2_147_483_647, Date.parse(current.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [current, notifySession]);

  useEffect(() => {
    if (notifySession && !visited) announceSession(true);
    visited = true;
    const timer = !broadcastWaiting() ? window.setTimeout(refresh, 0) : undefined;
    const stop = watchSession({ refresh, hide, resume: refresh });
    return () => {
      window.clearTimeout(timer);
      stop();
      active.current?.abort();
    };
  }, [notifySession, refresh, hide]);

  const { logout, logoutError } = useAccountLogout(current && current !== "error" ? current.scope : undefined, true);

  if (current === undefined) return <AccountButton busy aria-label="계정 확인 중" />;
  if (current === "error") return <AccountButton onClick={refresh} aria-label="계정 다시 조회" />;
  return current
    ? <>
      <AccountMenu key={current.scope} profile={current} session={current}
        onLogout={logout} logoutError={logoutError} />
      {showFailure && current.guest && <GoogleDialog guestScope={current.scope} loginFailed
        trigger={<button hidden />} onDismiss={() => setDismissed(true)} />}
    </>
    : <LoginDialog key={String(loginFailed)} loginFailed={showFailure} onDismiss={() => setDismissed(true)} />;
}
