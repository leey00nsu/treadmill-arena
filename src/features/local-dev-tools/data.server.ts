import "server-only";

import { eq, sql } from "drizzle-orm";
import { applyAchievementChange } from "@/entities/achievements/admin.server";
import { ACHIEVEMENT_VERSION, achievementById, achievements } from "@/entities/achievements/catalog.server";
import { initialAchievementProgress } from "@/entities/achievements/rules.server";
import { AdminWriteError } from "@/entities/admin/action.server";
import { inventoryCatalog, onSale } from "@/entities/collection/catalog";
import { dailyStatus } from "@/entities/wallet/day";
import type { WalletTransaction } from "@/entities/wallet/ledger";
import { achievementProgress, collectionOwnership, user } from "@/shared/db/schema";
import type { DataEdit } from "@/shared/local-dev/data";
import { editableCounter, preparedResults, prepareProgress, prepareRecord } from "./data";
import { EditError } from "./editor";

export async function grantShopItem(tx: WalletTransaction, userId: string, itemId: string,
  requestId: string, purchased: boolean, acquiredAt: Date) {
  const added = await tx.insert(collectionOwnership).values({ userId, itemId, acquiredAt }).onConflictDoNothing();
  if (!added.rowCount) throw new EditError("이미 보유한 상품입니다.");
  await tx.execute(sql`insert into devtools.prepared_items(user_id,item_id,request_id,purchased)
    values (${userId},${itemId},${requestId},${purchased})`);
}

async function editPurchase(tx: WalletTransaction, userId: string, requestId: string,
  edit: Extract<DataEdit, { itemId: string }>, now: Date) {
  const item = inventoryCatalog.find(i => i.id === edit.itemId);
  if (item?.source !== "shop") throw new EditError("상점 상품을 선택하세요.");
  if (edit.mode === "purchase") {
    if (!onSale(item, now)) throw new EditError("판매 기간이 끝났습니다.");
    return grantShopItem(tx, userId, item.id, requestId, true, now);
  }
  // Only remove a marked grant. Even an inconsistent marker must never
  // invalidate an actual receipt or let a retry charge for the item twice.
  const removed = await tx.execute(sql`
    delete from collection_ownership o using devtools.prepared_items p
    where o.user_id=${userId} and o.item_id=${item.id} and (p.user_id,p.item_id)=(o.user_id,o.item_id)
      and not exists (select 1 from point_ledger where user_id=o.user_id
        and type='COLLECTION_PURCHASE' and reference_id=o.item_id)`);
  if (!removed.rowCount) throw new EditError("준비한 상품만 회수할 수 있습니다. 실제 구매는 유지됩니다.");
  await tx.execute(sql`update collection_equipment set
    avatar=case when avatar=${item.id} then 'default' else avatar end,
    title=nullif(title,${item.id}) where user_id=${userId} and ${item.id} in (avatar,title)`);
}

async function savedProgress(tx: WalletTransaction, userId: string) {
  const [row] = await tx.select().from(achievementProgress).where(eq(achievementProgress.userId, userId));
  return row?.state ?? initialAchievementProgress();
}

// Inside the operator session, wallet lock and deduplicated command transaction.
export async function prepareData(tx: WalletTransaction, userId: string, requestId: string,
  edit: DataEdit, lastDailyClaimAt: Date | null, occurredAt: Date) {
  if (edit.mode === "preset") {
    if (edit.preset === "achievement") edit = { mode: "progress", goal: "weekly", value: 6 };
    else if (edit.preset === "ranking") edit = { mode: "record", wins: 8, losses: 2, last: "win" };
    else throw new Error("Balance preset requires wallet");
  }
  if ("itemId" in edit) return editPurchase(tx, userId, requestId, edit, occurredAt);
  if (edit.mode === "grant" || edit.mode === "revoke") {
    try {
      return await applyAchievementChange(tx, {
        actorId: userId, targetId: userId, reason: "로컬 테스트 업적 준비", requestId, occurredAt,
      }, edit.goal, edit.mode === "revoke", edit.mode === "grant");
    } catch (error) {
      if (!(error instanceof AdminWriteError)) throw error;
      throw new EditError(error.code === "PENDING_ACTIVITIES" ? "업적 처리 후 다시 시도하세요." : "업적 상태를 다시 확인하세요.");
    }
  }
  const pending = await tx.execute(sql`select 1 from achievement_activity
    where user_id=${userId} and processed_at is null limit 1`);
  if (pending.rowCount) throw new EditError("업적 처리 후 다시 시도하세요.");
  const state = await savedProgress(tx, userId);
  if (edit.mode === "progress") {
    const goal = achievementById.get(edit.goal);
    if (!goal) throw new EditError("업적을 확인하세요.");
    const completed = await tx.execute(sql`select 1 from achievement_completion
      where user_id=${userId} and achievement_id=${goal.id}`);
    if (completed.rowCount) throw new EditError("이미 달성한 업적입니다. 회수 후 다시 준비하세요.");
    const day = dailyStatus(occurredAt, lastDailyClaimAt);
    prepareProgress(state, goal, edit.value, day.date, day.claimedToday);
  } else if (edit.mode === "record") {
    const results = preparedResults(edit);
    await tx.execute(sql`delete from devtools.records where user_id=${userId}`);
    if (results) await tx.execute(sql`
      insert into devtools.records(user_id,request_id,results,after_round,prepared_at)
      select ${userId},${requestId},${results},coalesce(max(round_number),0),${occurredAt.toISOString()}
      from devtools.decisions where user_id=${userId}`);
    const { rows } = await tx.execute<{ status: "WON" | "LOST" }>(sql`
      select status from devtools.decisions where user_id=${userId} order by round_number,ordinal`);
    const record = prepareRecord(state, rows);
    await tx.update(user).set(record).where(eq(user.id, userId));
  }
  const progress = { state, version: ACHIEVEMENT_VERSION };
  await tx.insert(achievementProgress).values({ userId, ...progress })
    .onConflictDoUpdate({ target: achievementProgress.userId, set: progress });
}

export async function dataStatus(tx: WalletTransaction, userId: string, owned: string[], now: Date) {
  const { rows: [row] } = await tx.execute<{
    wins: number; losses: number; streak: number; results: string | null; completed: string[];
    purchased: string[]; prepared: string[]; free: string[]; today: boolean;
  }>(sql`select u.bet_wins as wins, u.bet_losses as losses, u.current_streak as streak, d.results,
      coalesce((u.last_daily_claim_at at time zone 'Asia/Seoul')::date =
        (${now.toISOString()}::timestamptz at time zone 'Asia/Seoul')::date,false) as today,
      array(select achievement_id from achievement_completion where user_id=u.id) as completed,
      array(select reference_id from point_ledger where user_id=u.id and type='COLLECTION_PURCHASE') as purchased,
      array(select item_id from devtools.prepared_items where user_id=u.id and purchased) as prepared,
      array(select item_id from devtools.prepared_items where user_id=u.id and not purchased) as free
    from public."user" u left join devtools.records d on d.user_id=u.id where u.id=${userId}`);
  const { values } = await savedProgress(tx, userId);
  const goals = achievements.map(goal => ({
    id: goal.id, name: goal.name, target: goal.target, enabled: row.completed.includes(goal.id),
    current: editableCounter(goal) ? values[goal.id] ?? 0 : null,
  }));
  const shop = inventoryCatalog.filter(item => item.source === "shop" && (owned.includes(item.id) || onSale(item, now)))
    .map(({ id, name }) => ({ id, name, source: row.purchased.includes(id) ? "실제 구매" :
      row.prepared.includes(id) ? "구매 준비" : row.free.includes(id) ? "무료 지급" :
      owned.includes(id) ? "기존 보유" : "미보유" }));
  const { wins, losses, streak, results, today } = row;
  return { goals, shop, wins, losses, streak, results, today };
}
