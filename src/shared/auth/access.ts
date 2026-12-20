import "server-only";

import { isLocalToken } from "../local-dev/session";
import { hasAdminAccess } from "./policy";
import { database } from "../db/connection";
import { digest, readCookie, readGuest } from "./guest";
import { getAuth } from "./server";

export async function getAuthenticatedSession(headers: Headers) {
  const auth = getAuth();
  if (!auth) return null;
  const session = await auth.api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!session) {
    const value = readCookie(headers, "play");
    if (!value) return null;
    const browser = readCookie(headers, "browser");
    const guest = await readGuest(database(), value);
    if (guest && (!browser || guest.user.browserHash !== digest(browser))) throw new Error("Guest browser changed");
    return guest;
  }

  // The Better Auth hook has verified this launch and the operator registration.
  const local = isLocalToken(session.session.token);
  if (local && !session.user.id.startsWith("local-")) return null;
  const admin = local ? session.user.role === "admin" : hasAdminAccess(session.user, process.env.ADMIN_EMAILS);
  const role = admin ? "admin" : "user";
  return { ...session, guest: false as const, user: { ...session.user, role } };
}

export async function getAdminSession(headers: Headers) {
  const session = await getAuthenticatedSession(headers);
  return session?.user.role === "admin" ? session : null;
}
