import "server-only";

import { requireLiveSession, walletScope, type Transaction } from "@/shared/auth/guest";
import type { WalletSession } from "@/entities/wallet/store";
import { getAuthenticatedSession } from "@/shared/auth/access";
export { database } from "@/shared/db/connection";

type Session = WalletSession & {
  guest?: boolean;
  user: { browserHash?: string | null };
  session: { token: string; expiresAt: Date };
};

export async function pointSession(headers: Headers, check?: { tx: Transaction; login: Session }): Promise<Session | null> {
  // During a write use the transaction's connection, even if the pool is
  // saturated. Hold the original session row until the caller commits.
  if (check) {
    await requireLiveSession(check.tx, check.login);
    return check.login;
  }
  return getAuthenticatedSession(headers);
}

export function json(status: number, body: unknown) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function invalid() {
  return json(400, { code: "INVALID_REQUEST" });
}

export async function jsonBody(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return;
  return request.json().catch(() => null);
}

// A non-credential bound to this login prevents a stale tab from acting on a new session.
export function pointContext(request: Request, session: Session | null) {
  if (!session) return json(401, { code: "LOGIN_REQUIRED" });
  const post = request.method === "POST";
  if (post && request.headers.get("origin") !== URL.parse(process.env.BETTER_AUTH_URL ?? "")?.origin) {
    return json(403, { code: "INVALID_ORIGIN" });
  }
  const scope = walletScope(session.session.token);
  const expected = request.headers.get("x-wallet-scope");
  if (expected !== null && expected !== scope) return json(409, { code: "SESSION_CHANGED" });
  const params = new URL(request.url).searchParams;
  if (params.size && (post || params.size !== 1 || !params.has("cursor"))) return invalid();
  return {
    owner: { user: { id: session.user.id } },
    context: { scope, ...(session.guest && { guest: true }), expiresAt: session.session.expiresAt },
    post, cursor: params.get("cursor") ?? undefined,
  };
}
