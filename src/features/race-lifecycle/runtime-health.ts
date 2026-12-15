import { sessionHeld } from "./runtime-owner";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { tickMarquee } from "../../entities/marquee/timeline";
import { getBaseRacerSeedRows } from "../../entities/racer/base-racers";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { bets, marqueeState, raceEntries, racers, races, runtimeSignal } from "../../shared/db/schema";
import {
  lockRuntime, publicPending, runtimeClock, signalsReady, SIGNAL_TTL_MS, type RuntimeSignal, type RuntimeState,
} from "./runtime";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Instance = Pick<RuntimeSignal, "instanceId" | "role" | "version"> & { session: number };

const baseIds = getBaseRacerSeedRows().map(r => r.id);
export async function seeded(tx: Transaction) {
  // Verify the scheduler, entry and settlement schema without scanning race history.
  await tx.execute(sql`select r.status, r.revision, e.racer_id, b.status
    from ${races} r, ${raceEntries} e, ${bets} b limit 0`);
  const [board] = await tx.select({ id: marqueeState.id }).from(marqueeState).where(eq(marqueeState.id, 1));
  if (!board) return false;
  const rows = await tx.select({ id: racers.id }).from(racers).where(and(
    isNull(racers.creatorId), eq(racers.status, "READY"), inArray(racers.id, baseIds),
  ));
  return rows.length === baseIds.length;
}

function target(state: RuntimeState) {
  const d = state.deployment;
  if (!d || state.phase !== "SWITCHING") return { version: state.currentVersion, since: new Date(0) };
  return {
    version: d.rollbackAt ? d.previousVersion : d.targetVersion,
    since: d.status === "FAILED" ? d.failedAt : d.rollbackAt ?? d.switchingAt,
  };
}

function health(state: RuntimeState, rows: RuntimeSignal[], web: Instance, now: Date) {
  const { version, since } = target(state);
  if (!version || !since) return "unbound";
  if (version !== web.version) return "version_mismatch";
  const fresh = (role: Instance["role"]) => rows.find(s => s.role === role && !s.stoppedAt &&
    s.version === version && s.generation === state.generation && s.startedAt >= since &&
    s.seenAt <= now && +now - +s.seenAt < SIGNAL_TTL_MS);
  const server = fresh("web");
  if (!server || server.instanceId !== web.instanceId || !server.readyAt) return "web_unavailable";
  const runner = fresh("runner");
  if (!runner) return "runner_unavailable";
  const ids = { web: server.instanceId, runner: runner.instanceId };
  if (!signalsReady(rows, ids, state.generation, version, since, now)) return "storage_unavailable";
  return "ready";
}

export async function inspectRuntime(tx: Transaction, web: Instance) {
  const state = await lockRuntime(tx);
  const rows = await tx.select().from(runtimeSignal);
  const status = !await sessionHeld(tx, web.version, web.session) ? "session_missing"
    : await seeded(tx) ? health(state, rows, web, await runtimeClock(tx)) : "seed_missing";
  const instances = status === "ready" ? Object.fromEntries(rows.map(s => [s.role, s.instanceId])) : null;
  return { state, status, instances };
}

const workerId = "runtime";
type Pulse = "claim" | "stop" | "web" | { verifiedWeb: string | null };

// The role, paired volume proof and broadcast clock change together. A replacement
// clears the previous proof even if it restarts inside the heartbeat window.
export function pulseRuntime(db: Database, self: Instance, pulse: Pulse) {
  return db.transaction(async tx => {
    const state = await lockRuntime(tx);
    const rows = await tx.select().from(runtimeSignal);
    if (!await sessionHeld(tx, self.version, self.session)) return "replaced";
    const prior = rows.find(s => s.role === self.role);
    const now = await runtimeClock(tx);
    if (pulse !== "claim" && (prior?.instanceId !== self.instanceId || prior.stoppedAt)) return "replaced";
    if (pulse === "stop") {
      await tx.update(runtimeSignal).set({ stoppedAt: now, seenAt: now, readyAt: null })
        .where(eq(runtimeSignal.role, self.role));
      await tickMarquee(tx, { workerId, stopping: true }, () => now);
      return "stopped";
    }
    const { version, since } = target(state);
    if (self.version !== version || !since) return "waiting";
    if (pulse !== "claim" && prior && prior.startedAt < since) return "replaced";
    if (pulse === "claim") {
      const row = { role: self.role, instanceId: self.instanceId, version, generation: state.generation, startedAt: now, seenAt: now, stoppedAt: null, readyAt: null };
      await tx.insert(runtimeSignal).values(row).onConflictDoUpdate({ target: runtimeSignal.role, set: row });
      if (self.role === "web") {
        await tx.update(runtimeSignal).set({ readyAt: null }).where(eq(runtimeSignal.role, "runner"));
      }
      await tickMarquee(tx, { workerId, stopping: true, interrupted: true }, () => now);
      return "claimed";
    }

    const web = rows.find(s => s.role === "web");
    const verified = pulse === "web" || (web && web.instanceId === pulse.verifiedWeb &&
      web.version === self.version && !web.stoppedAt && web.readyAt && web.readyAt <= now &&
      +now - +web.readyAt < SIGNAL_TTL_MS);
    const readyAt = verified && await seeded(tx) ? now : null;
    await tx.update(runtimeSignal).set({ seenAt: now, readyAt, generation: state.generation })
      .where(eq(runtimeSignal.role, self.role));
    if (self.role === "runner") {
      // Changing the drain generation alone does not interrupt a live pair.
      // Only the serving version can spend time, never a replacement awaiting activation.
      const serving = state.phase !== "SWITCHING" && !publicPending(state.deployment);
      await tickMarquee(tx, { workerId, stopping: !readyAt || !serving, interrupted: !readyAt }, () => now);
    }
    return readyAt ? "ok" : "unavailable";
  });
}
