import "server-only";

import { hasAdminAccess } from "./policy";
import { getAuth } from "./server";

export async function getAuthenticatedSession(headers: Headers) {
  const session = await getAuth()?.api.getSession({
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  });
  if (!session) return null;

  const role = hasAdminAccess(session.user, process.env.ADMIN_EMAILS) ? "admin" : "user";
  return { ...session, user: { ...session.user, role } };
}

export async function getAdminSession(headers: Headers) {
  const session = await getAuthenticatedSession(headers);
  return session?.user.role === "admin" ? session : null;
}
