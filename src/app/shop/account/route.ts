import { getAuthenticatedSession } from "@/shared/auth/access";
import { invalid, json, pointContext } from "../../api/points";

// Keep the static shop independent of betting history and keep the private
// account-menu identity out of both the public appearance and the catalog.
export async function GET(request: Request) {
  if (!request.headers.has("x-wallet-scope")) return invalid();
  try {
    const login = await getAuthenticatedSession(request.headers);
    if (!login || login.session.expiresAt.getTime() <= Date.now()) return json(401, { code: "LOGIN_REQUIRED" });
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    if (access.cursor !== undefined) return invalid();
    const { name, image } = login.user;
    return json(200, { ...access.context, name, image });
  } catch {
    return json(503, { code: "ACCOUNT_UNAVAILABLE" });
  }
}
