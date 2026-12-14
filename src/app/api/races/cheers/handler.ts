import { parseCheerStatus } from "@/features/race-lifecycle/cheers";
import { readCheerStatus, receiveCheer } from "@/features/race-lifecycle/current.server";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../../points";

async function cheerLogin(request: Request, session: typeof pointSession) {
  const login = await session(request.headers);
  if (!login) return json(401, { code: "LOGIN_REQUIRED" });
  const access = pointContext(request, login);
  if (access instanceof Response) {
    return access.status === 409 ? json(403, { code: "SESSION_CHANGED" }) : access;
  }
  if (!request.headers.has("x-wallet-scope")) return json(403, { code: "SCOPE_REQUIRED" });
  return { userId: access.owner.user.id, token: login.session.token, scope: access.context.scope };
}

export async function cheersRequest(request: Request, api = { session: pointSession, cheer: receiveCheer }) {
  try {
    const body = await jsonBody(request);
    const login = await cheerLogin(request, api.session);
    if (login instanceof Response) return login;
    const result = await api.cheer(login, body);
    return json(result.status, result.body);
  } catch {
    return json(503, { code: "CHEER_UNAVAILABLE" });
  }
}

export async function cheerStatusRequest(request: Request, api = { session: pointSession, database }) {
  try {
    const body = parseCheerStatus(await jsonBody(request));
    const login = await cheerLogin(request, api.session);
    if (login instanceof Response) return login;
    if (!body) return invalid();
    if (body.scope !== login.scope) return json(403, { code: "SESSION_CHANGED" });
    const status = await readCheerStatus(api.database(), login, body);
    return status ? json(200, status) : json(401, { code: "LOGIN_REQUIRED" });
  } catch {
    return json(503, { code: "CHEER_UNAVAILABLE" });
  }
}
