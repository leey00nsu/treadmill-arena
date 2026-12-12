import "server-only";

import { createHash } from "node:crypto";
import type { WalletSession } from "@/entities/wallet/store";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { createDatabaseConnection } from "@/shared/db/connection";

let connection: ReturnType<typeof createDatabaseConnection> | undefined;
export function database() {
  return (connection ??= createDatabaseConnection()).db;
}

type Session = WalletSession & { session: { token: string; expiresAt: Date } };

export function pointSession(headers: Headers): Promise<Session | null> {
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
  const scope = createHash("sha256").update("wallet:" + session.session.token).digest("base64url");
  const expected = request.headers.get("x-wallet-scope");
  if (expected !== null && expected !== scope) return json(409, { code: "SESSION_CHANGED" });
  const params = new URL(request.url).searchParams;
  if (params.size && (post || params.size !== 1 || !params.has("cursor"))) return invalid();
  return {
    owner: { user: { id: session.user.id } },
    context: { scope, expiresAt: session.session.expiresAt },
    post, cursor: params.get("cursor") ?? undefined,
  };
}
