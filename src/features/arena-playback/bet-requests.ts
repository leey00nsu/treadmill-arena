import type { QueryClient } from "@tanstack/react-query";
import type { BetConflict, readBets } from "@/entities/betting/store";
import { readQuery, runMutation } from "@/shared/lib/query/client";
import { request, SessionChanged } from "../player-profile/account-request";
import { acceptedAmount, type Ticket } from "./bet-ticket";

type Snapshot = Awaited<ReturnType<typeof readBets>> & { scope: string; expiresAt: string; guest?: boolean };
const endpoint = "/api/bets";

export async function readBetBook(client: QueryClient, signal: AbortSignal, scope?: string, cursor?: string,
  reconcile = false) {
  const data = await request<Snapshot>(client, endpoint, signal, scope, {
    cursor, verify: reconcile ? "bet" : undefined,
  });
  if (!Number.isSafeInteger(data.points) || data.currentRaceId === undefined ||
      (data.currentBet !== null && data.currentBet?.raceId !== data.currentRaceId)) throw new Error("Unexpected wallet");
  return data;
}

export function submitBet(client: QueryClient, signal: AbortSignal, ticket: Ticket):
  Promise<{ amount: number } | { code: BetConflict["code"] }> {
  const { scope, body } = ticket;
  return runMutation(client, { area: "account", endpoint, scope }, signal, async transport => {
    const response = await fetch(endpoint, {
      signal: AbortSignal.any([transport, AbortSignal.timeout(15_000)]),
      cache: "no-store", redirect: "error", credentials: "same-origin",
      headers: { "X-Wallet-Scope": scope, "Content-Type": "application/json" },
      method: "POST", body: JSON.stringify(body),
    });
    if (response.status === 401) throw new SessionChanged(true);
    const data = await response.json();
    if (data.code === "SESSION_CHANGED") throw new SessionChanged();
    if (response.ok) return { amount: acceptedAmount(ticket, data) };
    if ([400, 403, 409].includes(response.status)) return { code: data.code as BetConflict["code"] };
    throw new Error("Unconfirmed bet");
  });
}

export async function lookupBet(client: QueryClient, signal: AbortSignal, ticket: Ticket):
  Promise<{ amount: number } | { openRaceId: string | null }> {
  const { scope, body: { requestId } } = ticket;
  const path = endpoint + "/receipt";
  const data = await readQuery(client, {
    area: "account", endpoint: path, scope, params: { requestId },
  }, signal, async transport => {
    const response = await fetch(path, {
      cache: "no-store", redirect: "error", credentials: "same-origin",
      headers: { "X-Wallet-Scope": scope, "X-Bet-Request-Id": requestId },
      signal: AbortSignal.any([transport, AbortSignal.timeout(5000)]),
    });
    if (response.status === 401 || response.status === 409) throw new SessionChanged(response.status === 401);
    if (!response.ok) throw new Error("Receipt unavailable");
    return response.json();
  });
  // Each consumer checks its own original wager, even on a shared lookup.
  if (data.scope !== scope || data.requestId !== requestId) throw new Error("Unexpected ticket");
  if (data.receipt !== null) return { amount: acceptedAmount(ticket, data) };
  const openRaceId: string | null = data.openRaceId;
  if (openRaceId !== null && typeof openRaceId !== "string") throw new Error("Unexpected open race");
  return { openRaceId };
}
