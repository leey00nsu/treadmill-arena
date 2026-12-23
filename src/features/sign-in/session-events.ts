import type { QueryClient } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { broadcastWaiting, onBroadcastWaitChange } from "@/shared/broadcast-wait";
import { discardSession } from "@/shared/lib/query/client";

type Observer = {
  refresh: () => void;
  hide: () => void;
  resume?: () => void;
  // A paused screen may keep its layout, but never its write permission.
  pause?: () => void;
  recheck?: () => void;
  confirmed?: (scope: string | null) => void;
};
const observers = new Set<Observer>();
const clients = new Set<QueryClient>();
let channel: BroadcastChannel | undefined;
let signingOut = false;
let returning: number | undefined;

// Rotate before any observer starts reading with the new cookie.
function discard() {
  clients.forEach(discardSession);
}

// Clear the account, history and any open wallet in the same commit before
// the browser can paint or accept another input, even on a slow read.
function freeze(pause = false) {
  window.clearTimeout(returning);
  returning = undefined;
  discard();
  flushSync(() => observers.forEach(observer => pause && observer.pause ? observer.pause() : observer.hide()));
}

// Discovery can reject a retained image before the rest of the page loads.
export function confirmScope(scope: string | null) {
  observers.forEach(observer => observer.confirmed?.(scope));
}

export function sessionBlocked() {
  return signingOut || document.hidden || broadcastWaiting();
}

function pageHide() {
  freeze();
}

export function checkSession() {
  if (sessionBlocked()) return freeze();
  discard();
  // Each observer hides its private view synchronously on refresh. Guest
  // dialogs can stay mounted while the new check runs.
  flushSync(() => observers.forEach(observer => observer.refresh()));
}

// Visibility, persisted pageshow and focus can describe one return. Explicit
// cookie changes still go straight to check, even within the same turn.
function onReturn() {
  if (sessionBlocked()) return freeze(document.hidden && !signingOut && !broadcastWaiting());
  if (returning !== undefined) return;
  returning = window.setTimeout(() => { returning = undefined; }, 0);
  discard();
  flushSync(() => observers.forEach(observer => (observer.recheck ?? observer.refresh)()));
}

function restore(event: PageTransitionEvent) {
  if (event.persisted) checkSession();
}

// Both transports carry only a change id. A missing message is never proof
// that the HttpOnly cookie still belongs to the same account.
const changeKey = "arena-session-changed";
let lastChange: string | undefined;
function changed(id: string) {
  if (id && id === lastChange && id !== "refresh") return;
  lastChange = id;
  // Opening a home page may be an OAuth return or simply another tab.
  // Revalidate without discarding the draft until the scope is known.
  if (typeof id === "string" && id.startsWith("probe:")) return onReturn();
  checkSession();
}

function storage(event: StorageEvent) {
  if (event.key === changeKey && event.newValue) changed(event.newValue);
}

function subscribe() {
  if (window.BroadcastChannel) {
    channel = new BroadcastChannel("arena-session");
    channel.onmessage = event => changed(event.data);
  }
  window.addEventListener("arena-session-changed", discard, true);
  window.addEventListener("focus", onReturn);
  window.addEventListener("pagehide", pageHide);
  window.addEventListener("storage", storage);
  window.addEventListener("pageshow", restore);
  document.addEventListener("visibilitychange", onReturn);
  const stop = onBroadcastWaitChange(() => {
    if (broadcastWaiting()) freeze();
    // Arena reads restart when the first verified live frame arrives.
    else observers.forEach(observer => observer.resume?.());
  });
  return () => {
    stop();
    window.clearTimeout(returning);
    returning = undefined;
    channel?.close();
    channel = undefined;
    window.removeEventListener("arena-session-changed", discard, true);
    window.removeEventListener("focus", onReturn);
    window.removeEventListener("pagehide", pageHide);
    window.removeEventListener("storage", storage);
    window.removeEventListener("pageshow", restore);
    document.removeEventListener("visibilitychange", onReturn);
  };
}

let unsubscribe: (() => void) | undefined;

function stopIfIdle() {
  if (observers.size || clients.size) return;
  unsubscribe?.();
  unsubscribe = undefined;
}

export function watchSessionQueries(client: QueryClient) {
  clients.add(client);
  unsubscribe ??= subscribe();
  return () => {
    clients.delete(client);
    discardSession(client);
    stopIfIdle();
  };
}

export function watchSession(observer: Observer) {
  observers.add(observer);
  unsubscribe ??= subscribe();
  return () => {
    observers.delete(observer);
    stopIfIdle();
  };
}

// The final check also reaches pages mounted while sign-out was in flight.
// A failed response alone cannot tell us whether the cookie was revoked.
export function sessionNotifier() {
  signingOut = true;
  freeze();
  return () => {
    signingOut = false;
    refreshSession();
  };
}

export function announceSession(probe = false) {
  const id = (probe ? "probe:" : "") + (crypto.randomUUID?.() ?? String(Date.now()));
  try {
    localStorage.setItem(changeKey, id);
    localStorage.removeItem(changeKey);
  } catch { /* Storage may be disabled. Recheck on every return anyway. */ }
  if (!window.BroadcastChannel) return;
  const sender = channel ?? new BroadcastChannel("arena-session");
  sender.postMessage(id);
  if (sender !== channel) sender.close();
}

export function refreshSession() {
  checkSession();
  announceSession();
}
