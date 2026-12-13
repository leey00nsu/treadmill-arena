import { CollectionError, readCollection, updateCollection } from "@/entities/collection/store";
import type { CollectionAction } from "@/entities/collection/types";
import { lockWallet, WalletError } from "@/entities/wallet/ledger";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../points";

function parseAction(body: unknown): CollectionAction | undefined {
  if (!body || typeof body !== "object" || Array.isArray(body) || !("action" in body)) return;
  const size = Object.keys(body).length;
  if (body.action === "clearTitle" && size === 1) return { action: "clearTitle" };
  if (!("itemId" in body) || typeof body.itemId !== "string") return;
  if (body.action === "equip" && size === 2) return { action: "equip", itemId: body.itemId };
  if (body.action === "buy" && size === 3 && "expectedPrice" in body &&
      typeof body.expectedPrice === "number" && Number.isSafeInteger(body.expectedPrice) && body.expectedPrice > 0) {
    return { action: "buy", itemId: body.itemId, expectedPrice: body.expectedPrice };
  }
}

type Api = {
  session: typeof pointSession;
  database: typeof database;
  saleClock?: () => Date;
};

export async function collectionRequest(request: Request, api: Api = { session: pointSession, database }) {
  try {
    const login = await api.session(request.headers);
    if (!login || login.session.expiresAt.getTime() <= Date.now()) return json(401, { code: "LOGIN_REQUIRED" });
    const access = pointContext(request, login);
    if (access instanceof Response) return access;
    const { context, post, cursor } = access;
    if (cursor !== undefined) return invalid();
    if (!post) {
      // A recovery read must wait for any write holding the same wallet lock.
      const state = await api.database().transaction(async tx => {
        await lockWallet(tx, login.user.id);
        return readCollection(tx, login);
      });
      return json(200, { ...context, ...state });
    }
    if (!request.headers.has("x-wallet-scope")) return invalid();
    const action = parseAction(await jsonBody(request));
    if (!action) return invalid();
    const result = await updateCollection(api.database(), login, action, api.saleClock);
    return json(200, { ...context, ...result });
  } catch (error) {
    if (error instanceof CollectionError) {
      if (error.code === "INVALID_REQUEST") return invalid();
      return json(error.code === "LOGIN_REQUIRED" ? 401 : 409, { code: error.code });
    }
    if (error instanceof WalletError && error.code === "INSUFFICIENT_POINTS") return json(409, { code: error.code });
    return json(503, { code: "COLLECTION_UNAVAILABLE" });
  }
}
