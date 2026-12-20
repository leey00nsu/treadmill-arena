import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { session, user } from "../db/schema";
import type { createDatabaseConnection } from "../db/connection";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export const guestLifetime = 90 * 86400;
export const randomValue = () => randomBytes(32).toString("base64url");
export const digest = (value: string) => createHash("sha256").update(value).digest("base64url");
export const walletScope = (token: string) => digest("wallet:" + token);

export function derive(label: string, value: string) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Missing signing key");
  return createHmac("sha256", secret).update(label + ":" + value).digest("base64url");
}

type Cookie = "browser" | "seed" | "play" | "return" | "login";

function cookieName(key: Cookie) {
  const secure = process.env.BETTER_AUTH_URL?.startsWith("https://");
  return (secure ? "__Host-" : "") + "arena-" + key;
}

export function setCookie(headers: Headers, name: string, value: string, maxAge: number) {
  const secure = process.env.BETTER_AUTH_URL?.startsWith("https://") ? "; Secure" : "";
  headers.append("Set-Cookie", name + "=" + encodeURIComponent(value) +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + secure);
}

export function writeCookie(headers: Headers, key: Cookie, value?: string, maxAge = guestLifetime) {
  const signed = value && value + "." + derive(key, value);
  setCookie(headers, cookieName(key), signed ?? "", signed ? maxAge : 0);
}

export function readCookie(headers: Headers, key: Cookie) {
  const prefix = cookieName(key) + "=";
  const item = headers.get("cookie")?.split(";").map(s => s.trim()).find(s => s.startsWith(prefix));
  if (!item) return;
  const signed = item.slice(prefix.length);
  if (!/^[\w-]{43}\.[\w-]{43}$/.test(signed)) return;
  const value = signed.slice(0, 43);
  if (timingSafeEqual(Buffer.from(signed.slice(44)), Buffer.from(derive(key, value)))) return value;
}

export const liveGuest = sql`${user.guestLastActiveAt} > clock_timestamp() - interval '2160 hours'`;
export const playToken = (value: string) => "guest-" + digest(value);

export async function readGuest(db: Pick<Database, "select">, value: string) {
  const [login] = await db.select({
    session: { id: session.id, token: session.token, expiresAt: session.expiresAt },
    user: { id: user.id, name: user.name, image: user.image, browserHash: user.guestBrowserHash },
  }).from(session).innerJoin(user, eq(session.userId, user.id))
    .where(and(eq(session.token, playToken(value)), eq(user.guestState, "active"), liveGuest,
      sql`${session.expiresAt} > (clock_timestamp() at time zone 'UTC')`));
  if (!login) return null;
  return { ...login, guest: true as const, user: { ...login.user, role: "user" } };
}

export class SessionChanged extends Error {}

export async function requireLiveSession(tx: Transaction, login: {
  user: { id: string }; session: { token: string; expiresAt: Date };
}) {
  const [current] = await tx.select({ expires: session.expiresAt }).from(session)
    .where(and(eq(session.userId, login.user.id), eq(session.token, login.session.token))).for("share");
  const now = Date.now();
  if (!current || +current.expires <= now || +login.session.expiresAt <= now) throw new SessionChanged();
}
