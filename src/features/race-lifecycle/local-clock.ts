import { sql } from "drizzle-orm";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { readGameClock } from "../../shared/local-dev/clock-db";
import { launchId, type ToolsConfig } from "../../shared/local-dev/database";
import { DISPLAY_MS, type RaceState } from "./transition";

type Transaction = Parameters<Parameters<ReturnType<typeof createDatabaseConnection>["db"]["transaction"]>[0]>[0];

// Runtime and latest round are locked by step(). Each iteration can reach only
// the next legal transition. The settlement worker commits between iterations.
export async function advanceClock(tx: Transaction, config: ToolsConfig, race?: RaceState) {
  const launch = launchId(config);
  const { rows: [clock] } = await tx.execute<{ advancing: boolean }>(sql`
    select advancing from devtools.clock where launch=${launch} for update`);
  if (!clock) throw new Error("Race clock owner changed");
  if (!race) return;
  const terminal = race.finishedAt ?? race.cancelledAt;
  if (terminal) {
    const earliestMs = +terminal + DISPLAY_MS;
    if (!clock.advancing && (await readGameClock(tx)).gameMs < earliestMs) return "wait";
    const { rowCount } = await tx.execute(sql`select 1 from bets where race_id=${race.id} and status='PENDING' limit 1`);
    if (rowCount) return "wait";
    if (clock.advancing) return { earliestMs };
    return;
  }
  if (!clock.advancing) return;
  // The initial command moves BETTING to close. An unpublished LOCKED
  // round must still accept its publication response or expire normally.
  const target = race.status === "LOCKED" ? race.raceStartsAt : race.raceEndsAt;
  if (!target) return;
  const { realMs, gameMs } = await readGameClock(tx);
  await tx.execute(sql`update devtools.clock set real_ms=${realMs},race_ms=${Math.max(+target, gameMs)},
    version=version+1 where id=1`);
}

// Called only once a full field is available, in the insertion transaction.
// A failed insert rolls back the clock and the completion receipt together.
export async function completeMove(tx: Transaction, previousId: string, nextId: string, earliestMs: number) {
  const { rows: [move] } = await tx.execute<{ race: string; target: number | null }>(sql`
    update devtools.commands set result=(result-'pendingMove') || jsonb_build_object('nextRaceId',${nextId}::text)
      where result @> '{"pendingMove":true}'
    returning result->>'raceId' as race,(result->>'targetMs')::float8 as target`);
  // Older versions stored only the advancing bit for a single next-round step.
  if (move && move.race !== previousId) throw new Error("Clock move belongs to another race");
  const { realMs, gameMs } = await readGameClock(tx);
  const opensAt = Math.max(gameMs, move?.target ?? earliestMs);
  await tx.execute(sql`update devtools.clock set real_ms=${realMs},race_ms=${opensAt},
    advancing=false,version=version+1 where id=1`);
  return opensAt;
}

// The fixed-start publication window is also an I/O budget. In particular,
// pausing at close must not give an abandoned upload an infinite lease.
export async function publicationBudget(tx: Transaction, first: boolean, remaining: number) {
  if (first) {
    await tx.execute(sql`update devtools.clock set
      publication_deadline=clock_timestamp()+${remaining}::float8 * interval '1 millisecond' where id=1`);
    return remaining;
  }
  const { rows: [budget] } = await tx.execute<{ ms: number | null }>(sql`
    select extract(epoch from publication_deadline-clock_timestamp())::float8*1000 as ms from devtools.clock where id=1`);
  return Math.min(remaining, budget.ms ?? remaining);
}
