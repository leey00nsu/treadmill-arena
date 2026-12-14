import "server-only";

import { randomUUID } from "node:crypto";
import { and, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import {
  achievementCompletion as completion, achievementFeatured as featured, achievementNotification as alerts,
  achievementProgress, session, user,
} from "@/shared/db/schema";
import { inventoryCatalog } from "../collection/catalog";
import { readCollection } from "../collection/store";
import { lockWallet, type WalletDatabase, type WalletSession, type WalletTransaction } from "../wallet/ledger";
import { achievementById, visibleAchievements } from "./catalog.server";
import type { AchievementAction, AchievementItem, AchievementList } from "./types";

type Login = WalletSession & { session: { token: string; expiresAt: Date } };

export class AchievementError extends Error {
  constructor(readonly code: "LOGIN_REQUIRED" | "INVALID_REQUEST" | "CLAIM_CHANGED") {
    super(code);
  }
}

async function readList(tx: WalletTransaction, login: Login) {
  const userId = login.user.id;
  // Order this snapshot with both the award worker and featured replacements.
  const [wallet] = await tx.select({ points: user.points }).from(user).where(eq(user.id, userId)).for("share");
  const [progress] = await tx.select().from(achievementProgress).where(eq(achievementProgress.userId, userId));
  const values: Record<string, number> = { ...progress?.state.values };
  // Older snapshots have the shared counters but no separate goal keys.
  // Project those counters for display only. Reads never create completions.
  if (progress) {
    const { betWins, currentStreak } = progress.state.record;
    values["win-collector"] ??= betWins;
    values["burning-dice"] ??= Math.max(0, currentStreak);
    values["golden-dice"] ??= Math.max(0, currentStreak);
    values["broken-wallet"] ??= Math.max(0, -currentStreak);
    values["big-voice"] ??= values["cheer-captain"] ?? 0;
    values.megaphone ??= values["cheer-captain"] ?? 0;
    values["view-rookie"] ??= values.witness ?? 0;
    values.ghost ??= values.witness ?? 0;
  }
  // The live balance includes pending stakes even before settlement.
  values.saver = values.bank = values["golden-pig"] = wallet.points;
  if (values.bankruptcy) values.phoenix = values["pixel-phoenix"] = wallet.points;
  // A manual grant can change inventory without advancing activity counters.
  const { owned } = await readCollection(tx, login);
  const avatars = inventoryCatalog.filter(item => item.kind === "avatar" && owned.includes(item.id)).length;
  values.collector = avatars;
  values.fashionista = owned.length - avatars;
  const slots = await tx.select({ id: featured.achievementId }).from(featured)
    .where(eq(featured.userId, userId)).orderBy(featured.slot);
  // One row per account and achievement. Numerator and denominator share a statement snapshot.
  const rows = await tx.select({
    id: completion.achievementId,
    earned: count(),
    accounts: sql<number>`(select count(*) from ${user})`.mapWith(Number),
    ownDate: sql`max(${completion.completedAt}) filter (where ${completion.userId} = ${userId})`
      .mapWith(completion.completedAt),
  }).from(completion).groupBy(completion.achievementId);
  const stats = new Map(rows.map(row => [row.id, row]));
  const completed = new Set(rows.filter(row => row.ownDate).map(row => row.id));
  values.arcade = completed.size - Number(completed.has("arcade"));
  const categories = {} as AchievementList["categories"];
  const overall = { completed: 0, total: 0 };
  const items = visibleAchievements(completed).map((goal): AchievementItem => {
    const summary = categories[goal.category] ??= { completed: 0, total: 0 };
    summary.total++;
    overall.total++;
    if ("locked" in goal) return goal;
    const row = stats.get(goal.id);
    if (row?.ownDate) {
      summary.completed++;
      overall.completed++;
    }
    return {
      ...goal, current: row?.ownDate ? goal.target : values[goal.id] ?? 0,
      completedAt: row?.ownDate?.toISOString() ?? null,
      earnedPercent: row?.accounts ? row.earned * 100 / row.accounts : 0,
    };
  });
  return { items, categories, overall, featured: slots.map(slot => slot.id).filter(id => achievementById.has(id)) };
}

async function replaceFeatured(tx: WalletTransaction, userId: string, ids: string[]) {
  await lockWallet(tx, userId);
  if (ids.length) {
    const owned = await tx.select({ id: completion.achievementId }).from(completion)
      .where(and(eq(completion.userId, userId), inArray(completion.achievementId, ids)));
    if (owned.length !== ids.length || owned.some(row => !achievementById.has(row.id))) {
      throw new AchievementError("INVALID_REQUEST");
    }
  }
  await tx.delete(featured).where(eq(featured.userId, userId));
  if (ids.length) {
    await tx.insert(featured).values(ids.map((achievementId, i) => ({ userId, slot: i + 1, achievementId })));
  }
  return { featured: ids };
}

async function claim(tx: WalletTransaction, userId: string) {
  // Lock the oldest unacknowledged row, including a live claim. A second tab
  // must not skip ahead, and an abandoned claim is eligible again after 30s.
  const [head] = await tx.select({ id: alerts.id }).from(alerts)
    .where(and(eq(alerts.userId, userId), isNull(alerts.acknowledgedAt)))
    .orderBy(alerts.createdAt, alerts.id).limit(1).for("update");
  if (!head) return { notification: null };
  const claimToken = randomUUID();
  const [row] = await tx.update(alerts).set({ claimToken, claimedAt: sql`clock_timestamp()` })
    .where(and(eq(alerts.userId, userId), eq(alerts.id, head.id),
      or(isNull(alerts.claimedAt), sql`${alerts.claimedAt} <= clock_timestamp() - interval '30 seconds'`)))
    .returning({ achievementId: alerts.achievementId, claimedAt: alerts.claimedAt });
  if (!row?.claimedAt) return { notification: null };
  const achievement = achievementById.get(row.achievementId);
  if (!achievement) throw new Error("Unknown achievement notification");
  const claimExpiresAt = new Date(row.claimedAt.getTime() + 30_000).toISOString();
  return { notification: { id: head.id, claimToken, claimExpiresAt, achievement } };
}

async function acknowledge(tx: WalletTransaction, userId: string, id: string, token: string) {
  // Safe to repeat after losing the response. Reclaimed rows have a different token.
  const result = await tx.update(alerts)
    .set({ acknowledgedAt: sql`coalesce(${alerts.acknowledgedAt}, clock_timestamp())` })
    .where(and(eq(alerts.userId, userId), eq(alerts.id, id), eq(alerts.claimToken, token)));
  if (!result.rowCount) throw new AchievementError("CLAIM_CHANGED");
  return { acknowledged: true };
}

export function accountAchievements(db: WalletDatabase, login: Login, action?: AchievementAction) {
  const userId = login.user.id;
  return db.transaction(async tx => {
    let result;
    switch (action?.action) {
      case "claim": result = await claim(tx, userId); break;
      case "ack": result = await acknowledge(tx, userId, action.id, action.claimToken); break;
      case "feature": result = await replaceFeatured(tx, userId, action.ids); break;
      default: result = await readList(tx, login);
    }
    // Revocation during a blocked write must roll back even a successful claim.
    const [active] = await tx.select({ expiresAt: session.expiresAt }).from(session)
      .where(and(eq(session.userId, userId), eq(session.token, login.session.token))).for("share");
    const now = Date.now();
    if (!active || active.expiresAt.getTime() <= now || login.session.expiresAt.getTime() <= now) {
      throw new AchievementError("LOGIN_REQUIRED");
    }
    return result;
  });
}
