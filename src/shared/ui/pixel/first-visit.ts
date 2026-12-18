import { useSyncExternalStore } from "react";

const completionKey = "treadmill-arena.first-visit.v1";

export function isFirstVisitPage(path: string) {
  return path === "/" || path === "/arena";
}

// One instance per document, shared by the two routes even when storage is denied.
export class FirstVisit {
  private entered = false;
  private listeners = new Set<() => void>();

  constructor(private storage: () => Pick<Storage, "getItem" | "setItem"> = () => localStorage) {}

  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    function onStorage(event: StorageEvent) {
      if (event.key === completionKey || event.key === null) notify();
    }
    window.addEventListener("storage", onStorage);
    return () => {
      this.listeners.delete(notify);
      window.removeEventListener("storage", onStorage);
    };
  };

  required(path: string) {
    if (!isFirstVisitPage(path) || this.entered) return false;
    try {
      return this.storage().getItem(completionKey) !== "done";
    } catch {
      return true;
    }
  }

  complete(beforePublish?: () => void) {
    if (this.entered) return false;
    // Persist audio first. Other documents can observe the completion immediately.
    beforePublish?.();
    this.entered = true;
    try {
      this.storage().setItem(completionKey, "done");
    } catch {
      // The choice still applies until the next document loads.
    }
    this.listeners.forEach(notify => notify());
    return true;
  }
}

export const firstVisit = new FirstVisit();

export function useFirstVisit(path: string) {
  return useSyncExternalStore(firstVisit.subscribe, () => firstVisit.required(path),
    () => isFirstVisitPage(path) ? undefined : false);
}
