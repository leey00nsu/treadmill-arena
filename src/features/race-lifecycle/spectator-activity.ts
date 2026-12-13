import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { recordAchievementActivity } from "../../entities/achievements/store.server";
import { lockWallet, type WalletDatabase, type WalletTransaction } from "../../entities/wallet/ledger";
import {
  achievementReaction as reaction,
  bets, raceEntries, races, session, user,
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
  const [race] = await tx.select({ winner: races.winnerRacerId }).from(races).where(eq(races.id, raceId));
  if (!race.winner || !finishedAt) throw new Error("Missing official race result");
  const [bet] = await tx.select({ racerId: raceEntries.racerId }).from(bets)
    .innerJoin(raceEntries, eq(bets.entryId, raceEntries.id))
    .where(and(eq(bets.userId, userId), eq(bets.raceId, raceId), ne(bets.status, "REFUNDED")));
  await recordAchievementActivity(tx, userId, raceId, {
    type: "reaction-result", winnerRacerId: race.winner, betRacerId: bet?.racerId ?? null, reactions,
  }, finishedAt);
  // Keep the receipt key and original cooldown even after the result is consumed.
  await tx.update(reaction).set({ processedAt: sql`clock_timestamp()` }).where(pending);
}

export async function processSpectatorActivity(db: Database, stop?: AbortSignal) {
  const finished = eq(races.status, "FINISHED");
  const reactions = await db.selectDistinct({
    userId: reaction.userId, raceId: reaction.raceId, finishedAt: races.finishedAt,
  }).from(reaction).innerJoin(races, eq(reaction.raceId, races.id))
    .where(and(finished, isNull(reaction.processedAt))).limit(32);
  let failed = 0;
  for (const target of reactions) {
    if (stop?.aborted) return failed;
    try {
      await db.transaction(async tx => {
        const [locked] = await tx.select({ id: user.id }).from(user).where(eq(user.id, target.userId))
          .for("update", { skipLocked: true });
        if (locked) await resolveReactions(tx, target);
      });
    } catch {
      failed++;
    }
  }
  return failed;
}
