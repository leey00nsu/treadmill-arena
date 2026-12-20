import { raceFeed } from "@/features/race-lifecycle/current.server";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { randomValue, readCookie, writeCookie } from "@/shared/auth/guest";
import { getAuth } from "@/shared/auth/server";
import { googleCallback } from "../../guest/google";
import { json } from "../../points";

function failure() {
  return new Response(null, { status: 302, headers: {
    Location: "/auth/return?error=failed", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
  } });
}

async function handle(request: Request) {
  const { pathname, searchParams } = new URL(request.url);
  const callback = request.method === "GET" && pathname === "/api/auth/callback/google";
  const start = request.method === "POST" && pathname === "/api/auth/sign-in/social";
  const end = request.method === "POST" && pathname === "/api/auth/sign-out";
  // Account mutation, linking and raw session endpoints are not public APIs.
  if (!start && !callback && !end) return json(404, { code: "NOT_FOUND" });
  if (!callback && request.headers.get("origin") !== URL.parse(process.env.BETTER_AUTH_URL ?? "")?.origin) {
    return json(403, { code: "INVALID_ORIGIN" });
  }
  try {
    const auth = getAuth();
    if (!auth) throw new Error("Auth unavailable");
    if (callback && searchParams.get("state")?.startsWith("guest.")) return await googleCallback(request);
    const login = await getAuthenticatedSession(request.headers);
    if (login?.guest) return callback ? failure() : json(403, { code: "GUEST_CONNECTION_REQUIRED" });
    if (!end && (!process.env.GOOGLE_CLIENT_ID?.trim() || !process.env.GOOGLE_CLIENT_SECRET?.trim())) {
      throw new Error("Google unavailable");
    }
    const response = await auth.handler(request);
    response.headers.set("Cache-Control", "private, no-store");
    if (end && response.ok && login) raceFeed.revokeSession(login.session.token);
    if (start && response.ok) writeCookie(response.headers, "login", randomValue(), 600);
    if (callback || end) writeCookie(response.headers, "login");
    if (callback && !readCookie(request.headers, "browser")) writeCookie(response.headers, "browser", randomValue());
    return response;
  } catch {
    if (callback) return failure();
    return json(503, { code: "AUTH_UNAVAILABLE" });
  }
}

export const GET = handle;
export const POST = handle;
