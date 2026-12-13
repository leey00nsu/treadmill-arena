import "server-only";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  changePoints, lockWallet, type WalletDatabase, type WalletSession, type WalletTransaction,
} from "@/entities/wallet/ledger";
import { achievementCompletion, collectionEquipment, collectionOwnership, session, user } from "@/shared/db/schema";
import { hiddenGoalByItem } from "../achievements/catalog.server";
import { recordAchievementActivity } from "../achievements/store.server";
import { extraRewards, inventoryCatalog, onSale } from "./catalog";
import type { CollectionAction, CollectionItem, CollectionState, Grade } from "./types";

type Login = WalletSession & { session: { token: string; expiresAt: Date } };

export class CollectionError extends Error {
  constructor(readonly code: "LOGIN_REQUIRED" | "INVALID_REQUEST" | "NOT_OWNED" | "NOT_FOR_SALE" | "PRICE_CHANGED") {
    super(code);
  }
}

function sessionFilter(login: Login) {
  return and(eq(session.userId, login.user.id), eq(session.token, login.session.token));
}

// Balance, ownership, appearance and login must belong to one database snapshot.
async function snapshot(db: WalletDatabase | WalletTransaction, login: Login) {
  const [row] = await db.select({
    points: user.points,
    owned: sql<string[]>`array(select item_id from ${collectionOwnership} where user_id = ${login.user.id})`,
    completed: sql<string[]>`array(select achievement_id from ${achievementCompletion} where user_id = ${login.user.id})`,
    avatar: collectionEquipment.avatar, title: collectionEquipment.title,
    expiresAt: session.expiresAt, now: sql`(select clock_timestamp())`.mapWith(collectionOwnership.acquiredAt),
  }).from(user)
    .innerJoin(session, eq(session.userId, user.id))
    .leftJoin(collectionEquipment, eq(collectionEquipment.userId, user.id))
    .where(sessionFilter(login));

  if (!row || row.now >= row.expiresAt || row.now >= login.session.expiresAt) throw new CollectionError("LOGIN_REQUIRED");
  const acquired = new Set(row.owned);
  const completed = new Set(row.completed);
  const available = (item: CollectionItem) => {
    const hidden = hiddenGoalByItem.get(item.id);
    return item.source === "free" || (acquired.has(item.id) && (!hidden || completed.has(hidden)));
  };
  const items = inventoryCatalog.filter(available);
  const extraItems = extraRewards.filter(available);
  const state: CollectionState = {
    points: row.points,
    owned: items.map(item => item.id),
    ...(extraItems.length && { extraItems }),
    equipped: {
      avatar: items.find(item => item.kind === "avatar" && item.id === row.avatar)?.id ?? "default",
      title: items.find(item => item.kind === "title" && item.id === row.title)?.id ?? null,
    },
  };
  return { state, now: row.now };
}

export async function readCollection(db: WalletDatabase | WalletTransaction, login: Login) {
  return (await snapshot(db, login)).state;
}

export async function updateCollection(
  db: WalletDatabase, login: Login, action: CollectionAction, saleClock?: () => Date,
) {
  const userId = login.user.id;
  return db.transaction(async tx => {
    await lockWallet(tx, userId);
    const { state: current, now } = await snapshot(tx, login);
    let purchase: { itemId: string; grade: Grade; at: Date } | undefined;
    let change: { avatar: string } | { title: string | null };
    if (action.action === "clearTitle") {
      change = { title: null };
    } else {
      const item = inventoryCatalog.find(i => i.id === action.itemId);
      if (!item) throw new CollectionError("INVALID_REQUEST");
      const owned = current.owned.includes(item.id);
      // An unearned hidden ID must fail exactly like an unknown one.
      if (!owned && hiddenGoalByItem.has(item.id)) throw new CollectionError("INVALID_REQUEST");
      if (action.action === "buy") {
        if (item.source !== "shop") throw new CollectionError("NOT_FOR_SALE");
        // A retry must not undo a later equip, even when the price or sale window changed.
        if (owned) return { ...current, purchased: false };
        if (!onSale(item, saleClock?.() ?? now)) throw new CollectionError("NOT_FOR_SALE");
        if (item.price !== action.expectedPrice) throw new CollectionError("PRICE_CHANGED");
        const debit = await changePoints(tx, {
          userId, type: "COLLECTION_PURCHASE", referenceId: item.id, direction: "debit", amount: item.price,
          description: (item.kind === "avatar" ? "아바타" : "칭호") + " 구매 · " + item.name,
        });
        if (!debit.applied) throw new Error("Purchase ledger entry without ownership");
        await tx.insert(collectionOwnership).values({ userId, itemId: item.id });
        purchase = { itemId: item.id, grade: item.grade, at: new Date(debit.entry.createdAt) };
      } else if (!owned) {
        throw new CollectionError("NOT_OWNED");
      }
      change = item.kind === "avatar" ? { avatar: item.id } : { title: item.id };
    }

    await tx.insert(collectionEquipment).values({ userId, ...change })
      .onConflictDoUpdate({ target: collectionEquipment.userId, set: change });

    // Let logout win while an insert is blocked, then hold the session through commit.
    const [active] = await tx.select({ expiresAt: session.expiresAt }).from(session)
      .where(sessionFilter(login)).for("share");
    if (!active) throw new CollectionError("LOGIN_REQUIRED");
    const state = await readCollection(tx, login);
    if (purchase) {
      await recordAchievementActivity(tx, userId, purchase.itemId, {
        type: "purchase", grade: purchase.grade, balanceAfter: state.points,
      }, purchase.at);
    } else if (current.equipped.avatar !== state.equipped.avatar || current.equipped.title !== state.equipped.title) {
      await recordAchievementActivity(tx, userId, randomUUID(), { type: "equipment", equipped: state.equipped });
    }
    return { ...state, purchased: action.action === "buy" };
  });
}
