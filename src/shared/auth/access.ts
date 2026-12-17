import "server-only";

import { isLocalToken } from "../local-dev/session";
import { hasAdminAccess } from "./policy";
import { getAuth } from "./server";

export async function getAuthenticatedSession(headers: Headers) {
  const session = await getAuth()?.api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!session) return null;

  // The Better Auth hook has verified this launch and the operator registration.
  const local = isLocalToken(session.session.token);
  if (local && !session.user.id.startsWith("local-")) return null;
  const admin = local ? session.user.role === "admin" : hasAdminAccess(session.user, process.env.ADMIN_EMAILS);
  const role = admin ? "admin" : "user";
  return { ...session, user: { ...session.user, role } };
}

export async function getAdminSession(headers: Headers) {
  const session = await getAuthenticatedSession(headers);
  return session?.user.role === "admin" ? session : null;
}
