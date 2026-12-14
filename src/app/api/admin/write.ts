import { AdminWriteError, type AdminLogin } from "@/entities/admin/action.server";
import type { AdminRequest } from "@/entities/admin/types";
import { WalletError, type WalletDatabase } from "@/entities/wallet/ledger";
import { getAdminSession } from "@/shared/auth/access";
import { database, invalid, json, jsonBody, pointContext } from "../points";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function adminWrite<T extends object>(
  request: Request,
  parse: (fields: Record<string, unknown>) => T | undefined,
  write: (db: WalletDatabase, login: AdminLogin, input: AdminRequest & T) => Promise<unknown>,
) {
  try {
    const login = await getAdminSession(request.headers);
    if (!login) return json(404, { code: "NOT_FOUND" });
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    if (!access.post) return invalid();
    const body: unknown = await jsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) return invalid();
    const { requestId, targetId, reason, ...fields } = body as Record<string, unknown>;
    if (typeof requestId !== "string" || !uuid.test(requestId) ||
        typeof targetId !== "string" || !targetId.trim() || targetId.length > 128 || targetId.includes("\0") ||
        typeof reason !== "string" || !reason.trim() || reason.includes("\0")) return invalid();
    const change = parse(fields);
    if (!change) return invalid();
    return json(200, await write(database(), login, {
      ...change, requestId: requestId.toLowerCase(), targetId, reason: reason.trim(),
    }));
  } catch (error) {
    if (error instanceof AdminWriteError) return json(error.code === "NOT_FOUND" ? 404 : 409, { code: error.code });
    if (error instanceof WalletError) {
      if (error.code === "INVALID_CHANGE") return invalid();
      return json(409, { code: error.code });
    }
    return json(503, { code: "ADMIN_UNAVAILABLE" });
  }
}
