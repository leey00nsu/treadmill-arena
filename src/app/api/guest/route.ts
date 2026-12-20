import { getAuthenticatedSession } from "@/shared/auth/access";
import { digest, randomValue, readCookie, SessionChanged, walletScope, writeCookie } from "@/shared/auth/guest";
import { guestIpHash } from "@/shared/auth/guest-source";
import { getAuth } from "@/shared/auth/server";
import { invalid, json, jsonBody } from "../points";
import { comparison, decideGoogle, startGoogle } from "./google";
import { heldGuest, issueGuest, IssueLimit, resumeGuest, resumeToken, touchGuest, type Guest } from "./store";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

async function active(login: Guest, value: string, browser: string, resumed = false) {
  const response = json(200, {
    kind: "guest", scope: walletScope(login.session.token), expiresAt: login.session.expiresAt,
    pending: await comparison(login),
  });
  writeCookie(response.headers, "browser", browser);
  writeCookie(response.headers, "play", value);
  writeCookie(response.headers, "seed");
  if (resumed) writeCookie(response.headers, "return");
  return response;
}

async function guestRequest(request: Request) {
  const { headers } = request;
  const post = request.method === "POST";
  if (new URL(request.url).search) return invalid();
  if (post && (headers.get("origin") !== URL.parse(process.env.BETTER_AUTH_URL ?? "")?.origin ||
      (headers.has("sec-fetch-site") && headers.get("sec-fetch-site") !== "same-origin"))) {
    return json(403, { code: "INVALID_ORIGIN" });
  }
  try {
    const auth = getAuth();
    if (!auth) return json(503, { code: "AUTH_UNAVAILABLE" });
    const body = post ? await jsonBody(request) : { action: "status" };
    const action = body?.action;
    const decision = action === "confirm" || action === "cancel";
    if (post && (!["prepare", "start", "prepare-resume", "resume", "touch", "google", "confirm", "cancel"].includes(action) ||
        Object.keys(body).length !== (decision || action === "start" ? 2 : 1) ||
        (decision && (typeof body.id !== "string" || !uuid.test(body.id))) ||
        (action === "start" && (typeof body.requestId !== "string" || !uuid.test(body.requestId))))) return invalid();

    const login = await getAuthenticatedSession(headers);
    const browser = readCookie(headers, "browser");
    const scope = login && walletScope(login.session.token);
    if (action === "touch" && (!login?.guest || headers.get("x-wallet-scope") !== scope)) throw new SessionChanged();
    if (decision || action === "google") {
      if (!login?.guest || headers.get("x-wallet-scope") !== scope) throw new SessionChanged();
      if (decision) return await decideGoogle(login, body.id, action === "confirm", browser!);
      return json(200, await startGoogle(login));
    }
    if (login) {
      if (action === "resume") throw new SessionChanged();
      if (!login.guest) return json(200, { kind: "member", scope, expiresAt: login.session.expiresAt });
      if (post) return await active(await touchGuest(login), readCookie(headers, "play")!, browser!);
      return json(200, { kind: "guest", scope, expiresAt: login.session.expiresAt, pending: await comparison(login) });
    }

    const held = readCookie(headers, "return");
    if (held && browser && await heldGuest(held, browser)) {
      const next = resumeToken(held, browser);
      if (action === "prepare-resume") {
        const response = json(200, { kind: "ready" });
        writeCookie(response.headers, "browser", browser);
        writeCookie(response.headers, "play", next);
        return response;
      }
      if (action !== "resume") return json(200, { kind: "held" });
      if (readCookie(headers, "play") !== next) throw new SessionChanged();
      const { login, value } = await resumeGuest(held, browser);
      return await active(login, value, browser, true);
    }
    if (action === "resume" || action === "prepare-resume") throw new SessionChanged();
    if (!post) return json(200, { kind: "anonymous" });
    // An unrecognized member cookie can indicate an interrupted sign-in,
    // session check or logout. Resolve it before allocating a new wallet.
    const { authCookies } = await auth.$context;
    if (headers.get("cookie")?.split(";").some(c => c.trim().startsWith(authCookies.sessionToken.name + "="))) {
      throw new SessionChanged();
    }
    if (readCookie(headers, "login")) return json(409, { code: "LOGIN_PENDING" });
    const seed = readCookie(headers, "seed");
    if (action === "prepare") {
      const response = json(200, { kind: "ready" });
      writeCookie(response.headers, "browser", browser ?? randomValue());
      writeCookie(response.headers, "seed", seed ?? randomValue());
      return response;
    }
    if (!browser || !seed) return json(409, { code: "COOKIES_REQUIRED" });
    const result = await issueGuest(digest(browser), seed, body.requestId.toLowerCase(), guestIpHash(headers));
    return await active(result.login, result.value, browser);
  } catch (error) {
    if (error instanceof SessionChanged) return json(409, { code: "SESSION_CHANGED" });
    if (error instanceof IssueLimit) {
      const { serverTimeMs, retryAtMs } = error;
      const response = json(429, { code: "GUEST_LIMIT", serverTimeMs, retryAtMs });
      response.headers.set("Retry-After", String(Math.ceil((retryAtMs - serverTimeMs) / 1000)));
      return response;
    }
    return json(503, { code: "GUEST_UNAVAILABLE" });
  }
}

export const GET = guestRequest;
export const POST = guestRequest;
