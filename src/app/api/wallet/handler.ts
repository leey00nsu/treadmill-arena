import "server-only";

import { createHash } from "node:crypto";
import { claimDaily } from "@/entities/wallet/rewards";
import { parseWalletCursor, readWallet, WalletError, type WalletSession } from "@/entities/wallet/store";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { createDatabaseConnection } from "@/shared/db/connection";

let connection: ReturnType<typeof createDatabaseConnection> | undefined;
function database() {
  return (connection ??= createDatabaseConnection()).db;
}

type Session = WalletSession & { session: { token: string; expiresAt: Date } };

const services = {
  session: (headers: Headers): Promise<Session | null> => getAuthenticatedSession(headers),
  read: (session: WalletSession, cursor?: string) => readWallet(database(), session, cursor),
  claim: (session: WalletSession, date: string) =>
    database().transaction(tx => claimDaily(tx, session, date)),
};

function json(status: number, body: unknown) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function invalid() {
  return json(400, { code: "INVALID_REQUEST" });
}

async function displayedDate(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return;
  const body = await request.json().catch(() => null);
  if (!body || Object.keys(body).length !== 1 || typeof body.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return;
  const date = new Date(body.date);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(body.date)) return body.date as string;
}

export async function walletRequest(request: Request, api = services) {
  try {
    const session = await api.session(request.headers);
    if (!session) return json(401, { code: "LOGIN_REQUIRED" });
    const params = new URL(request.url).searchParams;
    const post = request.method === "POST";
    if (post && request.headers.get("origin") !== URL.parse(process.env.BETTER_AUTH_URL ?? "")?.origin) {
      return json(403, { code: "INVALID_ORIGIN" });
    }

    // A non-credential bound to this login prevents a stale tab from acting on a new session.
    const scope = createHash("sha256").update("wallet:" + session.session.token).digest("base64url");
    const expected = request.headers.get("x-wallet-scope");
    if (expected !== null && expected !== scope) return json(409, { code: "SESSION_CHANGED" });
    const owner = { user: { id: session.user.id } };
    const context = { scope, expiresAt: session.session.expiresAt };
    if (post) {
      const date = await displayedDate(request);
      if (params.size || !date) return invalid();
      const result = await api.claim(owner, date);
      if (result.status === "expired") return json(409, { code: "DATE_EXPIRED" });
      return json(200, { ...context, ...result });
    }

    if (params.size && (params.size !== 1 || !params.has("cursor"))) return invalid();
    const cursor = params.get("cursor") ?? undefined;
    if (cursor !== undefined) parseWalletCursor(cursor);
    const wallet = await api.read(owner, cursor);
    return json(200, { ...context, ...wallet });
  } catch (error) {
    if (error instanceof WalletError && error.code === "INVALID_CURSOR") return invalid();
    return json(503, { code: "WALLET_UNAVAILABLE" });
  }
}
