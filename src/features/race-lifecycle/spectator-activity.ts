import { and, eq, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ALL_OUT_AWARD_VERSION } from "../../entities/achievements/catalog.server";
import { recordAchievementActivity } from "../../entities/achievements/store.server";
import { lockWallet, type WalletDatabase, type WalletTransaction } from "../../entities/wallet/ledger";
import {
  achievementActivity as activity, achievementReaction as reaction,
  betReceipts, bets, pointLedger, raceEntries, races, session, user,
} from "../../shared/db/schema";

type Login = { userId: string; token: string };
type Database = Pick<WalletDatabase, "selectDistinct" | "transaction">;

export async function recordViewReport(
  db: Pick<Database, "transaction">, login: Login, raceId: string, proof: { closedAt?: number },
) {
  const { userId, token } = login;
  return db.transaction(async tx => {
    await lockWallet(tx, userId);
    const [race] = await tx.select({
      id: races.id, status: races.status, start: races.raceStartsAt, end: races.raceEndsAt,
    }).from(races).where(eq(races.id, raceId));
    // The public feed follows the published schedule even before the runner
    // changes LOCKED to RACING. Unpublished rounds have no start or end.
    if (!race?.start || !race.end || (race.status !== "RACING" && race.status !== "LOCKED")) return 409;
    const [loginRow] = await tx.select({ expiresAt: session.expiresAt }).from(session)
      .where(and(eq(session.userId, userId), eq(session.token, token))).for("share");
    const { rows: [clock] } = await tx.execute<{ now: number }>(sql`select floor(extract(epoch from clock_timestamp()) * 1000)::float8 as now`);
    if (!loginRow || loginRow.expiresAt.getTime() <= clock.now) return 401;
    const start = race.start.getTime();
    if (clock.now < start || clock.now >= race.end.getTime() ||
        (proof.closedAt !== undefined && proof.closedAt < start)) return 409;
    await recordAchievementActivity(tx, userId, race.id, { type: "view" }, new Date(clock.now));
    return 200;
  });
}

type Target = { userId: string; raceId: string; finishedAt: Date | null };

async function resolveReactions(tx: WalletTransaction, { userId, raceId, finishedAt }: Target) {
  const pending = and(eq(reaction.userId, userId), eq(reaction.raceId, raceId), isNull(reaction.processedAt));
  const reactions = await tx.select({
    racerId: reaction.racerId, kind: reaction.kind, viewingMs: reaction.viewingMs,
    eliminatedAtMs: raceEntries.eliminatedAtMs,
  }).from(reaction).innerJoin(raceEntries, and(
    eq(reaction.raceId, raceEntries.raceId), eq(reaction.racerId, raceEntries.racerId),
  )).where(pending);
  if (!reactions.length) return;
  const [race] = await tx.select({ winner: races.winnerRacerId, reason: races.resultReason }).from(races).where(eq(races.id, raceId));
  if ((!race.winner && race.reason !== "ALL_OUT") || !finishedAt) throw new Error("Missing official race result");
  const [bet] = race.reason === "ALL_OUT" ? [] : await tx.select({ racerId: raceEntries.racerId }).from(bets)
    .innerJoin(raceEntries, eq(bets.entryId, raceEntries.id))
    .where(and(eq(bets.userId, userId), eq(bets.raceId, raceId), ne(bets.status, "REFUNDED")));
  await recordAchievementActivity(tx, userId, raceId, {
    type: "reaction-result", winnerRacerId: race.winner, betRacerId: bet?.racerId ?? null, reactions,
  }, finishedAt);
  // Keep the receipt key and original cooldown even after the result is consumed.
  await tx.update(reaction).set({ processedAt: sql`clock_timestamp()` }).where(pending);
}

// Match the durable source keys, never the disposable payload or precomputed
// eliminations. Either side can commit first. The unique activity key also
// survives an administrator disabling an award, unlike the completion row.
async function pendingAllOutResults(db: Database) {
  const recorded = alias(activity, "recorded");
  const confirmed = and(eq(races.status, "FINISHED"), eq(races.resultReason, "ALL_OUT"),
    lte(races.finishedAt, sql`statement_timestamp()`));
  const sameSource = (kind: "all-out-view" | "all-out-refund") => and(
    eq(recorded.userId, activity.userId), eq(recorded.kind, kind), eq(recorded.sourceId, activity.sourceId),
  );
  const views = await db.selectDistinct({
    userId: activity.userId, sourceId: activity.sourceId, at: races.finishedAt,
  }).from(races).innerJoin(activity, and(eq(activity.kind, "view"), eq(activity.sourceId, sql`${races.id}::text`)))
    .leftJoin(recorded, sameSource("all-out-view")).where(and(confirmed, isNull(recorded.id)))
    .orderBy(races.finishedAt, activity.userId).limit(32);

  // V5 could already have discarded the payload. Route all pre-V6 rows
  // (including pending ones) through this single, receipt-backed path.
  const refunds = await db.selectDistinct({
    userId: activity.userId, sourceId: activity.sourceId, at: activity.occurredAt,
    allIn: sql<boolean>`exists (select 1 from ${betReceipts} where ${betReceipts.userId} = ${bets.userId}
      and ${betReceipts.raceId} = ${bets.raceId} and ${betReceipts.allIn})`,
  }).from(races).innerJoin(bets, and(eq(bets.raceId, races.id), eq(bets.status, "REFUNDED")))
    .innerJoin(activity, and(eq(activity.userId, bets.userId), eq(activity.kind, "refund"),
      eq(activity.sourceId, sql`${bets.id}::text`), lt(activity.version, ALL_OUT_AWARD_VERSION)))
    .innerJoin(pointLedger, and(eq(pointLedger.userId, bets.userId), eq(pointLedger.type, "REFUND"),
      eq(pointLedger.referenceId, activity.sourceId), eq(pointLedger.amount, bets.amount)))
    .leftJoin(recorded, sameSource("all-out-refund")).where(and(confirmed, isNull(recorded.id)))
    .orderBy(activity.occurredAt, activity.userId).limit(32);
  return [
    ...views.map(view => ({ ...view, event: { type: "all-out-view" } as const })),
    ...refunds.map(refund => ({ ...refund, event: { type: "all-out-refund", allIn: refund.allIn } as const })),
  ];
}

export async function processSpectatorActivity(db: Database, stop?: AbortSignal) {
  const finished = eq(races.status, "FINISHED");
  const reactions = await db.selectDistinct({
    userId: reaction.userId, raceId: reaction.raceId, finishedAt: races.finishedAt,
  }).from(reaction).innerJoin(races, eq(reaction.raceId, races.id))
    .where(and(finished, isNull(reaction.processedAt))).limit(32);
  const results = await pendingAllOutResults(db);
  let failed = 0;
  for (const target of [...reactions, ...results]) {
    if (stop?.aborted) return failed;
    try {
      await db.transaction(async tx => {
        const [locked] = await tx.select({ id: user.id }).from(user).where(eq(user.id, target.userId))
          .for("update", { skipLocked: true });
        if (!locked) return;
        if ("raceId" in target) return resolveReactions(tx, target);
        if (!target.at) throw new Error("Missing official result time");
        await recordAchievementActivity(tx, target.userId, target.sourceId, target.event, target.at);
      });
    } catch {
      failed++;
    }
  }
  return failed;
}
