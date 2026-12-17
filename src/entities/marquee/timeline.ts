// Shared by the standalone race process and the web server.
import { count, eq, sql } from "drizzle-orm";
import { marqueeOrder as orders, marqueeState as state } from "../../shared/db/schema";
import { readGameClock } from "../../shared/local-dev/clock-db";
import { MARQUEE_DURATION_MS, type PublicMarquee } from "../../shared/marquee";
import { recordAchievementActivity } from "../achievements/store.server";
import { lockWallet, type WalletDatabase, type WalletTransaction } from "../wallet/ledger";
import { estimate, sampleClock, type Pulse } from "./clock";

export type Order = typeof orders.$inferSelect;
export type Board = {
  now: number;
  realMs: number;
  clock?: PublicMarquee["clock"];
  revision: number;
  paused: boolean;
  active: Order | null;
  remainingMs: number | null;
};

async function startNext(tx: WalletTransaction, at: number) {
  const [next] = await tx.select({ id: orders.id }).from(orders)
    .where(eq(orders.status, "WAITING")).orderBy(orders.sequence).limit(1);
  if (!next) return null;
  const [started] = await tx.update(orders).set({ status: "ACTIVE", startedAt: new Date(at) })
    .where(eq(orders.id, next.id)).returning();
  if (!started) throw new Error("Missing marquee order");
  return started;
}

async function advance(tx: WalletTransaction, board: Board, elapsed: number, durationMs: number) {
  if (!board.active && !board.paused) {
    board.active = await startNext(tx, board.now);
    if (board.active) {
      board.remainingMs = MARQUEE_DURATION_MS;
      board.revision++;
    }
    return;
  }
  if (board.remainingMs === null) return;
  board.remainingMs -= elapsed;
  if (durationMs !== MARQUEE_DURATION_MS) {
    // Only the legacy active order spent this time. Its successor starts at
    // the cutover, even if the old order had already played more than 10s.
    board.remainingMs = Math.max(0, board.remainingMs - (durationMs - MARQUEE_DURATION_MS));
  }
  // Ordinary clock jumps carry overshoot through every completed slot.
  while (board.active && board.remainingMs !== null && board.remainingMs <= 0) {
    const boundary: number = board.now + board.remainingMs;
    const completedAt = new Date(boundary);
    const { userId, id } = board.active;
    const saved = await tx.update(orders).set({ status: "COMPLETED", completedAt }).where(eq(orders.id, id));
    if (saved.rowCount !== 1 || !await recordAchievementActivity(tx, userId, id, { type: "marquee" }, completedAt)) {
      throw new Error("Incomplete marquee completion");
    }
    board.active = board.paused && board.remainingMs === 0 ? null : await startNext(tx, boundary);
    board.remainingMs = board.active ? MARQUEE_DURATION_MS + board.remainingMs : null;
    board.revision++;
  }
}

export async function databaseTime(tx: WalletTransaction) {
  const { rows } = await tx.execute<{ ms: string }>(sql`select extract(epoch from clock_timestamp()) * 1000 as ms`);
  return new Date(Number(rows[0].ms));
}

type Options = { pulse?: Pulse; clock?: () => Date; owner?: string };

export function withMarquee<T>(
  db: Pick<WalletDatabase, "transaction">, options: Options, work: (tx: WalletTransaction, board: Board) => Promise<T>,
) {
  return db.transaction(async tx => {
    const [saved] = await tx.select().from(state).where(eq(state.id, 1)).for("update");
    if (!saved) throw new Error("Missing marquee state");
    const [active] = saved.remainingMs === null ? [] : await tx.select().from(orders).where(eq(orders.status, "ACTIVE"));
    if (saved.remainingMs !== null && !active) throw new Error("Missing active marquee");
    if (options.owner) {
      // A personal request may also finish another user's broadcast.
      const owners = new Set([options.owner, active?.userId ?? options.owner]);
      for (const id of [...owners].sort()) await lockWallet(tx, id);
    }
    const fixed = options.clock?.();
    const { gameMs, realMs, clock } = fixed
      ? { gameMs: +fixed, realMs: +fixed, clock: undefined } : await readGameClock(tx, { includeClock: true });
    const { now, workers, elapsed, paused, changed } = sampleClock(saved, new Date(gameMs), options.pulse, realMs);
    const converting = saved.durationMs !== MARQUEE_DURATION_MS;
    const board: Board = {
      now, realMs, clock, paused, active: active ?? null, remainingMs: saved.remainingMs,
      revision: saved.revision + Number(changed || converting),
    };
    await advance(tx, board, elapsed, saved.durationMs);
    const result = await work(tx, board);
    // A new active interval is a durable boundary, including a transition
    // confirmed by a web transaction before the next worker tick.
    const checkpoint = converting || options.pulse || board.active?.id !== active?.id;
    const updated = await tx.update(state).set({
      durationMs: MARQUEE_DURATION_MS, workers, observedAt: new Date(now), revision: board.revision,
      checkpointAt: checkpoint ? new Date(now) : saved.checkpointAt,
      remainingMs: checkpoint ? board.remainingMs : saved.remainingMs,
    }).where(eq(state.id, 1));
    if (updated.rowCount !== 1) throw new Error("Incomplete marquee checkpoint");
    return result;
  });
}

export async function publicSnapshot(tx: WalletTransaction, board: Board): Promise<PublicMarquee> {
  const { active, remainingMs, paused, revision, now } = board;
  const [{ waiting }] = await tx.select({ waiting: count() }).from(orders).where(eq(orders.status, "WAITING"));
  return {
    revision, serverTimeMs: now, ...(board.clock && { clock: board.clock }), paused, waiting, next: estimate(now, paused, remainingMs, waiting),
    active: active && remainingMs !== null ? {
      nickname: active.nickname, title: active.title, message: active.message,
      remainingMs, endsAtMs: paused ? null : now + remainingMs,
    } : null,
  };
}

export function readPublicMarquee(db: WalletDatabase, clock?: () => Date) {
  return withMarquee(db, { clock }, publicSnapshot);
}

// The arena identifies consecutive broadcasts by their original start, even after a pause.
export function readMarqueeBroadcast(db: WalletDatabase) {
  return withMarquee(db, {}, async (tx, board) => {
    const snapshot = await publicSnapshot(tx, board);
    return {
      ...snapshot,
      active: snapshot.active && { ...snapshot.active, startedAtMs: board.active?.startedAt?.getTime() },
    };
  });
}

export function tickMarquee(db: Pick<WalletDatabase, "transaction">, pulse: Pulse, clock?: () => Date) {
  return withMarquee(db, { pulse, clock }, async () => {});
}
