import { lstat, mkdir, readFile, readdir, realpath, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";
import { syncBaseRacers } from "../src/entities/racer/seed";
import { isReplayFile, replayId } from "../src/features/race-lifecycle/replay-volume";
import { schedule } from "../src/features/race-lifecycle/store";
import * as schema from "../src/shared/db/schema";
import { checkDatabase, type ToolsConfig } from "../src/shared/local-dev/database";
import { directoryId, readNotice, resetScope } from "../src/shared/local-dev/reset-server";

// No path in a command, database row or replay URL is ever a deletion target.
function binding(config: ToolsConfig, root: string) {
  return JSON.stringify([root, config.database, ...config.identity.split(":").slice(0, 2)]);
}

async function exists(path: string) {
  return lstat(path).catch(error => {
    if (error.code === "ENOENT") return;
    throw error;
  });
}

export async function bindVolume(config: ToolsConfig, root: string) {
  const parent = dirname(root);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (await realpath(parent) !== parent) throw new Error("Unsafe replay parent");
  const owner = join(parent, ".replays-owner");
  const identity = binding(config, root);
  if (!await exists(owner)) await writeFile(owner, identity, { flag: "wx", mode: 0o600 });
  const stat = await lstat(owner);
  if (!stat.isFile() || stat.nlink !== 1 || await readFile(owner, "utf8") !== identity) {
    throw new Error("Shared replay directory");
  }
}

async function inspect(root: string, directory: string, remove = false) {
  if (await directoryId(root) !== directory) throw new Error("Replay directory changed");
  const { dev } = await lstat(dirname(root));
  if ((await lstat(root)).dev !== dev) throw new Error("Mounted replay directory");
  for (const entry of await readdir(root)) {
    if (!replayId.test(entry.replace(/^\.tmp-/, ""))) throw new Error("Unknown replay directory");
    const dir = join(root, entry);
    const stat = await lstat(dir);
    if (!stat.isDirectory() || stat.dev !== dev || await realpath(dir) !== dir) throw new Error("Unsafe replay directory");
    for (const file of await readdir(dir)) {
      if (!isReplayFile(file)) throw new Error("Unknown replay file");
      const path = join(dir, file);
      const item = await lstat(path);
      if (!item.isFile() || item.dev !== dev || item.nlink !== 1) throw new Error("Unsafe replay file");
      if (remove) await unlink(path);
    }
    if (remove) await rmdir(dir);
  }
  if (remove) await rmdir(root);
}

export const game = [
  "guest_flow", "guest_issue", "guest_ip_issue",
  "user", "session", "account", "verification", "player_profile", "nickname_issuance", "collection_ownership", "collection_equipment",
  "point_ledger", "racers", "races", "race_preparations", "race_entries", "bets", "bet_receipts",
  "achievement_activity", "achievement_progress", "achievement_completion", "achievement_notification",
  "achievement_featured", "achievement_reaction", "achievement_first_completion", "achievement_transition",
  "marquee_state", "marquee_order", "marquee_review", "marquee_review_call", "marquee_review_join",
  "operation_collection", "operation_event", "admin_action", "retention_status",
];
const tools = ["commands", "accounts", "logins", "spectators", "crowd_owner", "clock", "prepared_items", "records"];
const tables = [...game.map(name => 'public."' + name + '"'), ...tools.map(name => "devtools." + name)];
const runtime = ["runtime_state", "runtime_signal", "runtime_deployment"];
const sequences = ["achievement_activity_id_seq", "achievement_transition_id_seq", "marquee_order_sequence_seq",
  "point_ledger_id_seq", "races_round_number_seq"];

async function lock(client: Client, config: ToolsConfig) {
  await client.query("lock table " + [...tables, ...runtime.map(name => "public." + name), "devtools.reset_journal",
    "devtools.schema_version"].join(",") + " in access exclusive mode");
  await checkDatabase(client, config);
  const { rows } = await client.query(`
    select relname from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','m','f','S')
    order by relname`);
  const expected = [...game, ...runtime, ...sequences].sort();
  if (rows.length !== expected.length || rows.map(row => row.relname).sort().some((name, i) => name !== expected[i]) ||
      !(await client.query(`select 1 from devtools.schema_version where version=9 and exists (
        select 1 from pg_trigger where tgrelid='public.point_ledger'::regclass
        and tgname='point_ledger_immutable' and tgenabled='O')`)).rowCount) throw new Error("Unexpected schema");
}

// These triggers survive process death. Only the exclusive reset transaction
// sees them dropped while truncating. No deployment or ordinary migration changes.
async function fence(client: Client, enabled: boolean) {
  await client.query(tables.map(table => enabled ?
    `create trigger local_reset_guard before insert or update or delete or truncate on ${table}
      for each statement execute function devtools.reject_write()` :
    "drop trigger local_reset_guard on " + table).join(";"));
}

async function verifyReset(client: Client) {
  const { rowCount } = await client.query(`select 1 where
    not exists (select 1 from public."user") and not exists (select 1 from public.session)
    and not exists (select 1 from public.guest_ip_issue)
    and not exists (select 1 from public.nickname_issuance)
    and not exists (select 1 from public.guest_flow) and not exists (select 1 from public.guest_issue)
    and (select count(*) from public.racers where creator_id is null and status='READY')=12
    and (select count(*) from public.races)=1 and (select round_number from public.races)=1
    and (select count(*) from public.race_entries)>=8`);
  if (!rowCount) throw new Error("Missing base racers or first round");
}

type Journal = { request_id: string; binding: string; directory: string; committed: boolean };

export async function recoverReset(client: Client, config: ToolsConfig, root: string) {
  await checkDatabase(client, config);
  if (!(await client.query("select to_regclass('devtools.reset_journal') as journal")).rows[0].journal) return;
  const { rows: [journal] } = await client.query<Journal>("select * from devtools.reset_journal where id=1");
  if (!journal) return;
  if (journal.binding !== binding(config, root) || !replayId.test(journal.request_id)) throw new Error("Reset target changed");
  const isolated = root + ".reset-" + journal.request_id;
  const staged = await exists(isolated);
  if (journal.committed) {
    await verifyReset(client);
    if (staged) await inspect(isolated, journal.directory, true);
    if (!await exists(root)) await mkdir(root, { mode: 0o700 });
    await directoryId(root);
    if ((await readdir(root)).length) throw new Error("Nonempty replacement directory");
  } else {
    if (staged) {
      if (await exists(root) || await directoryId(isolated) !== journal.directory) throw new Error("Restore conflict");
      await rename(isolated, root);
    }
    if (await directoryId(root) !== journal.directory) throw new Error("Missing original directory");
  }
  await drizzle(client).transaction(async () => {
    await lock(client, config);
    await fence(client, false);
    await client.query("delete from devtools.reset_journal where id=1");
  });
  return journal.committed ? "complete" : "restored";
}

export async function resetLocal(client: Client, config: ToolsConfig, root: string, payload: string) {
  const notice = readNotice(config, payload);
  if (!notice || !replayId.test(notice.id)) throw new Error("Invalid reset request");
  const isolated = root + ".reset-" + notice.id;
  await bindVolume(config, root);
  if (await exists(isolated)) throw new Error("Isolation conflict");
  const db = drizzle(client, { schema });
  const directory = await db.transaction(async () => {
    await lock(client, config);
    const scope = await resetScope(client, config, root, "all");
    if (scope.digest !== notice.digest || !(await client.query(
      "select 1 from devtools.commands where request_id=$1 and action='reset.all'", [notice.id])).rowCount) {
      throw new Error("Reset target changed");
    }
    await inspect(root, scope.directory);
    if (!readNotice(config, payload)) throw new Error("Expired request");
    await fence(client, true);
    await client.query("insert into devtools.reset_journal(id,request_id,binding,directory) values (1,$1,$2,$3)",
      [notice.id, binding(config, root), scope.directory]);
    return scope.directory;
  });
  await rename(root, isolated);
  await inspect(isolated, directory);
  await db.transaction(async tx => {
    await lock(client, config);
    await fence(client, false);
    if ((await syncBaseRacers(tx, "initialize")).kept !== 12) throw new Error("Missing base racer");
    await client.query(`
      create temporary table base_catalog on commit drop as select * from public.racers where creator_id is null;
      update pg_temp.base_catalog set total_races=0,total_wins=0;
      alter table public.point_ledger disable trigger point_ledger_immutable;
      truncate table ${tables.join(",")} continue identity restrict;
      alter table public.point_ledger enable trigger point_ledger_immutable;
      ${sequences.map(name => "alter sequence public." + name + " restart with 1").join(";")};
      insert into public.racers select * from pg_temp.base_catalog;
      insert into public.marquee_state default values;
      insert into public.operation_collection default values`);
    // Allocate round one under the same transactional sequence restart. A
    // second recovery can only observe this round, never schedule it again.
    await schedule(tx);
    await verifyReset(client);
    await fence(client, true);
    if (!(await client.query("update devtools.reset_journal set committed=true where request_id=$1",
      [notice.id])).rowCount) throw new Error("Missing reset journal");
  });
}
