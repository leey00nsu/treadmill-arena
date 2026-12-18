import type { QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { watchClockChanges } from "@/shared/game-deadline";
import { watchOtherPoints } from "../point-wallet/updates";
import { invalidateAccount, type AccountChange } from "./account-cache";

type Listener = (change: AccountChange, local: boolean) => void;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | undefined;
let rewards: BroadcastChannel | undefined;

function notify(change: AccountChange, local = false) {
  listeners.forEach(listener => listener(change, local));
}

export function accountChanged(change: AccountChange) {
  if (change === "reward") {
    window.dispatchEvent(new Event("arena-reward"));
    rewards?.postMessage("refresh");
  } else {
    notify(change, true);
    channel?.postMessage(change);
  }
}

export function watchChanges(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Listen for the entire provider lifetime, including while the affected
// pages have no subscribers. Messages carry only the kind of change.
export function watchAccountCache(client: QueryClient) {
  const stop = watchChanges((change, local) => { void invalidateAccount(client, change, local); });
  if (window.BroadcastChannel) {
    channel = new BroadcastChannel("arena-account");
    channel.onmessage = event => notify(event.data);
    rewards = new BroadcastChannel("arena-reward");
    rewards.onmessage = () => notify("reward");
  }
  const points = watchOtherPoints(source => notify(source ?? "bet"));
  const local = (event: Event) => notify(event.type.slice(6) as AccountChange, true);
  const events = ["arena-claim", "arena-purchase", "arena-bet", "arena-admin", "arena-reward"];
  events.forEach(name => window.addEventListener(name, local));
  const clock = watchClockChanges(() => notify("clock"));
  return () => {
    stop();
    points();
    clock();
    events.forEach(name => window.removeEventListener(name, local));
    channel?.close();
    channel = undefined;
    rewards?.close();
    rewards = undefined;
  };
}

export function useCollectionUpdates(page: "shop" | "profile", refresh: () => void) {
  useEffect(() => watchChanges((change, local) => {
    if (!local && (change === "nickname" || (page === "profile" && change === "visibility"))) refresh();
  }), [page, refresh]);
}
