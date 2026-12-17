import { and, count, eq, isNull, lte, or, sql } from "drizzle-orm";
import {
  achievementActivity as activity, achievementCompletion as completion, achievementNotification,
  achievementFirstCompletion as first, achievementProgress, achievementTransition, collectionOwnership, pointLedger, user,
} from "../../shared/db/schema";
import { readGameClock } from "../../shared/local-dev/clock-db";
import { toolsConfig } from "../../shared/local-dev/database";
import { lockWallet, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import { ACHIEVEMENT_VERSION, hiddenGoalByItem, rewardById, type Achievement } from "./catalog.server";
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
  if (toolsConfig()) {
    const { rows } = await tx.execute<{ id: string }>(sql`
      select p.item_id as id from devtools.prepared_items p join devtools.registered a using(user_id)
      where p.user_id=${userId} and p.purchased and a.kind='operator'`);
    purchased.push(...rows);
  }
  const [inserted] = await tx.insert(activity).values({
    userId, sourceId, kind: event.type, version: ACHIEVEMENT_VERSION,
    occurredAt: occurredAt ?? new Date((await readGameClock(tx)).gameMs),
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

// Both callers hold the account lock. The current set can shrink, while the
// first date and ownership remain available for later grants and ranking.
export async function readAchievementState(tx: WalletTransaction, userId: string) {
  const history = await tx.select({
    id: first.achievementId, firstDate: first.completedAt, active: completion.achievementId,
    disabledAt: sql`case when ${completion.achievementId} is null then (
      select occurred_at from ${achievementTransition}
      where user_id = ${first.userId} and achievement_id = ${first.achievementId} and not enabled
      order by id desc limit 1
    ) end`.mapWith(achievementTransition.occurredAt),
  }).from(first).leftJoin(completion, and(
    eq(completion.userId, first.userId), eq(completion.achievementId, first.achievementId),
  )).where(eq(first.userId, userId));
  const ownership = await tx.select({ id: collectionOwnership.itemId }).from(collectionOwnership)
    .where(eq(collectionOwnership.userId, userId));
  const completed = new Set<string>();
  const disabledAt = new Map<string, Date>();
  for (const row of history) {
    if (row.active) completed.add(row.id);
    else if (row.disabledAt) disabledAt.set(row.id, row.disabledAt);
  }
  return {
    completed, disabledAt, firstDates: new Map(history.map(row => [row.id, row.firstDate])),
    owned: new Set(ownership.map(item => item.id)),
  };
}

export async function completeAchievements(
  tx: WalletTransaction, row: Pick<typeof activity.$inferSelect, "id" | "userId" | "occurredAt">,
  unlocked: Achievement[], state: Awaited<ReturnType<typeof readAchievementState>>,
) {
  const { userId, occurredAt } = row;
  // The insert trigger records the new ON transition using the source activity.
  const fresh = await tx.insert(completion).values(unlocked.map(a => ({
    userId, achievementId: a.id, version: ACHIEVEMENT_VERSION, activityId: row.id,
    completedAt: state.firstDates.get(a.id) ?? occurredAt,
  }))).returning({ achievementId: completion.achievementId });
  if (fresh.length !== unlocked.length) throw new Error("Incomplete achievement insert");
  const rewards = unlocked.map(a => a.rewards[0].id).filter(id => !state.owned.has(id));
  if (rewards.length) {
    const granted = await tx.insert(collectionOwnership).values(rewards.map(itemId => ({
      userId, itemId, acquiredAt: occurredAt,
    })));
    if (granted.rowCount !== rewards.length) throw new Error("Incomplete achievement grant");
  }
  const alerts = await tx.insert(achievementNotification)
    .values(fresh.map(({ achievementId }) => ({ userId, achievementId, createdAt: occurredAt })));
  if (alerts.rowCount !== fresh.length) throw new Error("Incomplete achievement notifications");
}

async function applyActivity(tx: WalletTransaction, row: typeof activity.$inferSelect) {
  const { userId, payload, occurredAt } = row;
  const version = ACHIEVEMENT_VERSION;
  const [previous] = await tx.select().from(achievementProgress).where(eq(achievementProgress.userId, userId));
  // Versions 1 and 2 lack the golden flag and counter. Their pending
  // reactions are free and the new counter starts at zero.
  // Version 3 has no marquee activities. Its missing counter also starts at zero.
  // Version 5 retains the same settlement timing and progress shape.
  const compatible = (v: number) => Number.isInteger(v) && v >= 1 && v <= version;
  if (!payload || payload.event.type !== row.kind || !compatible(row.version) ||
      (previous && (!compatible(previous.version) || BigInt(previous.state.sequence) >= row.id))) {
    throw new Error("Incompatible achievement input");
  }
  const state = await readAchievementState(tx, userId);
  // Only purchases use the event snapshot. Prior grants can arrive later,
  // and a legacy avatar may be owned without its newly split achievement.
  const grantedItems = [...state.owned].flatMap(id => {
    const item = rewardById.get(id);
    const hidden = hiddenGoalByItem.get(id);
    return item && (!hidden || state.firstDates.has(hidden)) ? [item] : [];
  });
  const { progress, unlocked } = advanceAchievements(
    previous?.state ?? initialAchievementProgress(), payload.event, {
      sequence: row.id.toString(), activityVersion: row.version,
      completed: [...state.completed],
      disabledAt: state.disabledAt, occurredAt,
      purchaseId: row.kind === "purchase" ? row.sourceId : undefined,
      owned: [
        ...freeAvatars.map(id => ({ id, kind: "avatar" as const })),
        ...payload.owned.map(id => ({ id, kind: id.startsWith("avatar-") ? "avatar" as const : "title" as const })),
        ...grantedItems,
      ],
    },
  );

  if (unlocked.length) await completeAchievements(tx, row, unlocked, state);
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
