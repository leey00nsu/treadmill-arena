import type { QueryClient } from "@tanstack/react-query";
import type { CheerRequest, CheerStatusRequest, GoldenCheerRequest } from "@/shared/cheers";
import { readQuery, runMutation } from "@/shared/lib/query/client";

const endpoint = "/api/races/cheers";

async function post(path: string, signal: AbortSignal, scope: string, body: CheerRequest | CheerStatusRequest) {
  const response = await fetch(path, {
    method: "POST", cache: "no-store", credentials: "same-origin", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    headers: { "Content-Type": "application/json", "X-Wallet-Scope": scope },
    body: JSON.stringify(body),
  });
  return { status: response.status, ok: response.ok, data: await response.json() };
}

export function submitCheer(client: QueryClient, signal: AbortSignal, scope: string, body: CheerRequest | GoldenCheerRequest) {
  return runMutation(client, {
    area: "account", scope, endpoint, contract: "golden" in body ? "golden" : "free", params: { raceId: body.raceId },
  }, signal, transport => post(endpoint, transport, scope, body));
}

// Status uses POST but only looks up a receipt. Never key on a seat proof.
export function readCheerStatus(client: QueryClient, signal: AbortSignal, body: CheerStatusRequest) {
  const path = endpoint + "/status";
  const { scope, raceId, requestId, racerId, phrase } = body;
  return readQuery(client, {
    area: "account", scope, endpoint: path, params: { raceId, requestId, racerId, phrase },
  }, signal, transport => post(path, transport, scope, body));
}
