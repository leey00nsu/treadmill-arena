import { and, count, eq, isNull, lte, or, sql } from "drizzle-orm";
import {
  achievementActivity as activity, achievementCompletion as completion, achievementNotification,
  achievementProgress, collectionOwnership, pointLedger, user,
} from "../../shared/db/schema";
import { lockWallet, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import { ACHIEVEMENT_VERSION, hiddenGoalByItem, rewardById } from "./catalog.server";
import { advanceAchievements, initialAchievementProgress, type AchievementActivity } from "./rules.server";

// Call in the original transaction, after all its successful writes. Even when the
// caller already holds this lock, allocate the sequence only under the account lock.
export async function recordAchievementActivity(
  tx: WalletTransaction, userId: string, sourceId: string, event: AchievementActivity, occurredAt?: Date,
) {
  await lockWallet(tx, userId);
  // Freeze actual purchases here so a later purchase cannot qualify an older
  // event. A receipt only authenticates the item, never seeds a counter.
  const purchased = await tx.select({ id: collectionOwnership.itemId }).from(collectionOwnership)
    .innerJoin(pointLedger, and(
      eq(pointLedger.userId, collectionOwnership.userId), eq(pointLedger.type, "COLLECTION_PURCHASE"),
      eq(pointLedger.referenceId, collectionOwnership.itemId),
    )).where(eq(collectionOwnership.userId, userId));
  const [inserted] = await tx.insert(activity).values({
    userId, sourceId, kind: event.type, occurredAt, version: ACHIEVEMENT_VERSION,
    payload: { event, owned: purchased.map(item => item.id) },
  }).onConflictDoNothing({ target: [activity.userId, activity.kind, activity.sourceId] })
    .returning({ id: activity.id });
  if (inserted) return true;
  const [duplicate] = await tx.select({ id: activity.id }).from(activity).where(and(
    eq(activity.userId, userId), eq(activity.kind, event.type), eq(activity.sourceId, sourceId),
  ));
  if (!duplicate) throw new Error("Missing achievement activity");
  return false;
}

const freeAvatars = ["default", "avatar-cap", "avatar-hoodie", "avatar-headset"];

async function applyActivity(tx: WalletTransaction, row: typeof activity.$inferSelect) {
  const { userId, payload, occurredAt } = row;
  const version = ACHIEVEMENT_VERSION;
  const [previous] = await tx.select().from(achievementProgress).where(eq(achievementProgress.userId, userId));
  // Versions 1 and 2 lack the golden flag and counter. Their pending
  // reactions are free and the new counter starts at zero.
  // Version 3 has no marquee activities. Its missing counter also starts at zero.
  const compatible = (v: number) => v === 1 || v === 2 || v === 3 || v === version;
  if (!payload || payload.event.type !== row.kind || !compatible(row.version) ||
      (previous && (!compatible(previous.version) || BigInt(previous.state.sequence) >= row.id))) {
    throw new Error("Incompatible achievement input");
  }
  const earned = await tx.select({ id: completion.achievementId }).from(completion).where(eq(completion.userId, userId));
  const completed = new Set(earned.map(a => a.id));
  // Only purchases use the event snapshot. Prior grants can arrive later,
  // and a legacy avatar may be owned without its newly split achievement.
  const ownership = await tx.select({ id: collectionOwnership.itemId }).from(collectionOwnership)
    .where(eq(collectionOwnership.userId, userId));
  const grantedItems = ownership.flatMap(({ id }) => {
    const item = rewardById.get(id);
    const hidden = hiddenGoalByItem.get(id);
    return item && (!hidden || completed.has(hidden)) ? [item] : [];
  });
  const { progress, unlocked } = advanceAchievements(
    previous?.state ?? initialAchievementProgress(), payload.event, {
      sequence: row.id.toString(),
      completed: [...completed],
      owned: [
        ...freeAvatars.map(id => ({ id, kind: "avatar" as const })),
        ...payload.owned.map(id => ({ id, kind: id.startsWith("avatar-") ? "avatar" as const : "title" as const })),
        ...grantedItems,
      ],
    },
  );

  if (unlocked.length) {
    const fresh = await tx.insert(completion).values(unlocked.map(a => ({
      userId, achievementId: a.id, version, activityId: row.id, completedAt: occurredAt,
    }))).returning({ achievementId: completion.achievementId });
    if (fresh.length !== unlocked.length) throw new Error("Incomplete achievement insert");
    const existing = new Set(ownership.map(item => item.id));
    const rewards = unlocked.map(a => a.rewards[0].id).filter(id => !existing.has(id));
    if (rewards.length) {
      const granted = await tx.insert(collectionOwnership).values(rewards.map(itemId => ({
        userId, itemId, acquiredAt: occurredAt,
      })));
      if (granted.rowCount !== rewards.length) throw new Error("Incomplete achievement grant");
    }
    const alerts = await tx.insert(achievementNotification)
      .values(fresh.map(({ achievementId }) => ({ userId, achievementId })));
    if (alerts.rowCount !== fresh.length) throw new Error("Incomplete achievement notifications");
  }
  const saved = await tx.insert(achievementProgress).values({ userId, state: progress, version })
    .onConflictDoUpdate({ target: achievementProgress.userId, set: { state: progress, version } });
  const processed = await tx.update(activity).set({ processedAt: sql`clock_timestamp()`, payload: null, retryAt: null })
    .where(eq(activity.id, row.id));
  if (saved.rowCount !== 1 || processed.rowCount !== 1) throw new Error("Incomplete achievement progress");
}

const pending = isNull(activity.processedAt);
const due = or(isNull(activity.retryAt), lte(activity.retryAt, sql`statement_timestamp()`));

async function processOldest(tx: WalletTransaction, userId: string) {
  // Use the wallet row first, but leave busy accounts for the next pass.
  const [locked] = await tx.select({ id: user.id }).from(user).where(eq(user.id, userId))
    .for("update", { skipLocked: true });
  if (!locked) return "idle";
  const [row] = await tx.select({ activity, due: sql<boolean>`${due}` }).from(activity)
    .where(and(eq(activity.userId, userId), pending)).orderBy(activity.id).limit(1);
  if (!row?.due) return "idle";

  try {
    // Savepoint keeps the account lock through rollback and retry scheduling.
    await tx.transaction(inner => applyActivity(inner, row.activity));
    return "processed";
  } catch {
    const delaySeconds = Math.min(60, 2 ** row.activity.attempts);
    await tx.update(activity).set({
      attempts: row.activity.attempts + 1,
      retryAt: sql`clock_timestamp() + ${delaySeconds} * interval '1 second'`,
    }).where(eq(activity.id, row.activity.id));
    return "failed";
  }
}

export async function processPendingAchievements(
  db: Pick<WalletDatabase, "select" | "selectDistinctOn" | "transaction">, stop?: AbortSignal,
) {
  // Apply the retry filter only after choosing the head of each queue.
  const heads = db.selectDistinctOn([activity.userId], {
    userId: activity.userId, id: activity.id, ready: sql<boolean>`${due}`.as("ready"),
  }).from(activity).where(pending).orderBy(activity.userId, activity.id).as("heads");
  const accounts = await db.select({ userId: heads.userId }).from(heads)
    .where(eq(heads.ready, true)).orderBy(heads.id).limit(32);
  let processed = 0;
  let failed = 0;
  for (const { userId } of accounts) {
    if (stop?.aborted) break;
    try {
      for (let i = 0; i < 8 && !stop?.aborted; i++) {
        const result = await db.transaction(tx => processOldest(tx, userId));
        if (result === "failed") failed++;
        if (result !== "processed") break;
        processed++;
      }
    } catch {
      // After an uncertain commit the next pass re-reads the durable head.
      failed++;
    }
  }
  const [{ remaining }] = await db.select({ remaining: count() }).from(activity).where(pending);
  return { processed, failed, remaining };
}
