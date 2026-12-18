import { accountChanged } from "../player-profile/account-updates";
import type { QueryClient } from "@tanstack/react-query";
import { runMutation } from "@/shared/lib/query/client";
import type { ViewReport } from "../../shared/cheers";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import type { AudienceStore } from "./audience";

type Round = Pick<RaceSnapshot, "raceId" | "status" | "sequence" | "clock"> & {
  raceStartsAt?: string;
  raceEndsAt?: string;
};

export function viewSender(client: QueryClient) {
  const endpoint = "/api/races/views";
  return (scope: string, report: ViewReport) => {
    // A focus check rotates the session even when the login hasn't changed.
    // Once dispatched, keepalive must finish. Only the original race/scope's
    // deduplication map consumes this boolean, never a new account's UI.
    let sent: Promise<boolean> | undefined;
    return runMutation(client, {
      area: "account", endpoint, scope, params: { raceId: report.raceId },
    }, new AbortController().signal, () => {
      sent = fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Wallet-Scope": scope },
        redirect: "error", body: JSON.stringify(report), keepalive: true,
      }).then(response => response.ok);
      return sent;
    }).then(ok => {
      if (ok) accountChanged("view");
      return ok;
    }).catch(error => {
      if (!sent) throw error;
      return sent;
    });
  };
}

export function createViewReporter(send: ReturnType<typeof viewSender>, visible = () => !document.hidden) {
  let current: string | undefined;
  let reported = new Map<string, Promise<boolean>>();

  return function reportView(
    scope: string | undefined, race: Round, audience: Pick<AudienceStore, "getProof" | "subscribe" | "getAdmission">, now: () => number,
  ) {
    const { raceId, status, raceStartsAt, raceEndsAt } = race;
    const countdown = status === "LOCKED" && race.sequence === 3;
    if (!scope || !raceId || (!countdown && status !== "RACING") || !raceStartsAt || !raceEndsAt) return;
    if (raceId !== current) {
      current = raceId;
      reported = new Map();
    }
    let stopped = false;
    const start = Date.parse(raceStartsAt);
    const end = Date.parse(raceEndsAt);
    const scopes = reported;
    let unsubscribe: (() => void) | undefined;

    const check = () => {
      const at = now();
      if (stopped || reported !== scopes || !visible() || at < start || at >= end) return;
      const earlier = scopes.get(scope);
      if (earlier) {
        // A reconnect may be ready before the previous request settles.
        void earlier.then(ok => { if (!ok) check(); }, check);
        return;
      }
      const proof = audience.getProof();
      if (!proof) {
        // GET /current can render the race before audience-pending or a direct audience-self.
        unsubscribe ??= audience.subscribe(check);
        return;
      }
      unsubscribe?.();
      unsubscribe = undefined;
      const admission = audience.getAdmission();
      const attempt = send(scope, { raceId, proof });
      scopes.set(scope, attempt);
      const failed = () => {
        scopes.delete(scope);
        if (stopped || reported !== scopes || now() >= end) return;
        // A suspended connection keeps its proof. Retry only after a fresh
        // self snapshot, including one received before this request settled.
        const onAdmission = () => {
          if (audience.getAdmission() === admission) return;
          unsubscribe?.();
          unsubscribe = undefined;
          check();
        };
        unsubscribe = audience.subscribe(onAdmission);
        onAdmission();
      };
      void attempt.then(ok => { if (!ok) failed(); }, failed);
    };

    // Playback starts on the published schedule, possibly before the next SSE poll.
    const rate = race.clock?.rate ?? 1;
    const delay = countdown && rate ? Math.ceil((start - now()) / rate) : 0;
    const timer = delay > 0 ? setTimeout(check, delay) : undefined;
    if (!timer) check();
    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe?.();
    };
  };
}
