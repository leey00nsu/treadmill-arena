import { getTableName, is, sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { PgTable } from "drizzle-orm/pg-core";
import { getBaseRacerSeedRows } from "../../src/entities/racer/base-racers";
import { lockRuntime, transitionRuntime, type RuntimeCommand } from "../../src/features/race-lifecycle/runtime";
import { inspectRuntime } from "../../src/features/race-lifecycle/runtime-health";
import { runtimeConnection } from "../../src/features/race-lifecycle/runtime-monitor";
import { runtimeId } from "../../src/features/race-lifecycle/runtime-config";
import * as schema from "../../src/shared/db/schema";

type Database = ReturnType<typeof runtimeConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Identity = { requestId: string; targetVersion: string; generation: number };
export type Operation =
  | { kind: "state" }
  | ({ kind: "reserve" | "retry" | "install" } & Identity)
  | ({ kind: "open"; version: string } & Identity)
  | Extract<RuntimeCommand, { kind: "rollback" | "fail" }>;

function requireCondition(ok: unknown): asserts ok {
  if (!ok) throw new Error("관리 작업 조건 불일치");
}

// Drizzle migrates in one transaction. Only its empty journal (created outside
// that transaction), or this management image's entire history, is resumable.
async function installation(tx: Transaction, op: Identity, reserve: boolean) {
  await tx.execute(sql`select pg_advisory_xact_lock(1734439525, 2)`);
  const { rows: objects } = await tx.execute<{ name: string }>(sql`
    select n.nspname || '.' || c.relname as name from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
      and c.relkind in ('r','p','f','m','v','S')`);
  const names = new Set(objects.map(o => o.name));
  if (!names.size && reserve) {
    await tx.execute(sql`create schema runtime_management`);
    await tx.execute(sql`create table runtime_management.installation (
      id text primary key, version text not null)`);
    await tx.execute(sql`insert into runtime_management.installation values (${op.requestId}, ${op.targetVersion})`);
  }
  const { rows } = await tx.execute(sql`select id, version from runtime_management.installation`);
  requireCondition(rows.length === 1 && rows[0].id === op.requestId && rows[0].version === op.targetVersion);
  names.delete("runtime_management.installation");
  if (names.delete("drizzle.__drizzle_migrations")) {
    names.delete("drizzle.__drizzle_migrations_id_seq");
    const history = await tx.execute(sql`select hash, created_at from drizzle.__drizzle_migrations order by id`);
    if (history.rows.length) {
      const expected = readMigrationFiles({ migrationsFolder: "./drizzle" });
      requireCondition(history.rows.length === expected.length && history.rows.every((row, i) =>
        row.hash === expected[i].hash && Number(row.created_at) === expected[i].folderMillis));
      const state = await lockRuntime(tx);
      const d = state.deployment;
      requireCondition(!d || (state.phase === "SWITCHING" && state.generation === 1 &&
        d.requestId === op.requestId && d.targetVersion === op.targetVersion && !d.previousVersion));
      const system = new Set(["runtime_state", "runtime_deployment", "runtime_signal", "marquee_state",
        "operation_collection", "operation_event", "racers"]);
      for (const table of Object.values(schema)) {
        if (!is(table, PgTable)) continue;
        const name = getTableName(table);
        requireCondition(names.delete("public." + name));
        if (!system.has(name)) requireCondition(!(await tx.select().from(table).limit(1)).length);
      }
      const ids = new Set<string>(getBaseRacerSeedRows().map(r => r.id));
      const racers = await tx.select().from(schema.racers);
      requireCondition(racers.every(r => ids.has(r.id) && !r.creatorId));
      const deployments = await tx.select().from(schema.runtimeDeployment);
      requireCondition(deployments.length === (d ? 1 : 0));
      // Only owned identity sequences of the verified public tables may remain.
      const sequences = await tx.execute<{ name: string }>(sql`
        select 'public.' || c.relname as name from pg_class c
        join pg_depend d on d.objid = c.oid and d.deptype in ('a','i')
        where c.relkind = 'S' and c.relnamespace = 'public'::regnamespace`);
      for (const row of sequences.rows) names.delete(row.name);
      requireCondition(!names.size);
      return true;
    }
  }
  requireCondition(!names.size);
  return false;
}

export async function manage(db: Database, op: Operation) {
  return db.transaction(async tx => {
    const version = await tx.execute(sql`show server_version_num`);
    requireCondition(Math.floor(Number(version.rows[0].server_version_num) / 10000) === 17);
    if (op.kind === "state") return { state: await lockRuntime(tx) };
    requireCondition(runtimeId(op.requestId) && runtimeId(op.targetVersion) && Number.isSafeInteger(op.generation));
    const { requestId, generation, targetVersion } = op;
    if (op.kind === "reserve" || op.kind === "retry" || op.kind === "install") {
      requireCondition(generation === 1);
      const migrated = await installation(tx, op, op.kind === "reserve");
      if (op.kind !== "install") return { migrated };
      requireCondition(migrated);
      return transitionRuntime(tx, { kind: "install", expectedGeneration: 0, requestId, targetVersion });
    }
    if (op.kind === "rollback" || op.kind === "fail") {
      requireCondition(["DEPLOY_FAILED", "READINESS_FAILED", "ROLLBACK_FAILED", "UNKNOWN_RESULT"].includes(op.reason));
      return transitionRuntime(tx, op);
    }
    if (op.kind !== "open" || !runtimeId(op.version)) throw new Error("허용되지 않은 작업");
    const state = await lockRuntime(tx);
    const d = state.deployment;
    requireCondition(d && d.requestId === requestId && d.targetVersion === targetVersion &&
      state.generation === generation && state.phase === "SWITCHING" &&
      op.version === (d.rollbackAt ? d.previousVersion : d.targetVersion));
    const signals = await tx.select().from(schema.runtimeSignal);
    const web = signals.find(row => row.role === "web");
    const runner = signals.find(row => row.role === "runner");
    const status = web && runner ? (await inspectRuntime(tx, web)).status : "waiting";
    if (!web || !runner || status !== "ready") return { outcome: "waiting" as const, status, state };
    return transitionRuntime(tx, {
      kind: d.status === "FAILED" ? "recover" : "activate", generation, requestId, targetVersion,
      version: op.version, instances: { web: web.instanceId, runner: runner.instanceId },
    });
  });
}
