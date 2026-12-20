import "server-only";

import { requireLiveSession, SessionChanged } from "@/shared/auth/guest";
import { claimDaily } from "@/entities/wallet/rewards";
import { parseWalletCursor, readWallet, WalletError, type WalletSession } from "@/entities/wallet/store";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../points";

const services = {
  session: pointSession,
  read: (session: WalletSession, cursor?: string) => readWallet(database(), session, cursor),
  claim: (login: NonNullable<Awaited<ReturnType<typeof pointSession>>>, date: string) =>
    database().transaction(async tx => {
      const result = await claimDaily(tx, login, date);
      await requireLiveSession(tx, login);
      return result;
    }),
};

async function displayedDate(request: Request) {
  const body = await jsonBody(request);
  if (!body || Object.keys(body).length !== 1 || typeof body.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) return;
  const date = new Date(body.date);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(body.date)) return body.date as string;
}

export async function walletRequest(request: Request, api = services) {
  try {
    const login = await api.session(request.headers);
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    const { owner, context, post, cursor } = access;
    if (post) {
      const date = await displayedDate(request);
      if (!date) return invalid();
      if (!login) return json(401, { code: "LOGIN_REQUIRED" });
      const result = await api.claim(login, date);
      if (result.status === "expired") return json(409, { code: "DATE_EXPIRED" });
      return json(200, { ...context, ...result });
    }

    if (cursor !== undefined) parseWalletCursor(cursor);
    const wallet = await api.read(owner, cursor);
    if (login?.guest && (await api.session(request.headers))?.session.token !== login.session.token) throw new SessionChanged();
    return json(200, { ...context, ...wallet });
  } catch (error) {
    if (error instanceof SessionChanged) return json(401, { code: "LOGIN_REQUIRED" });
    if (error instanceof WalletError && error.code === "INVALID_CURSOR") return invalid();
    return json(503, { code: "WALLET_UNAVAILABLE" });
  }
}
