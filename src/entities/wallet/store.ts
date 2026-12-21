import "server-only";

import { and, desc, eq, lt, sql } from "drizzle-orm";
import { betReceipts, bets, pointLedger, races, user } from "@/shared/db/schema";
import { raceTimestamp } from "@/shared/local-dev/clock-db";
import { toolsConfig } from "@/shared/local-dev/database";
import { dailyStatus } from "./day";
import { entryFields, serializeEntry, WalletError, type WalletDatabase, type WalletSession } from "./ledger";

export {
  changePoints, lockWallet, signedAmount, WalletError,
  type PointChange, type WalletDatabase, type WalletSession, type WalletTransaction,
} from "./ledger";

export const HISTORY_PAGE_SIZE = 10;

export function parseWalletCursor(cursor: string) {
  if (!/^[1-9][0-9]{0,18}$/.test(cursor) || BigInt(cursor) > BigInt("9223372036854775807")) {
    throw new WalletError("INVALID_CURSOR");
  }
  return BigInt(cursor);
}

// Use the authenticated session only. The join keeps balance and history on one MVCC snapshot.
export async function readWallet(db: WalletDatabase, session: WalletSession, cursor?: string) {
  const before = cursor === undefined ? undefined : parseWalletCursor(cursor);
  const rows = await db.select({
    // The uncorrelated subquery samples the DB clock once for the whole page.
    now: sql`(select ${raceTimestamp("statement_timestamp()")})`.mapWith(pointLedger.createdAt),
    clock: toolsConfig() ? sql<{ sampleMs: number; rate: number }>`(select json_build_object(
      'sampleMs', floor(extract(epoch from statement_timestamp()) * 1000), 'rate', rate
    ) from devtools.clock where id=1)` : sql<null>`null`,
    points: user.points, lastDailyClaimAt: user.lastDailyClaimAt, entry: entryFields,
    roundDate: races.roundDate, dailyRoundNumber: races.dailyRoundNumber,
  }).from(user).leftJoin(pointLedger, and(
    eq(pointLedger.userId, user.id), before === undefined ? undefined : lt(pointLedger.id, before),
  )).leftJoin(betReceipts, and(
    eq(pointLedger.type, "BET"), eq(betReceipts.userId, pointLedger.userId),
    sql`${betReceipts.requestId}::text = ${pointLedger.referenceId}`,
  )).leftJoin(bets, and(
    sql`${pointLedger.type} in ('PAYOUT','REFUND')`, eq(bets.userId, pointLedger.userId),
    sql`${bets.id}::text = ${pointLedger.referenceId}`,
  )).leftJoin(races, sql`${races.id} = coalesce(${betReceipts.raceId}, ${bets.raceId})`)
    .where(eq(user.id, session.user.id)).orderBy(desc(pointLedger.id)).limit(HISTORY_PAGE_SIZE + 1);

  if (!rows.length) throw new WalletError("ACCOUNT_MISSING");
  const entries = rows.slice(0, HISTORY_PAGE_SIZE).flatMap(({ entry, roundDate, dailyRoundNumber }) =>
    entry ? [{
      ...serializeEntry(entry),
      ...(roundDate !== null && dailyRoundNumber !== null && { roundDate, dailyRoundNumber }),
    }] : []);
  return {
    ...dailyStatus(rows[0].now, rows[0].lastDailyClaimAt),
    ...(rows[0].clock && { clock: rows[0].clock }),
    points: rows[0].points,
    lastDailyClaimAt: rows[0].lastDailyClaimAt,
    entries,
    nextCursor: rows.length > HISTORY_PAGE_SIZE ? entries[HISTORY_PAGE_SIZE - 1].id : null,
  };
}
