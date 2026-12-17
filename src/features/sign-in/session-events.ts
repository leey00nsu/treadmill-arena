import { flushSync } from "react-dom";
import { broadcastWaiting, onBroadcastWaitChange } from "@/shared/broadcast-wait";

type Observer = { refresh: () => void; hide: () => void; resume?: () => void };
const observers = new Set<Observer>();
let channel: BroadcastChannel | undefined;

// Clear the account, history and any open wallet in the same commit before
// the browser can paint or accept another input, even on a slow read.
function freeze() {
  flushSync(() => observers.forEach(observer => observer.hide()));
}

function check() {
  if (document.hidden || broadcastWaiting()) return freeze();
  flushSync(() => observers.forEach(observer => observer.refresh()));
}

function restore(event: PageTransitionEvent) {
  if (event.persisted) check();
}

function subscribe() {
  if (window.BroadcastChannel) {
    channel = new BroadcastChannel("arena-session");
    channel.onmessage = check;
  }
  window.addEventListener("focus", check);
  window.addEventListener("pagehide", freeze);
  window.addEventListener("pageshow", restore);
  document.addEventListener("visibilitychange", check);
  const stop = onBroadcastWaitChange(() => {
    if (broadcastWaiting()) freeze();
    // Arena reads restart when the first verified live frame arrives.
    else observers.forEach(observer => observer.resume?.());
  });
  return () => {
    stop();
    channel?.close();
    channel = undefined;
    window.removeEventListener("focus", check);
    window.removeEventListener("pagehide", freeze);
    window.removeEventListener("pageshow", restore);
    document.removeEventListener("visibilitychange", check);
  };
}

let unsubscribe: (() => void) | undefined;

export function watchSession(observer: Observer) {
  observers.add(observer);
  unsubscribe ??= subscribe();
  return () => {
    observers.delete(observer);
    if (!observers.size) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
  };
}

// A navigation during sign-out can replace the observer that initiated it.
export function sessionNotifier() {
  const original = channel;
  return () => {
    if (channel && original !== channel) check();
    announceSession();
  };
}

export function announceSession() {
  if (!window.BroadcastChannel) return;
  const sender = channel ?? new BroadcastChannel("arena-session");
  sender.postMessage("refresh");
  if (sender !== channel) sender.close();
}

export function refreshSession() {
  check();
  announceSession();
}
