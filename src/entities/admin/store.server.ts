import "server-only";

import { sql } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { isPublicNickname } from "@/shared/nickname/policy";
import { achievementById } from "../achievements/catalog.server";
import { publicCatalog } from "../collection/catalog";
import { during, eventPage } from "./events.server";
import { encodeCursor, type AdminQuery, type userQuery } from "./query";
import {
  eventNames, pointTypes, type AdminLog, type AdminLogs, type AdminPoints, type AdminPointType,
  type AdminTotals, type AdminTransaction, type AdminUser, type AdminUsers,
} from "./types";

type Database = Pick<ReturnType<typeof createDatabaseConnection>["db"], "transaction" | "execute">;
type Reader = Pick<Database, "execute">;
const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

export async function readAdminUsers(db: Reader, { q, userId }: NonNullable<ReturnType<typeof userQuery>>): Promise<AdminUsers> {
  const filter = userId ? sql`u.id=${userId}`
    : q ? sql`u.id=${q} or strpos(lower(p.nickname),lower(${q}))>0` : sql`true`;
  const { rows } = await db.execute<AdminUser>(sql`
    select u.id as "userId",p.nickname,u.points from "user" u left join player_profile p on p.user_id=u.id
    where ${filter} order by (u.id=${q}) desc, (lower(p.nickname)=lower(${q})) desc, p.nickname,u.id limit 21`);
  return {
    items: rows.slice(0, 20).map(row => ({ ...row, nickname: isPublicNickname(row.nickname) ? row.nickname : null })),
    hasMore: rows.length > 20,
  };
}

function logItem(row: Omit<AdminLog, "summary">): AdminLog {
  const { detail, kind } = row;
  let summary: string = eventNames[kind];
  if (kind === "POINTS") {
    const type = detail.pointType;
    if (!type || !Object.hasOwn(pointTypes, type)) throw new Error("Unclassified ledger entry");
    summary = pointTypes[type];
  }
  if (detail.itemId) {
    const item = publicCatalog.find(item => item.source === "shop" && item.id === detail.itemId);
    if (item) detail.itemName = item.name;
    else delete detail.itemId;
  }
  if (detail.achievementId) detail.achievementName = achievementById.get(detail.achievementId)?.name;
  if (detail.scheduledAt) detail.scheduledAt = new Date(detail.scheduledAt).toISOString();
  if (detail.action) detail.action.occurredAt = new Date(detail.action.occurredAt).toISOString();
  return { ...row, summary, nickname: isPublicNickname(row.nickname) ? row.nickname : null };
}

async function page(db: Reader, query: AdminQuery) {
  const { asOf, startsAt, endsBefore, limit } = query;
  const { rows } = await db.execute<Omit<AdminLog, "summary">>(eventPage(query));
  const items = rows.slice(0, limit).map(logItem);
  return { asOf, startsAt, endsBefore, items, nextCursor: rows.length > limit ? encodeCursor(query, items[limit - 1]) : null };
}

export function readAdminLogs(db: Database, query: AdminQuery): Promise<AdminLogs> {
  return db.transaction(async tx => {
    const { rows: [collection] } = await tx.execute<{ started: string }>(sql`
      select started_at as started from operation_collection where id`);
    return {
      ...await page(tx, query), collectionStartedAt: new Date(collection.started).toISOString(),
      retentionCutoff: query.retentionCutoff,
    };
  }, snapshot);
}

export class LedgerChanged extends Error {}

async function totals(db: Reader, query: AdminQuery) {
  // Keep the independent grand total in the same MVCC snapshot and range as the detail page.
  const { rows } = await db.execute<{ type: AdminPointType | null; amount: string; count: string }>(sql`
    select type, count(*)::text as count, coalesce(sum(amount),0)::text as amount from point_ledger
    where ${during(sql`created_at`, query)} group by grouping sets ((type),())`);
  // The ledger is append-only. Even a late commit with zero net effect changes this count.
  const ledgerCount = rows.find(row => row.type === null)!.count;
  if (query.ledgerCount !== undefined && query.ledgerCount !== ledgerCount) throw new LedgerChanged();
  const byType = Object.fromEntries(Object.keys(pointTypes).map(type => [type, "0"])) as AdminTotals["byType"];
  let net = "0";
  for (const { type, amount } of rows) {
    if (type === null) net = amount;
    else if (Object.hasOwn(pointTypes, type)) byType[type] = amount;
    else throw new Error("Unclassified ledger entry");
  }
  const value = (type: AdminPointType) => BigInt(byType[type]);
  const issued = value("DAILY") + value("RELIEF");
  const spent = -(value("COLLECTION_PURCHASE") + value("GOLDEN_CHEER") + value("MARQUEE_PURCHASE"));
  const bets = -value("BET"), payouts = value("PAYOUT"), refunds = value("REFUND") + value("MARQUEE_REFUND");
  const adminCredit = value("ADMIN_CREDIT"), adminDebit = -value("ADMIN_DEBIT");
  if (issued - spent - bets + payouts + refunds + adminCredit - adminDebit !== BigInt(net)) {
    throw new Error("Ledger totals disagree");
  }
  for (const type of Object.keys(pointTypes) as AdminPointType[]) {
    if (value(type) < 0) byType[type] = String(-value(type));
  }
  const totals: AdminTotals = {
    issued: String(issued), spent: String(spent), bets: String(bets), payouts: String(payouts),
    refunds: String(refunds), adminCredit: String(adminCredit), adminDebit: String(adminDebit), net, byType,
  };
  return { totals, ledgerCount };
}

function transaction(item: AdminLog): item is AdminTransaction {
  return item.kind === "POINTS" && item.category === "points" && item.ledgerId !== null && item.userId !== null;
}

export function readAdminPoints(db: Database, query: AdminQuery): Promise<AdminPoints> {
  return db.transaction(async tx => {
    const summary = await totals(tx, query);
    const result = await page(tx, { ...query, ledgerCount: summary.ledgerCount });
    if (!result.items.every(transaction)) throw new Error("Expected ledger page");
    return { ...result, items: result.items, ...summary };
  }, snapshot);
}
