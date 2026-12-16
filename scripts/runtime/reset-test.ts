import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { getBaseRacerSeedRows } from "../../src/entities/racer/base-racers";
import { syncBaseRacers } from "../../src/entities/racer/seed";
import { directVersion } from "../../src/features/race-lifecycle/runtime-direct";
import { replayId } from "../../src/features/race-lifecycle/replay-volume";
import * as schema from "../../src/shared/db/schema";
import { OfflineVolume, requireReset, type Inventory } from "./reset-volume";

// Deliberately absent from the supervisor, migration, build:init and package scripts.
const maintenance = "arena_reset_202612";
export type Target = {
  environment: "treadmill-arena-test-202612";
  application: string;
  nonce: string;
  database: string;
  systemId: string;
  databaseOid: string;
  appRole: string;
  roleEpoch: string;
  version: string;
  request: string;
  generation: number;
  volume: string;
  inode: string;
};

function connection(target: Target, url: string) {
  const u = new URL(url);
  requireReset(target.environment === "treadmill-arena-test-202612" && /^[a-z0-9]{20,32}$/.test(target.application)
    && replayId.test(target.nonce) && directVersion.test(target.version) && /^(direct|resume):/.test(target.request)
    && replayId.test(target.request.slice(7)) && Number.isSafeInteger(target.generation) && target.generation > 0
    && [target.databaseOid, target.systemId, target.roleEpoch, target.inode].every(n => typeof n === "string" && /^[1-9]\d+$/.test(n))
    && /^[a-zA-Z0-9_-]+$/.test(target.database) && /^[a-zA-Z0-9_-]+$/.test(target.appRole)
    && target.appRole !== maintenance && u.protocol === "postgresql:" && u.username === maintenance
    && u.hostname && u.port && u.password && !u.search && !u.hash && u.pathname === "/" + target.database,
  "invalid test manifest or dedicated connection");
  return new Client({
    host: u.hostname, port: Number(u.port), database: target.database, user: maintenance,
    password: decodeURIComponent(u.password), connectionTimeoutMillis: 5000, statement_timeout: 60000,
    options: "-c search_path=pg_catalog,public -c synchronous_commit=on -c lock_timeout=2000",
  });
}

// Explicit allowlist. The only SQL identifiers interpolated here are source constants.
const reset = [
  "user", "session", "account", "verification", "player_profile", "collection_ownership", "collection_equipment",
  "point_ledger", "racers", "races", "race_preparations", "race_entries", "bets", "bet_receipts",
  "achievement_activity", "achievement_progress", "achievement_completion", "achievement_notification",
  "achievement_featured", "achievement_reaction", "achievement_first_completion", "achievement_transition",
  "marquee_state", "marquee_order", "marquee_review", "marquee_review_call", "marquee_review_join",
  "operation_collection", "operation_event", "admin_action", "retention_status",
];
const tables = [...reset, "runtime_state", "runtime_deployment", "runtime_signal"].sort();
const qualify = (name: string) => `public."${name}"`;
const digestOf = (data: string) => createHash("sha256").update(data).digest("hex");

async function fence(client: Client, target: Target, digest: string) {
  await client.query("select pg_stat_clear_snapshot()");
  const result = await client.query(`
    select 1 from pg_database d join pg_db_role_setting s on s.setdatabase=d.oid and s.setrole=0
    where d.datname=current_database() and d.datname=$1 and d.oid::text=$2
      and (select system_identifier::text from pg_control_system())=$3
      and ('arena.test_reset_202612=' || $4) = any(s.setconfig)
      and current_setting('server_version_num')::int / 10000=17 and not pg_is_in_recovery()
      and current_user=$5 and session_user=current_user
      and exists(select from pg_authid where rolname=current_user and rolsuper and rolcanlogin)
      and exists(select from pg_authid where rolname=$6 and not rolcanlogin and xmin::text=$7)
      and not exists(select from pg_authid where rolcanlogin and rolname<>current_user)
      and not exists(select from pg_database where not datistemplate and datname not in (d.datname,'postgres'))
      and not exists(select from pg_stat_activity where datid is not null and pid<>pg_backend_pid()
        and backend_type <> 'autovacuum worker')
      and not exists(select from pg_prepared_xacts where database=d.datname)
      and not exists(select from pg_locks where database=d.oid and locktype='advisory'
        and pid is distinct from pg_backend_pid())
  `, [target.database, target.databaseOid, target.systemId, digest, maintenance, target.appRole, target.roleEpoch]);
  requireReset(result.rowCount === 1, "database identity, enrollment, active session or login fence");
}

async function lockState(client: Client, target: Target) {
  await client.query(`lock table ${tables.map(qualify).join(",")}, drizzle.__drizzle_migrations in access exclusive mode nowait`);
  const actual = await client.query(`select relname from pg_class where relnamespace='public'::regnamespace
    and relkind in ('r','p','f','m')`);
  requireReset(isDeepStrictEqual(actual.rows.map(row => row.relname).sort(), tables), "unexpected database schema");
  const migrations = readMigrationFiles({ migrationsFolder: "./drizzle" });
  const history = await client.query("select hash,created_at from drizzle.__drizzle_migrations order by id");
  requireReset(migrations.length === 26 && history.rowCount === migrations.length &&
    migrations.every((m, i) => history.rows[i].hash === m.hash && history.rows[i].created_at === String(m.folderMillis)),
  "expected migration history through 0025");
  const { rowCount } = await client.query(`
    select 1 from runtime_state join runtime_deployment d using(request_id)
    where request_id=$1 and generation=$2 and generation=(select max(generation) from runtime_deployment)
      and d.target_version=$3 and d.status='SUCCEEDED' and d.completed_at is not null
      and d.public_confirmed_at is not null
      and (select count(*) from runtime_signal where generation=$2 and version=$3
        and ready_at is null and stopped_at=seen_at and stopped_at<=clock_timestamp())=2
      and (select count(*) from racers where creator_id is null)=12
      and (select tgenabled='O' from pg_trigger where tgrelid='public.point_ledger'::regclass
        and tgname='point_ledger_immutable')
  `, [target.request, target.generation, target.version]);
  requireReset(rowCount === 1, "deployment, stopped web/runner, catalog or immutable ledger");
}

// Detect inserts, replacements and updates between attempts without retaining user data.
async function fingerprint(client: Client) {
  const { rows } = await client.query(tables.map(name => `select '${name}' as name, count(*),
    bit_xor(hashtextextended(ctid::text || ':' || xmin::text, 0)) as fingerprint from ${qualify(name)}`)
    .join(" union all ") + " order by name");
  const seq = await client.query(`select sequencename,last_value from pg_sequences
    where schemaname='public' order by sequencename`);
  return digestOf(JSON.stringify([rows, seq.rows]));
}

async function clear(client: Client) {
  // Copy the validated definitions (including custom settings) inside the same transaction.
  await client.query(`create temporary table base_catalog on commit drop as
    select * from public.racers where id=any($1::text[])`, [getBaseRacerSeedRows().map(r => r.id)]);
  await client.query("update pg_temp.base_catalog set total_races=0,total_wins=0");
  await client.query("alter table public.point_ledger disable trigger point_ledger_immutable");
  await client.query(`truncate table ${reset.map(qualify).join(",")} restart identity restrict`);
  await client.query("alter table public.point_ledger enable trigger point_ledger_immutable");
  requireReset((await client.query("insert into public.racers select * from pg_temp.base_catalog")).rowCount === 12,
    "incomplete base catalog");
  await client.query("insert into public.marquee_state default values");
  await client.query("insert into public.operation_collection default values");
  const { rows: [seq] } = await client.query("select last_value,is_called from public.races_round_number_seq");
  requireReset(seq.last_value === "1" && !seq.is_called, "unexpected first round");
}

type Phase = "prepared" | "committed" | "complete";
type Receipt = { phase: Phase; binding: string; inventory: Inventory; snapshot: string };
type Checkpoint = "prepared" | "moving" | "moved" | "cleared" | "committed" | "cleaning" | "cleaned";

export async function resetTest(manifest: string, url: string, checkpoint: (point: Checkpoint) => void = () => {}) {
  const data = readFileSync(manifest, "utf8");
  const target: Target = JSON.parse(data);
  const digest = digestOf(data);
  const client = connection(target, url);
  const db = drizzle(client, { schema });
  const volume = new OfflineVolume(target.volume, target.inode, digest);
  try {
    volume.lock(target.version);
    await client.connect();
    const { rows: [held] } = await client.query(`select pg_try_advisory_lock(1734439525,1)
      and pg_try_advisory_lock(1734439525,2) as ok`);
    requireReset(held.ok, "runtime or initializer active");
    // Session locks span all commits. Reacquire table locks and recheck the external fence at each step.
    const step = async (next: Phase) => db.transaction(async tx => {
      await fence(client, target, digest);
      await lockState(client, target);
      const { rows: [state] } = await client.query("select to_regnamespace('arena_reset_202612') as present");
      if (!state.present) {
        requireReset(next === "prepared", "missing receipt");
        const { stage, live } = volume.scan();
        requireReset(stage === "ready", "missing database evidence");
        requireReset((await syncBaseRacers(tx, "initialize")).kept === 12, "missing base racer");
        await client.query(`create schema arena_reset_202612;
          create table arena_reset_202612.receipt (
            singleton boolean primary key default true check(singleton), binding text not null,
            phase text not null check(phase in ('prepared','committed','complete')),
            inventory jsonb not null, snapshot text not null, recorded_at timestamptz not null default clock_timestamp()
          )`);
        await client.query(`insert into arena_reset_202612.receipt(binding,phase,inventory,snapshot)
          values($1,'prepared',$2,$3)`, [digest, JSON.stringify(live), await fingerprint(client)]);
        return "prepared";
      }
      const result = await client.query<Receipt>("select * from arena_reset_202612.receipt for update nowait");
      const receipt = result.rows[0];
      requireReset(result.rowCount === 1 && receipt.binding === digest, "stale or missing receipt");
      if (next === "prepared") {
        requireReset(receipt.phase === "prepared" || receipt.phase === "committed", "already complete or invalid state");
        return receipt.phase;
      }
      requireReset(receipt.phase === (next === "committed" ? "prepared" : "committed")
        && receipt.snapshot === await fingerprint(client), "data changed since checkpoint");
      if (next === "committed") {
        volume.move(receipt.inventory, () => checkpoint("moving"));
        checkpoint("moved");
        await fence(client, target, digest);
        await clear(client);
        checkpoint("cleared");
      } else {
        volume.clean(receipt.inventory, () => checkpoint("cleaning"));
        checkpoint("cleaned");
      }
      await fence(client, target, digest);
      const updated = await client.query(`update arena_reset_202612.receipt
        set phase=$1,snapshot=$2,recorded_at=clock_timestamp(),
        inventory=case when $1='complete' then '{}'::jsonb else inventory end where binding=$3 and phase=$4`,
      [next, await fingerprint(client), digest, receipt.phase]);
      requireReset(updated.rowCount === 1, "receipt transition failed");
      return next;
    });
    if (await step("prepared") === "prepared") {
      checkpoint("prepared");
      await step("committed");
      checkpoint("committed");
    }
    await step("complete");
  } finally {
    try { await client.end(); } finally { volume.close(); }
  }
}

if (require.main === module) {
  const [flag, manifest, ...extra] = process.argv.slice(2);
  if (flag !== "--apply-test-202612" || !manifest || extra.length || !process.env.ARENA_RESET_URL) {
    console.error("Expected --apply-test-202612 <manifest> and ARENA_RESET_URL");
    process.exitCode = 1;
  } else {
    resetTest(manifest, process.env.ARENA_RESET_URL).then(() => console.log("Test reset complete. Login fence remains in place."))
      .catch(error => {
        console.error(error instanceof Error && error.message.startsWith("Reset refused:") ? error.message :
          "Offline reset stopped. Check database and volume evidence. Keep services offline.");
        process.exitCode = 1;
      });
  }
}
