import "server-only";

import { setTimeout as wait } from "node:timers/promises";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { toolsConfig } from "@/shared/local-dev/database";
import { feedDelay } from "@/shared/local-dev/faults";
import { isLocalToken } from "@/shared/local-dev/session";
import { createFaults, operatorScope } from "./faults";

// Like raceFeed, the panel and the API bundles share the web process only.
const runtime = globalThis as typeof globalThis & { arenaFaults?: ReturnType<typeof createFaults> };
export const faults = runtime.arenaFaults ??= createFaults();

export function faultScope(token: string) {
  return faults.active() && isLocalToken(token) && toolsConfig() ? operatorScope(token) : undefined;
}

export async function mediaFault(request: Request, target: "stream" | "current" | "replay") {
  if (!faults.active() || !request.headers.has("cookie") || !toolsConfig()) return;
  // Public requests and the runner's publication probe must stay independent
  // of operator authentication, even when the session lookup is unavailable.
  const login = await getAuthenticatedSession(request.headers).catch(() => null);
  const scope = login && faultScope(login.session.token);
  if (!scope) return;
  const state = faults.read(scope);
  if ((target === "stream" && state.stream) || (target === "replay" && state.replay)) {
    return new Response(null, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
  if (target !== "replay" && state.delay) {
    await wait(feedDelay, undefined, { signal: request.signal }).catch(() => {});
  }
}
