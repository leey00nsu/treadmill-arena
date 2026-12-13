import { raceFeed } from "@/features/race-lifecycle/current.server";
import { recordViewReport } from "@/features/race-lifecycle/spectator-activity";
import { parseReport } from "@/features/race-lifecycle/viewing";
import { database, invalid, json, jsonBody, pointContext, pointSession } from "../../points";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const owner = await pointSession(request.headers);
    const access = pointContext(request, owner);
    if (access instanceof Response) return access;
    if (!owner || !request.headers.has("x-wallet-scope")) return json(403, { code: "SCOPE_REQUIRED" });
    const report = parseReport(await jsonBody(request));
    if (!report) return invalid();
    const login = { userId: owner.user.id, token: owner.session.token };
    const proof = await raceFeed.viewProof(login, report.proof);
    if (!proof) return json(403, { code: "INVALID_AUDIENCE" });
    const status = await recordViewReport(database(), login, report.raceId, proof);
    return status === 200 ? json(status, { accepted: true }) : json(status, { code: "VIEW_UNAVAILABLE" });
  } catch {
    return json(503, { code: "VIEW_UNAVAILABLE" });
  }
}
