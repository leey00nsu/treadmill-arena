import "server-only";

import { sql } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { retentionStatus } from "@/shared/db/schema";
import { isPublicNickname } from "@/shared/nickname/policy";
import { achievementById } from "../achievements/catalog.server";
import { publicCatalog } from "../collection/catalog";
import { during, eventPage } from "./events.server";
import { encodeCursor, type AdminQuery, type userQuery } from "./query";
import {
  eventNames, pointTypes, standardPointTypes, type AdminLog, type AdminLogs, type AdminPoints, type AdminPointType,
  type AdminRetention, type AdminTotals, type AdminTransaction, type AdminUser, type AdminUsers,
} from "./types";

type Connection = ReturnType<typeof createDatabaseConnection>["db"];
type Database = Pick<Connection, "transaction" | "execute">;
type Reader = Pick<Database, "execute">;
const snapshot = { isolationLevel: "repeatable read", accessMode: "read only" } as const;

// The runner owns measurement. Project only known counters from its untyped JSONB boundary.
function count(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid retention counter");
  return value;
}

export async function readAdminRetention(db: Pick<Connection, "select">): Promise<AdminRetention> {
  const rows = await db.select({
    job: retentionStatus.job, attemptedAt: retentionStatus.attemptedAt,
    succeededAt: retentionStatus.succeededAt, failedAt: retentionStatus.failedAt,
    processed: retentionStatus.processed, failures: retentionStatus.failures,
    measuredAt: retentionStatus.measuredAt, metrics: retentionStatus.metrics,
    stale: sql<boolean>`${retentionStatus.measuredAt} <= now() - interval '5 minutes'`,
  }).from(retentionStatus);
  const result: AdminRetention = { races: null, replays: null };
  for (const row of rows) {
    const { job, measuredAt, stale, metrics: m, processed, failures } = row;
    const run = {
      attemptedAt: row.attemptedAt.toISOString(), succeededAt: row.succeededAt?.toISOString() ?? null,
      failedAt: row.failedAt?.toISOString() ?? null, processed, failures,
    };
    if (!measuredAt) {
      result[job] = { ...run, measurement: null };
      continue;
    }
    if (!m) throw new Error("Missing retention metrics");
    const stamp = { measuredAt: measuredAt.toISOString(), stale };
    if (job === "races" && "databaseBytes" in m) {
      const { latest, active, recent, unsettled, activity, reaction, allOut, invalid } = m.protected;
      const metrics = {
        databaseBytes: count(m.databaseBytes), raceBytes: count(m.raceBytes), eligible: count(m.eligible),
        achievementEligible: count(m.achievementEligible), achievementPending: count(m.achievementPending),
        achievementRecent: count(m.achievementRecent), achievementEvidence: count(m.achievementEvidence),
        protected: {
          latest: count(latest), active: count(active), recent: count(recent), unsettled: count(unsettled),
          activity: count(activity), reaction: count(reaction), allOut: count(allOut), invalid: count(invalid),
        },
      };
      result.races = { ...run, measurement: { ...stamp, metrics } };
    } else if (job === "replays" && "bytes" in m) {
      const { reference, recent, unsafe } = m.protected;
      const metrics = {
        bytes: count(m.bytes), eligible: count(m.eligible),
        protected: { reference: count(reference), recent: count(recent), unsafe: count(unsafe) },
      };
      result.replays = { ...run, measurement: { ...stamp, metrics } };
    } else throw new Error("Unexpected retention metrics");
  }
  return result;
}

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

function classifyPointType(type: string): AdminPointType {
  return Object.hasOwn(pointTypes, type) ? type as AdminPointType : "UNKNOWN";
}

type EventRow = Omit<AdminLog, "summary" | "detail"> & {
  detail: Omit<AdminLog["detail"], "pointType"> & { pointType?: string };
};

function logItem({ detail: { pointType, ...fields }, ...row }: EventRow): AdminLog {
  const detail: AdminLog["detail"] = fields;
  let summary: string = eventNames[row.kind];
  if (row.kind === "POINTS") {
    const type = classifyPointType(pointType ?? "");
    detail.pointType = type;
    summary = pointTypes[type];
    // Only display short symbolic codes, never arbitrary ledger text.
    if (type === "UNKNOWN" && pointType && /^[A-Z][A-Z0-9_]{0,39}$/.test(pointType)) {
      summary += ` (${pointType})`;
    }
  }
  if (detail.itemId) {
    const item = publicCatalog.find(item => item.source === "shop" && item.id === detail.itemId);
    if (item) detail.itemName = item.name;
    else delete detail.itemId;
  }
  if (detail.achievementId) detail.achievementName = achievementById.get(detail.achievementId)?.name;
  if (detail.scheduledAt) detail.scheduledAt = new Date(detail.scheduledAt).toISOString();
  if (detail.action) detail.action.occurredAt = new Date(detail.action.occurredAt).toISOString();
  return { ...row, detail, summary, nickname: isPublicNickname(row.nickname) ? row.nickname : null };
}

async function page(db: Reader, query: AdminQuery) {
  const { asOf, startsAt, endsBefore, limit } = query;
  const { rows } = await db.execute<EventRow>(eventPage(query));
  const items = rows.slice(0, limit).map(logItem);
  return { asOf, startsAt, endsBefore, items, nextCursor: rows.length > limit ? encodeCursor(query, items[limit - 1]) : null };
}

export function readAdminLogs(db: Database, query: AdminQuery): Promise<AdminLogs> {
  return db.transaction(async tx => {
    const { rows: [collection] } = await tx.execute<{ started: string }>(sql`
      select started_at as started from operation_collection where id`);
    return {
      ...await page(tx, query), collectionStartedAt: new Date(collection.started).toISOString(),
      retentionCutoff: query.retentionCutoff, real: query.real,
    };
  }, snapshot);
}

export class LedgerChanged extends Error {}

async function totals(db: Reader, query: AdminQuery) {
  // Keep the independent grand total in the same MVCC snapshot and range as the detail page.
  const { rows } = await db.execute<{ type: string | null; amount: string; count: string }>(sql`
    select type, count(*)::text as count, coalesce(sum(amount),0)::text as amount from point_ledger
    where ${during(sql`created_at`, query)} group by grouping sets ((type),())`);
  // The ledger is append-only. Even a late commit with zero net effect changes this count.
  const ledgerCount = rows.find(row => row.type === null)!.count;
  if (query.ledgerCount !== undefined && query.ledgerCount !== ledgerCount) throw new LedgerChanged();
  const byType = Object.fromEntries(Object.keys(standardPointTypes).map(type => [type, "0"])) as AdminTotals["byType"];
  const value = (type: AdminPointType) => BigInt(byType[type] ?? "0");
  let net = "0";
  for (const { type, amount } of rows) {
    if (type === null) net = amount;
    else {
      const bucket = classifyPointType(type);
      byType[bucket] = String(value(bucket) + BigInt(amount));
    }
  }
  const issued = value("DAILY") + value("RELIEF");
  const spent = -(value("COLLECTION_PURCHASE") + value("GOLDEN_CHEER") + value("MARQUEE_PURCHASE"));
  const bets = -value("BET"), payouts = value("PAYOUT");
  const refunds = value("REFUND") + value("MARQUEE_REFUND") + value("LOCAL_GOLDEN_REFUND");
  const adjustments = value("LOCAL_ADJUSTMENT"), unknown = value("UNKNOWN");
  const adminCredit = value("ADMIN_CREDIT"), adminDebit = -value("ADMIN_DEBIT");
  if (issued - spent - bets + payouts + refunds + adminCredit - adminDebit + adjustments + unknown !== BigInt(net)) {
    throw new Error("Ledger totals disagree");
  }
  for (const type of Object.keys(standardPointTypes) as AdminPointType[]) {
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
