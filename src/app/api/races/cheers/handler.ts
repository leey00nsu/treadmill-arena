import { receiveCheer } from "@/features/race-lifecycle/current.server";
import { json, jsonBody, pointContext, pointSession } from "../../points";

export async function cheersRequest(request: Request, api = { session: pointSession, cheer: receiveCheer }) {
  try {
    const body = await jsonBody(request);
    const login = await api.session(request.headers);
    if (!login) return json(401, { code: "LOGIN_REQUIRED" });
    const access = pointContext(request, login);
    if (access instanceof Response) {
      return access.status === 409 ? json(403, { code: "SESSION_CHANGED" }) : access;
    }
    if (!request.headers.has("x-wallet-scope")) return json(403, { code: "SCOPE_REQUIRED" });
    const result = await api.cheer({ userId: access.owner.user.id, token: login.session.token }, body);
    return json(result.status, result.body);
  } catch {
    return json(503, { code: "CHEER_UNAVAILABLE" });
  }
}
