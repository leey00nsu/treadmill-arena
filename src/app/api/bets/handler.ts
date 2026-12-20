import { SessionChanged } from "@/shared/auth/guest";
import { BetConflict, placeBet, readBets, readReceipt, type BetRequest } from "@/entities/betting/store";
import { MAX_POINTS } from "@/entities/wallet/limits";
import { WalletError } from "@/entities/wallet/store";
import { checkRacerIds, MAX_ID_BYTES } from "@/shared/replay/format";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../points";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseBet(body: unknown): BetRequest | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const { raceId, racerId, requestId, amount, displayedPoints, expectedBet } = body as Record<string, unknown>;
  if (typeof raceId !== "string" || !uuid.test(raceId) || typeof requestId !== "string" || !uuid.test(requestId)
    || typeof racerId !== "string" || Buffer.byteLength(racerId) > MAX_ID_BYTES) return;
  try {
    checkRacerIds([racerId]);
  } catch {
    return;
  }
  if (expectedBet !== undefined && (typeof expectedBet !== "number" || !Number.isSafeInteger(expectedBet) ||
      expectedBet < 0 || expectedBet > MAX_POINTS)) return;
  const ids = { expectedBet, raceId: raceId.toLowerCase(), racerId, requestId: requestId.toLowerCase() };
  const fields = Object.keys(body).length - (expectedBet === undefined ? 0 : 1);
  if (fields === 4 && (amount === 1 || amount === 5 || amount === 10)) {
    return { ...ids, allIn: false, amount };
  }
  if (fields === 5 && amount === "ALL-IN" && typeof displayedPoints === "number" &&
      Number.isInteger(displayedPoints) && displayedPoints > 0 && displayedPoints <= MAX_POINTS) {
    return { ...ids, allIn: true, amount: displayedPoints };
  }
}

export async function betsRequest(request: Request, api = { session: pointSession, database }) {
  try {
    const login = await api.session(request.headers);
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    const { owner, context, post, cursor } = access;
    if ((post || cursor !== undefined) && !request.headers.has("x-wallet-scope")) return invalid();
    if (post) {
      const bet = parseBet(await jsonBody(request));
      if (!bet) return invalid();
      if (!login) return json(401, { code: "LOGIN_REQUIRED" });
      const receipt = await api.database().transaction(async tx => {
        const result = await placeBet(tx, owner, bet);
        const current = await api.session(request.headers, { tx, login });
        if (current?.session.token !== login.session.token) throw new SessionChanged();
        return result;
      });
      // Suppress only the committed response. The original request ID and
      // receipt remain available to the normal recovery and retry paths.
      if (process.env.NODE_ENV === "development" && login) {
        const { faultScope, faults } = await import("@/features/local-dev-tools/faults.server");
        const scope = faultScope(login.session.token);
        if (scope && faults.loseReceipt(scope)) {
          return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
        }
      }
      return json(200, { ...context, receipt });
    }
    const bets = await readBets(api.database(), owner, cursor);
    if (login?.guest && (await api.session(request.headers))?.session.token !== login.session.token) throw new SessionChanged();
    return json(200, { ...context, ...bets });
  } catch (error) {
    if (error instanceof SessionChanged) return json(401, { code: "LOGIN_REQUIRED" });
    if (error instanceof BetConflict) return json(409, { code: error.code });
    if (error instanceof WalletError && error.code === "INVALID_CURSOR") return invalid();
    return json(503, { code: "BETTING_UNAVAILABLE" });
  }
}

export async function receiptRequest(request: Request, api = { session: pointSession, database }) {
  try {
    const login = await api.session(request.headers);
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    const requestId = request.headers.get("x-bet-request-id");
    if (access.post || access.cursor !== undefined || !request.headers.has("x-wallet-scope") ||
        !requestId || !uuid.test(requestId)) return invalid();
    const result = await readReceipt(api.database(), access.owner, requestId.toLowerCase());
    if (login?.guest && (await api.session(request.headers))?.session.token !== login.session.token) throw new SessionChanged();
    return json(200, { ...access.context, ...result });
  } catch (error) {
    if (error instanceof SessionChanged) return json(401, { code: "LOGIN_REQUIRED" });
    return json(503, { code: "BETTING_UNAVAILABLE" });
  }
}
