import { digest, randomValue, readCookie, writeCookie } from "@/shared/auth/guest";
import { MarqueeError, readPublicMarquee } from "@/entities/marquee/store.server";
import { WalletError } from "@/entities/wallet/ledger";
import { boundedJson } from "@/features/live-marquee/json.server";
import { marqueeService } from "@/features/live-marquee/service.server";
import { database, invalid, json, pointContext, pointSession } from "../points";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailable = () => json(503, { code: "MARQUEE_UNAVAILABLE" });

export async function publicMarquee(request: Request, read = () => readPublicMarquee(database())) {
  if (new URL(request.url).searchParams.size) return invalid();
  try {
    return json(200, await read());
  } catch {
    return unavailable();
  }
}

type Action = "list" | "purchase" | "status" | "cancel";

export async function personalMarquee(
  request: Request, action: Action,
  api = { session: pointSession, service: () => marqueeService(database()) },
) {
  try {
    const login = await api.session(request.headers);
    if (!login || login.session.expiresAt <= new Date()) return json(401, { code: "LOGIN_REQUIRED" });
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    if (!request.headers.has("x-wallet-scope")) return json(403, { code: "SCOPE_REQUIRED" });
    const { context, cursor, post } = access;
    const browser = readCookie(request.headers, "browser");
    if (action === "list") {
      if (post) return invalid();
      const response = json(200, { ...context, ...await api.service().list(login, cursor) });
      if (!browser && login.guest === false) writeCookie(response.headers, "browser", randomValue());
      return response;
    }
    if (!post || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return invalid();
    }
    const body = await boundedJson(request, 4096);
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
    const size = Object.keys(body).length;
    const { requestId, orderId, expectedPrice, message } = body as Record<string, unknown>;
    if (action === "cancel") {
      if (size !== 1 || typeof orderId !== "string" || !uuid.test(orderId)) return invalid();
      return json(200, { ...context, ...await api.service().cancel(login, orderId.toLowerCase()) });
    }
    if (typeof requestId !== "string" || !uuid.test(requestId)) return invalid();
    if (action === "status") {
      if (size !== 1) return invalid();
      return json(200, { ...context, ...await api.service().lookup(login, requestId.toLowerCase()) });
    }
    if (size !== 3 || typeof message !== "string" || typeof expectedPrice !== "number" ||
        !Number.isSafeInteger(expectedPrice) || expectedPrice < 1) return invalid();
    if (process.env.NODE_ENV === "development") {
      const { faultScope, faults } = await import("@/features/local-dev-tools/faults.server");
      const scope = faultScope(login.session.token);
      if (scope && faults.read(scope).review) return json(503, { code: "REVIEW_UNAVAILABLE" });
    }
    const browserHash = login.guest ? login.user.browserHash : browser && digest(browser);
    // Members who signed in before browser quotas were deployed receive
    // the cookie on their order list. Require the round trip before review.
    if (login.guest !== undefined && !browserHash) {
      const response = json(409, { code: "COOKIES_REQUIRED" });
      writeCookie(response.headers, "browser", randomValue());
      return response;
    }
    const result = await api.service().submit(browserHash ? { ...login, browserHash } : login, {
      requestId: requestId.toLowerCase(), message, expectedPrice,
    });
    if (result.code) {
      const status = { MESSAGE_REJECTED: 422, REVIEW_PENDING: 202, REVIEW_LIMIT: 429, REVIEW_UNAVAILABLE: 503 };
      return json(status[result.code], result);
    }
    return json(200, { ...context, ...result });
  } catch (error) {
    if (error instanceof MarqueeError) {
      const status = error.code === "LOGIN_REQUIRED" ? 401 : error.code === "NOT_FOUND" ? 404 : 409;
      return json(status, { code: error.code });
    }
    if (error instanceof WalletError) {
      if (error.code === "INVALID_CURSOR") return invalid();
      if (error.code === "ACCOUNT_MISSING") return json(401, { code: "LOGIN_REQUIRED" });
      if (error.code === "BALANCE_LIMIT" || error.code === "INSUFFICIENT_POINTS") return json(409, { code: error.code });
    }
    return unavailable();
  }
}
