import { readAdminAchievements } from "@/entities/achievements/admin.server";
import { adminQuery, userQuery } from "@/entities/admin/query";
import { LedgerChanged, readAdminLogs, readAdminPoints, readAdminRetention, readAdminUsers } from "@/entities/admin/store.server";
import type { AdminOverview } from "@/entities/admin/types";
import { seats } from "@/features/arena-playback/seating";
import { raceFeed } from "@/features/race-lifecycle/current.server";
import { readGameClock } from "@/shared/local-dev/clock-db";
import { getAdminSession } from "@/shared/auth/access";
import { database, invalid, json } from "../points";

export async function adminRead(request: Request, view: "overview" | "retention" | "users" | "points" | "logs" | "achievements") {
  try {
    if (!await getAdminSession(request.headers)) return json(404, { code: "NOT_FOUND" });
    const params = new URL(request.url).searchParams;
    if (view === "retention") {
      return params.size ? invalid() : json(200, await readAdminRetention(database()));
    }
    if (view === "overview") {
      if (params.size) return invalid();
      const live = await raceFeed.overview(seats.length);
      return json(200, live satisfies AdminOverview);
    }
    if (view === "achievements") {
      const userId = userQuery(params)?.userId;
      if (!userId) return invalid();
      const list = await readAdminAchievements(database(), userId);
      return list ? json(200, list) : json(409, { code: "ACCOUNT_MISSING" });
    }
    if (view === "users") {
      const query = userQuery(params);
      return query ? json(200, await readAdminUsers(database(), query)) : invalid();
    }
    const db = database();
    const { gameMs, realMs } = await readGameClock(db);
    const query = adminQuery(view, params, gameMs, realMs);
    if (!query) return invalid();
    return json(200, view === "points" ? await readAdminPoints(db, query) : await readAdminLogs(db, query));
  } catch (error) {
    if (error instanceof LedgerChanged) return json(409, { code: "LEDGER_CHANGED" });
    return json(503, { code: "ADMIN_UNAVAILABLE" });
  }
}
