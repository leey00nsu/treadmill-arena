import { accountAchievements, AchievementError } from "@/entities/achievements/account.server";
import type { AchievementAction } from "@/entities/achievements/types";
import { CollectionError } from "@/entities/collection/store";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../points";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseAction(body: unknown): AchievementAction | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body)) return;
  const { action, ids, id, claimToken } = body as Record<string, unknown>;
  const size = Object.keys(body).length;
  if (size === 1 && action === "claim") return { action };
  if (size === 3 && action === "ack" && typeof id === "string" && uuid.test(id) &&
      typeof claimToken === "string" && uuid.test(claimToken)) return { action, id, claimToken };
  if (size === 2 && action === "feature" && Array.isArray(ids) && ids.length <= 3 &&
      ids.every(key => typeof key === "string" && /^[a-z0-9-]{1,64}$/.test(key)) &&
      new Set(ids).size === ids.length) return { action, ids };
}

export async function achievementsRequest(request: Request, api = { session: pointSession, database }) {
  try {
    const login = await api.session(request.headers);
    if (!login || login.session.expiresAt.getTime() <= Date.now()) return json(401, { code: "LOGIN_REQUIRED" });
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    const { context, post, cursor } = access;
    if (cursor !== undefined || (post && !request.headers.has("x-wallet-scope"))) return invalid();
    const action = post ? parseAction(await jsonBody(request)) : undefined;
    if (post && !action) return invalid();
    const result = await accountAchievements(api.database(), login, action);
    return json(200, { ...context, ...result });
  } catch (error) {
    if (error instanceof AchievementError || error instanceof CollectionError) {
      if (error.code === "INVALID_REQUEST") return invalid();
      return json(error.code === "LOGIN_REQUIRED" ? 401 : 409, { code: error.code });
    }
    return json(503, { code: "ACHIEVEMENTS_UNAVAILABLE" });
  }
}
