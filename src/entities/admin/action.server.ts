import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { hasAdminAccess } from "@/shared/auth/policy";
import { adminAction, session, user } from "@/shared/db/schema";
import { lockWallet, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import type { AdminRequest } from "./types";

export type AdminLogin = { user: { id: string }; session: { id: string; expiresAt: Date } };
type Action = typeof adminAction.$inferSelect;
type WriteContext = {
  tx: WalletTransaction;
  account: Awaited<ReturnType<typeof lockWallet>>;
  previous: Action | undefined;
  audit: AdminRequest & { actorId: string; occurredAt: Date };
};

export class AdminWriteError extends Error {
  constructor(readonly code: "NOT_FOUND" | "KEY_CONFLICT" | "STALE_BALANCE" |
    "STALE_ACHIEVEMENT" | "PENDING_ACTIVITIES") {
    super(code);
  }
}

export function withAdminAction<T>(
  db: WalletDatabase, login: AdminLogin, kind: Action["kind"], request: AdminRequest,
  work: (context: WriteContext) => Promise<T>,
) {
  const actorId = login.user.id;
  const { targetId, requestId, reason } = request;
  return db.transaction(async tx => {
    // The actor lock serializes a request key even across targets and action kinds.
    // Use wallet lock order for reciprocal actions and lock a self-adjustment only once.
    if (actorId < targetId) await lockWallet(tx, actorId);
    const account = await lockWallet(tx, targetId);
    if (actorId > targetId) await lockWallet(tx, actorId);

    // Recheck access after waiting for both accounts and hold the session through commit.
    const [actor] = await tx.select({
      role: user.role, email: user.email, emailVerified: user.emailVerified, expiresAt: session.expiresAt,
    }).from(user).innerJoin(session, eq(session.userId, user.id))
      .where(and(eq(user.id, actorId), eq(session.id, login.session.id))).for("share", { of: session });
    const { rows } = await tx.execute<{ now: string }>(sql`select clock_timestamp() as now`);
    const now = new Date(rows[0].now);
    if (!actor || !hasAdminAccess(actor, process.env.ADMIN_EMAILS) ||
        actor.expiresAt <= now || login.session.expiresAt <= now) throw new AdminWriteError("NOT_FOUND");

    const [previous] = await tx.select().from(adminAction).where(and(
      eq(adminAction.actorId, actorId), eq(adminAction.requestId, requestId),
    ));
    if (previous && (previous.kind !== kind || previous.targetId !== targetId || previous.reason !== reason)) {
      throw new AdminWriteError("KEY_CONFLICT");
    }
    return work({ tx, account, previous, audit: { actorId, targetId, requestId, reason, occurredAt: now } });
  });
}
