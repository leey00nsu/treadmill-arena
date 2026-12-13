import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { grantRelief } from "@/entities/wallet/rewards";
import type { AudienceLogin } from "@/features/race-lifecycle/audience";
import type { BettingObserver } from "@/features/race-lifecycle/stream";
import { bets, races, session } from "@/shared/db/schema";
import { database, pointSession } from "../../points";

function spectatorPage(request: Request) {
  const { headers } = request;
  const origin = URL.parse(process.env.BETTER_AUTH_URL ?? "")?.origin;
  const referrer = URL.parse(headers.get("referer") ?? "");
  // Same-origin EventSource GETs can omit Origin. Require a same-origin referrer and
  // reject conflicting browser metadata without restricting the public feed.
  if (request.method !== "GET" || !headers.has("cookie") || headers.get("accept") !== "text/event-stream" ||
      !origin || referrer?.origin !== origin ||
      (headers.has("origin") && headers.get("origin") !== origin) ||
      (headers.has("sec-fetch-site") && headers.get("sec-fetch-site") !== "same-origin")) return;

  return referrer.pathname;
}

export function audienceLogin(request: Request, session = pointSession): AudienceLogin | undefined {
  const page = spectatorPage(request);
  if (page !== "/" && page !== "/arena") return;
  return async () => {
    const owner = await session(request.headers);
    return owner && { userId: owner.user.id, token: owner.session.token };
  };
}

export function arenaObserver(
  request: Request,
  api = { session: pointSession, database },
): BettingObserver | undefined {
  if (spectatorPage(request) !== "/arena") return;
  const { headers } = request;
  const unexpired = sql<boolean>`${session.expiresAt} > (clock_timestamp() at time zone 'UTC')`;
  return async (event, active) => {
    const owner = await api.session(headers);
    if (!owner || !active()) return;
    await api.database().transaction(async tx => {
      const granted = await grantRelief(tx, owner, event, async (tx, target) => {
        const { userId, raceId } = target;
        const [race] = await tx.select({
          id: races.id, status: races.status, bettingEndsAt: races.bettingEndsAt,
        }).from(races).where(eq(races.id, raceId)).for("update");
        if (!active() || race?.status !== "BETTING") return null;

        const [login] = await tx.select({ valid: unexpired }).from(session)
          .where(and(eq(session.userId, userId), eq(session.token, owner.session.token)))
          .for("share");
        if (!login?.valid) return null;
        const [pending] = await tx.select({ id: bets.id }).from(bets)
          .where(and(eq(bets.userId, userId), eq(bets.status, "PENDING"))).limit(1);
        return {
          race, hasUnsettledBet: !!pending,
          observer: { ...target, active: active(), authenticated: login.valid },
        };
      });
      // Discard writes if the connection ended or the locked session expired while crediting.
      if (granted) {
        const [live] = await tx.select({ valid: unexpired })
          .from(session).where(eq(session.token, owner.session.token));
        if (!active() || !live?.valid) throw new Error("Observer disconnected or expired");
      }
    });
  };
}
