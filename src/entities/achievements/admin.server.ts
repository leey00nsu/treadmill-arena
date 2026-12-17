import "server-only";

import { and, eq, isNull } from "drizzle-orm";
import {
  achievementActivity as activity, achievementCompletion as completion, achievementFirstCompletion as first,
  achievementTransition, adminAction, user,
} from "@/shared/db/schema";
import { AdminWriteError, withAdminAction, type AdminLogin } from "../admin/action.server";
import type { AdminAchievementReceipt, AdminAchievementRequest, AdminAchievements } from "../admin/types";
import type { WalletDatabase, WalletTransaction } from "../wallet/ledger";
import { ACHIEVEMENT_VERSION, achievementById, achievements } from "./catalog.server";
import { completeAchievements, readAchievementState } from "./store.server";

export async function readAdminAchievements(db: WalletDatabase, targetId: string): Promise<AdminAchievements | null> {
  const rows = await db.select({
    id: first.achievementId, date: first.completedAt, current: completion.achievementId,
  }).from(user).leftJoin(first, eq(first.userId, user.id)).leftJoin(completion, and(
    eq(completion.userId, user.id), eq(completion.achievementId, first.achievementId),
  )).where(eq(user.id, targetId));
  if (!rows.length) return null;
  const history = new Map(rows.map(row => [row.id, row]));
  return {
    targetId,
    items: achievements.map(({ id, name, category, condition, rewards: [reward] }) => {
      const row = history.get(id);
      return {
        id, name, category, condition, rewardName: reward.name,
        enabled: !!row?.current, firstCompletedAt: row?.date?.toISOString() ?? null,
      };
    }),
  };
}

function receipt(action: typeof adminAction.$inferSelect): AdminAchievementReceipt {
  const { id, targetId, achievementId, occurredAt, beforeEnabled, afterEnabled } = action;
  if (!achievementId || beforeEnabled === null || afterEnabled === null) throw new Error("Missing achievement change");
  return { actionId: id, targetId, achievementId, occurredAt: occurredAt.toISOString(), beforeEnabled, afterEnabled };
}

export function changeAdminAchievement(db: WalletDatabase, login: AdminLogin, request: AdminAchievementRequest) {
  const { achievementId, expectedEnabled, enabled } = request;
  return withAdminAction(db, login, "ACHIEVEMENT", request, async ({ tx, previous, audit }) => {
    if (previous) {
      if (previous.achievementId !== achievementId || previous.beforeEnabled !== expectedEnabled ||
          previous.afterEnabled !== enabled) throw new AdminWriteError("KEY_CONFLICT");
      return receipt(previous);
    }
    return applyAchievementChange(tx, audit, achievementId, expectedEnabled, enabled);
  });
}

// Both callers authorize the actor and lock the target wallet before entering.
export async function applyAchievementChange(tx: WalletTransaction,
  audit: Pick<typeof adminAction.$inferSelect, "actorId" | "targetId" | "requestId" | "reason" | "occurredAt">,
  achievementId: string, expectedEnabled: boolean, enabled: boolean) {
  const userId = audit.targetId;
  const goal = achievementById.get(achievementId);
  if (!goal || expectedEnabled === enabled) throw new AdminWriteError("STALE_ACHIEVEMENT");

  // Leave earlier facts to the ordered worker, including any waiting for retry.
  const [pending] = await tx.select({ id: activity.id }).from(activity)
    .where(and(eq(activity.userId, userId), isNull(activity.processedAt))).limit(1);
  if (pending) throw new AdminWriteError("PENDING_ACTIVITIES");
  const state = await readAchievementState(tx, userId);
  if (state.completed.has(achievementId) !== expectedEnabled) throw new AdminWriteError("STALE_ACHIEVEMENT");

  const [action] = await tx.insert(adminAction).values({
    ...audit, kind: "ACHIEVEMENT", achievementId, beforeEnabled: expectedEnabled, afterEnabled: enabled,
  }).returning();
  const { id: actionId, occurredAt } = action;
  if (enabled) {
    const [source] = await tx.insert(activity).values({
      userId, kind: "admin", sourceId: actionId, version: ACHIEVEMENT_VERSION, occurredAt, processedAt: occurredAt,
    }).returning({ id: activity.id });
    await completeAchievements(tx, { id: source.id, userId, occurredAt }, [goal], state);
  } else {
    // Foreign keys clear only this completion's featured slot and notification.
    const removed = await tx.delete(completion).where(and(
      eq(completion.userId, userId), eq(completion.achievementId, achievementId),
    ));
    const recorded = await tx.insert(achievementTransition).values({ userId, achievementId, enabled, actionId, occurredAt });
    if (removed.rowCount !== 1 || recorded.rowCount !== 1) throw new Error("Incomplete achievement removal");
  }
  return receipt(action);
}
