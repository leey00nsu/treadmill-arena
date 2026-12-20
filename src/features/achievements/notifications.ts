import type { QueryClient } from "@tanstack/react-query";
import type { AckResult, ClaimResult } from "@/entities/achievements/types";
import { mutate, request, SessionChanged } from "../player-profile/account-request";
import type { Profile } from "../player-profile/use-account-page";

type Notice = NonNullable<ClaimResult["notification"]>;
export type NoticeGoal = Notice["achievement"];
const endpoint = "/api/achievements";
const pollMs = 5000;
const displayMs = 4500;

// A tab can disappear after rendering but before the server receives its ack.
// Remember only the opaque row ID, never the claim token or private reward.
const seen = new Set<string>();
function displayed(id: string) {
  if (seen.has(id)) return true;
  try {
    return localStorage.getItem("arena.notice." + id) === "1";
  } catch {
    return false;
  }
}

function markDisplayed(id: string, pending: boolean) {
  if (pending) seen.add(id);
  else seen.delete(id);
  try {
    if (pending) localStorage.setItem("arena.notice." + id, "1");
    else localStorage.removeItem("arena.notice." + id);
  } catch {
    // Storage can be disabled. Server claims still serialize the tabs.
  }
}

export function pollNotifications(
  client: QueryClient, signal: AbortSignal, show: (goal: NoticeGoal, guest: boolean) => void, clear: () => void,
  onSessionChanged?: () => void,
) {
  let scope: string | undefined;
  let pending: Notice | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let dismissal: ReturnType<typeof setTimeout>;
  let nextDisplay = 0;
  const active = () => !signal.aborted && !document.hidden;

  function schedule(delay: number) {
    if (active()) timer = setTimeout(poll, delay);
  }

  async function poll() {
    if (!active()) return;
    try {
      if (!scope) {
        const profile = await request<Profile>(client, "/api/profile", signal);
        if (!active()) return;
        scope = profile.scope;
      }
      if (!pending) {
        const { notification, expiresAt } = await mutate<ClaimResult>(client, endpoint, signal, scope, { action: "claim" });
        if (!active()) return;
        if (!notification) return schedule(pollMs);

        // Recheck the cookie after the claim. A response for the old login
        // can arrive after a switch even without a BroadcastChannel event.
        const session = await request<{ expiresAt: string; guest?: boolean }>(client, "/shop/account", signal, scope, { verify: "claim" });
        const now = Date.now();
        const until = Math.min(Date.parse(expiresAt), Date.parse(session.expiresAt), Date.parse(notification.claimExpiresAt));
        if (!active() || !(until > now)) return schedule(pollMs);
        pending = notification;
        if (!displayed(notification.id)) {
          clearTimeout(dismissal);
          show(notification.achievement, !!session.guest);
          markDisplayed(notification.id, true);
          nextDisplay = Math.min(Date.now() + displayMs, until);
          dismissal = setTimeout(clear, Math.max(0, nextDisplay - Date.now()));
        }
      }

      const { id, claimToken } = pending;
      const result = await mutate<AckResult>(client, endpoint, signal, scope, { action: "ack", id, claimToken });
      if (!active() || !result.acknowledged) return schedule(pollMs);
      markDisplayed(id, false);
      pending = undefined;
      schedule(Math.max(0, nextDisplay - Date.now()));
    } catch (error) {
      if (!active()) return;
      if (error instanceof SessionChanged) {
        clearTimeout(dismissal);
        clear();
        if (!scope) return; // Guest. Resume on focus or a session change.
        // A scoped rejection may be the first sign of a revoked cookie.
        onSessionChanged?.();
        scope = undefined;
        pending = undefined;
      }
      // Repeat an uncertain ack with the same token while its lease is live.
      if (pending && Date.parse(pending.claimExpiresAt) <= Date.now()) pending = undefined;
      schedule(pending ? 1000 : pollMs);
    }
  }

  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    clearTimeout(dismissal);
  }, { once: true });
  schedule(0);
}
