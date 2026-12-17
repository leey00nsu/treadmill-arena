import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import {
  closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync,
  realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { resetTest, type Target } from "../scripts/runtime/reset-test";
import { exclusive } from "../scripts/runtime/reset-volume";
import { seedBaseRacers } from "../scripts/runtime/seed";
import { readWallet } from "../src/entities/wallet/store";
import { checkPublic, coordinate } from "../src/features/race-lifecycle/runtime-direct";
import { pulseRuntime } from "../src/features/race-lifecycle/runtime-health";
import { createRaceStore } from "../src/features/race-lifecycle/store";
import { configureAuth } from "../src/shared/auth/server";
import { createDatabaseConnection } from "../src/shared/db/connection";

const password = () => randomBytes(32).toString("hex");
const secret = password();
const identity = { providerId: "google", accountId: randomUUID() };
const profile = { name: "Offline", email: "offline@example.invalid", emailVerified: true };
const options = { secret, baseURL: "http://127.0.0.1:3000", clientId: "offline", clientSecret: password() };

async function connect(url: string) {
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 1500 });
  await c.connect();
  return c;
}

async function withClient<T>(url: string, run: (c: Client) => Promise<T>) {
  const c = await connect(url);
  try { return await run(c); } finally { await c.end(); }
}

async function login(url: string) {
  const app = createDatabaseConnection(url);
  try {
    const auth = configureAuth(app.db, options);
    const { internalAdapter, authCookies } = await auth.$context;
    const { user } = await internalAdapter.createOAuthUser(profile, identity);
    const session = await internalAdapter.createSession(user.id);
    const signature = createHmac("sha256", secret).update(session.token).digest("base64");
    const headers = new Headers({
      cookie: authCookies.sessionToken.name + "=" + encodeURIComponent(session.token + "." + signature),
    });
    assert.equal((await auth.api.getSession({ headers }))?.user.id, user.id);
    assert.equal((await readWallet(app.db, { user })).points, 0);
    await createRaceStore(app.db).advance();
    return { id: user.id, headers };
  } finally { await app.close(); }
}

async function blocked(url: string) {
  await assert.rejects(connect(url), { code: "28000" });
  const app = createDatabaseConnection(url);
  try {
    const { internalAdapter } = await configureAuth(app.db, options).$context;
    await assert.rejects(internalAdapter.createOAuthUser({ ...profile, email: "new@example.invalid" },
      { ...identity, accountId: randomUUID() }));
    await assert.rejects(createRaceStore(app.db).advance());
  } finally { await app.close(); }
}

// Drive the same recovery, signal ownership and activation as a replacement supervisor.
// The public probe and the prior container's absent lock are simulated locally.
async function redeploy(url: string, volume: string, initialGeneration: number) {
  const version = "direct." + randomBytes(20).toString("hex") + "." + randomUUID();
  const app = createDatabaseConnection(url);
  const fd = openSync(join(volume, "." + version), "wx");
  try {
    exclusive(fd);
    await withClient(url, async c => {
      const { rows: [{ session }] } = await c.query(
        "select pg_backend_pid() as session, pg_advisory_lock(1734439526,hashtext($1))", [version]);
      const unit = { version, session, initialGeneration, web: randomUUID(), runner: randomUUID(),
        fileLocked: (peer: string) => {
          assert.ok(existsSync(join(volume, "." + peer)));
          return false;
        } };
      const web = { role: "web" as const, version, session, instanceId: unit.web };
      const runner = { role: "runner" as const, version, session, instanceId: unit.runner };
      const { db } = app;
      assert.equal(await coordinate(db, unit, true), "recovering");
      assert.equal(await pulseRuntime(db, web, "claim"), "claimed");
      assert.equal(await pulseRuntime(db, web, "web"), "ok");
      assert.equal(await pulseRuntime(db, runner, "claim"), "claimed");
      assert.equal(await pulseRuntime(db, runner, { verifiedWeb: unit.web }), "ok");
      assert.equal(await coordinate(db, unit, true), "active");
      const proof = (await checkPublic(db, unit))?.target;
      assert.ok(proof);
      assert.equal((await checkPublic(db, unit, proof))?.confirmed, true);
      await createRaceStore(db, undefined, runner).advance();
      assert.equal(await pulseRuntime(db, runner, "stop"), "stopped");
      assert.equal(await pulseRuntime(db, web, "stop"), "stopped");
    });
  } finally {
    closeSync(fd);
    await app.close();
  }
}

const deployment = async (c: Client) => (await c.query(`
  select (select jsonb_agg(d) from runtime_deployment d) deployments,
    (select jsonb_agg(s order by role) from runtime_signal s) signals,
    (select jsonb_agg(s) from runtime_state s) state,
    (select jsonb_agg(m order by id) from drizzle.__drizzle_migrations m) migrations,
    (select jsonb_agg(to_jsonb(r)-'total_races'-'total_wins' order by id)
      from racers r where creator_id is null) catalog`)).rows[0];

test("one offline reset survives interruption, restart and redeployment", async t => {
  // Never accept a caller-supplied database, volume, image or remote Docker daemon.
  const docker = (...args: string[]) => execFileSync("docker", ["--host",
    process.platform === "darwin" ? "unix://" + process.env.HOME + "/.docker/run/docker.sock" :
      "unix:///var/run/docker.sock", ...args], { encoding: "utf8" }).trim();
  const project = process.cwd();
  const root = mkdtempSync(join(realpathSync(tmpdir()), "arena-reset-"));
  const volume = join(root, "replays"), manifest = join(root, "approval.json"), data = join(root, "pg");
  mkdirSync(data);
  mkdirSync(volume);
  const admin = password(), appPass = password(), database = "arena_test_" + randomBytes(8).toString("hex");
  const container = docker("run", "--detach", "--pull=never", "--publish", "127.0.0.1::5432",
    "--mount", "type=bind,src=" + data + ",dst=/var/lib/postgresql/data",
    "-e", "POSTGRES_PASSWORD=" + admin, "-e", "POSTGRES_USER=arena_reset_202612",
    "-e", "POSTGRES_DB=" + database, "postgres:17-alpine");
  assert.match(container, /^[a-f0-9]{64}$/);
  t.after(() => {
    process.chdir(project);
    docker("rm", "-f", "-v", container);
    rmSync(root, { force: true, recursive: true });
  });
  let url = "", appUrl = "";
  async function ready() {
    const address = docker("port", container, "5432/tcp");
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    url = `postgresql://arena_reset_202612:${admin}@${address}/${database}`;
    appUrl = `postgresql://arena_app:${appPass}@${address}/${database}`;
    for (let i = 0; i < 100; i++) {
      if (await withClient(url, async c => (await c.query("select 1")).rowCount).catch(() => 0)) return;
      await wait(200);
    }
    assert.fail("Disposable PostgreSQL did not start");
  }
  // The signed offline reset only accepts the exact 0025 migration history.
  // Recreate that release in this test process, never trim the project journal.
  const release = join(root, "release");
  const migrations = join(release, "drizzle");
  mkdirSync(join(migrations, "meta"), { recursive: true });
  const journal = JSON.parse(readFileSync("drizzle/meta/_journal.json", "utf8"));
  journal.entries = journal.entries.slice(0, 26);
  assert.equal(journal.entries.at(-1).tag, "0025_race_retention");
  writeFileSync(join(migrations, "meta/_journal.json"), JSON.stringify(journal));
  for (const { tag } of journal.entries) {
    symlinkSync(join(project, "drizzle", tag + ".sql"), join(migrations, tag + ".sql"));
  }
  for (const entry of ["scripts", "public", "node_modules", "tsconfig.json", "package.json"]) {
    symlinkSync(join(project, entry), join(release, entry));
  }
  process.chdir(release);
  await ready();
  const version = "direct." + randomBytes(20).toString("hex") + "." + randomUUID();
  const request = "direct:" + randomUUID();
  const init = createDatabaseConnection(url);
  try {
    await migrate(init.db, { migrationsFolder: "./drizzle" });
    await seedBaseRacers(init.db, "initialize");
  } finally { await init.close(); }
  await withClient(url, async c => {
    await c.query(`create role arena_app login superuser password '${appPass}'`);
    await c.query(`insert into runtime_deployment(request_id,generation,target_version,status,
      requested_at,switching_at,completed_at,public_started_at,public_confirmed_at)
      values($1,4,$2,'SUCCEEDED',now(),now(),now(),now(),now())`, [request, version]);
    await c.query("update runtime_state set request_id=$1", [request]);
    await c.query(`insert into runtime_signal(role,instance_id,generation,version,started_at,seen_at,stopped_at)
      select role,gen_random_uuid(),4,$1,now(),now(),now() from unnest('{web,runner}'::text[]) role`, [version]);
  });
  const before = await login(appUrl);
  const lock = join(volume, "." + version), readyMarker = join(volume, ".arena-reset-202612.ready");
  writeFileSync(lock, "");
  const lockInode = statSync(lock).ino;
  const replay = (name: string) => {
    const folder = join(volume, name);
    mkdirSync(folder);
    writeFileSync(join(folder, "replay.gz"), "fixture");
    writeFileSync(join(folder, "falls.json"), "{}");
    return folder;
  };
  const old = replay(randomUUID());
  replay(".tmp-" + randomUUID());
  const outside = join(root, "external");
  writeFileSync(outside, "untouched");
  const { target, preserved } = await withClient(url, async c => {
    await c.query(`update "user" set points=70;
      insert into point_ledger(user_id,type,amount,balance_after,reference_id,description)
        select id,'fixture',70,70,'fixture','fixture' from "user";
      update racers set total_races=4,total_wins=1,priority_queue=true,mass=1.234;
      insert into racers(id,name,normalized_name,creator_id,status) select 'extra','extra','extra',id,'FAILED' from "user";
      update marquee_state set revision=9;
      insert into retention_status(job,attempted_at,processed,failures) values('races',now(),9,0);
      alter role arena_app nologin`);
    const { rows: [ids] } = await c.query(`select system_identifier::text as "systemId",
      (select oid::text from pg_database where datname=current_database()) as "databaseOid",
      (select xmin::text from pg_authid where rolname='arena_app') as "roleEpoch" from pg_control_system()`);
    const target: Target = {
      environment: "treadmill-arena-test-202612", application: randomBytes(12).toString("hex"), nonce: randomUUID(),
      database, appRole: "arena_app", version, request, generation: 4, volume,
      inode: String(statSync(volume, { bigint: true }).ino), ...ids,
    };
    const text = JSON.stringify(target);
    const digest = createHash("sha256").update(text).digest("hex");
    writeFileSync(manifest, text);
    writeFileSync(readyMarker, digest + "\n");
    await c.query(`alter database "${database}" set arena.test_reset_202612='${digest}'`);
    return { target, preserved: await deployment(c) };
  });
  const reset = () => resetTest(manifest, url);
  for (const override of [{ environment: "production" }, { database: "other" }, { systemId: "1" },
    { application: "a".repeat(24) }, { generation: 1 }, { inode: "1" }]) {
    writeFileSync(manifest, JSON.stringify({ ...target, ...override }));
    await assert.rejects(reset(), /Reset refused/);
  }
  writeFileSync(manifest, JSON.stringify(target));
  const stamp = readFileSync(readyMarker);
  writeFileSync(readyMarker, "0".repeat(64) + "\n");
  await assert.rejects(reset(), /volume approval/);
  writeFileSync(readyMarker, stamp);
  const link = join(old, "collisions.json");
  symlinkSync(outside, link);
  await assert.rejects(reset(), /unsafe/);
  unlinkSync(link);
  await withClient(url, c => c.query("alter table retention_status rename to stale_retention"));
  await assert.rejects(reset(), { code: "42P01" });
  await withClient(url, c => c.query("alter table stale_retention rename to retention_status"));
  const fd = openSync(lock, "r");
  try {
    exclusive(fd);
    await assert.rejects(reset(), /volume busy/);
  } finally { closeSync(fd); }
  await withClient(url, async c => {
    await c.query("select pg_advisory_lock(1734439526,hashtext($1))", [version]);
    await assert.rejects(reset(), /active session/);
    await c.query("update runtime_signal set stopped_at=null where role='runner'");
  });
  await assert.rejects(reset(), /stopped web/);
  await withClient(url, async c => {
    await c.query("update runtime_signal set stopped_at=seen_at where role='runner'");
    assert.deepEqual(await deployment(c), preserved);
    assert.equal((await c.query("select to_regnamespace('arena_reset_202612') n")).rows[0].n, null);
    assert.equal((await c.query('select * from "user"')).rows[0].id, before.id);
  });
  assert.ok(existsSync(old));
  const cli = () => spawnSync(process.execPath, ["--import", "tsx", "--conditions=react-server",
    "scripts/runtime/reset-test.ts", "--apply-test-202612", manifest], {
    encoding: "utf8", env: { ...process.env, ARENA_RESET_URL: url }, timeout: 30000,
  });
  async function interrupt(point: string, phase: string) {
    await assert.rejects(resetTest(manifest, url, current => {
      if (point !== current) return;
      if (point === "prepared") assert.match(cli().stderr, /volume busy/);
      throw new Error("injected " + point);
    }), new RegExp("injected " + point));
    await blocked(appUrl);
    await withClient(url, async c => {
      assert.equal((await c.query("select phase from arena_reset_202612.receipt")).rows[0].phase, phase);
      assert.equal((await c.query('select * from "user"')).rowCount, phase === "prepared" ? 1 : 0);
      assert.deepEqual(await deployment(c), preserved);
    });
    t.diagnostic(point + " → " + phase + ", signup and scheduling blocked");
  }
  await withClient(url, c => c.query("create role stray_writer login"));
  await assert.rejects(reset(), /login fence/);
  await withClient(url, c => c.query("drop role stray_writer"));
  await interrupt("prepared", "prepared");
  const extra = join(volume, randomUUID());
  mkdirSync(extra);
  await assert.rejects(reset(), /replay set changed/);
  rmSync(extra, { recursive: true });
  await withClient(url, c => c.query("insert into verification values ('new','test','test',now())"));
  await assert.rejects(reset(), /data changed/);
  await withClient(url, async c => {
    assert.equal((await c.query("select * from verification where id='new'")).rowCount, 1);
    await c.query("delete from verification where id='new'");
  });
  await interrupt("moving", "prepared");
  await interrupt("moved", "prepared");
  assert.ok(!existsSync(old));
  await withClient(url, async c => {
    await c.query(`create function fail_restore() returns trigger language plpgsql as $$
      begin raise exception 'injected database failure'; end $$;
      create trigger fail_restore before insert on racers for each statement execute function fail_restore()`);
  });
  await assert.rejects(reset(), /injected database failure/);
  await blocked(appUrl);
  await withClient(url, async c => {
    assert.equal((await c.query("select * from point_ledger")).rowCount, 1);
    await assert.rejects(c.query("delete from point_ledger"), { code: "55000" });
    await c.query("drop trigger fail_restore on racers; drop function fail_restore()");
  });
  for (const point of ["cleared", "committed"]) {
    const child = spawnSync(process.execPath, ["--require", "tsx/cjs", "--conditions=react-server", "-e", `
      const { resetTest } = require("./scripts/runtime/reset-test.ts");
      resetTest(process.env.MANIFEST, process.env.ARENA_RESET_URL, at => {
        if (at === "${point}") process.kill(process.pid, "SIGKILL");
      });
    `], { encoding: "utf8", timeout: 30000, env: { ...process.env, MANIFEST: manifest, ARENA_RESET_URL: url } });
    assert.equal(child.signal, "SIGKILL", child.stderr);
    await blocked(appUrl);
    await withClient(url, async c => {
      const committed = point === "committed";
      assert.equal((await c.query("select phase from arena_reset_202612.receipt")).rows[0].phase,
        committed ? "committed" : "prepared");
      assert.equal((await c.query('select * from "user"')).rowCount, committed ? 0 : 1);
      assert.deepEqual(await deployment(c), preserved);
    });
    t.diagnostic("SIGKILL " + point + ", signup and scheduling blocked");
  }
  docker("restart", container);
  await ready();
  await blocked(appUrl);
  const unexpected = replay(randomUUID());
  await assert.rejects(reset(), /unexpected live data/);
  assert.equal(readFileSync(join(unexpected, "replay.gz"), "utf8"), "fixture");
  rmSync(unexpected, { recursive: true });
  await interrupt("cleaning", "committed");
  await interrupt("cleaned", "committed");
  const result = cli();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /reset complete/);
  await blocked(appUrl);
  await assert.rejects(reset(), /already complete/);
  // A database restored without the receipt must not consume a completed volume.
  await withClient(url, c => c.query("alter schema arena_reset_202612 rename to hidden_receipt"));
  await assert.rejects(reset(), /missing database evidence/);
  await withClient(url, c => c.query("alter schema hidden_receipt rename to arena_reset_202612"));
  assert.deepEqual(readdirSync(volume).sort(), [".arena-reset-202612.done", "." + version].sort());
  assert.equal(statSync(lock).ino, lockInode);
  assert.equal(readFileSync(outside, "utf8"), "untouched");
  await withClient(url, async c => {
    assert.deepEqual(await deployment(c), preserved);
    assert.equal((await c.query("select phase from arena_reset_202612.receipt")).rows[0].phase, "complete");
    const publicTables = await c.query("select tablename from pg_tables where schemaname='public'");
    for (const { tablename } of publicTables.rows) {
      if (tablename.startsWith("runtime_")) continue;
      const count = tablename === "racers" ? 12 : ["operation_collection", "marquee_state"].includes(tablename) ? 1 : 0;
      assert.equal((await c.query(`select * from public."${tablename}"`)).rowCount, count, tablename);
    }
    assert.equal((await c.query("select * from racers where total_races<>0 or total_wins<>0")).rowCount, 0);
    assert.equal((await c.query("select revision from marquee_state")).rows[0].revision, "0");
    await assert.rejects(c.query("truncate point_ledger cascade"), { code: "55000" });
    await c.query("alter role arena_app login");
  });
  // Upgrade only after checking the historical reset and its preserved data.
  process.chdir(project);
  const upgrade = createDatabaseConnection(url);
  try { await migrate(upgrade.db, { migrationsFolder: "./drizzle" }); }
  finally { await upgrade.close(); }
  await redeploy(appUrl, volume, 4);
  const fresh = await login(appUrl);
  assert.notEqual(fresh.id, before.id);
  const live = replay(randomUUID());
  const first = await withClient(url, async c => (await c.query("select id,round_number from races")).rows);
  assert.equal(first.length, 1);
  assert.equal(first[0].round_number, "1");
  for (let i = 0; i < 2; i++) {
    const start = spawnSync(process.execPath, ["--import", "tsx", "scripts/runtime/init.ts"], {
      env: { ...process.env, DATABASE_URL: appUrl }, encoding: "utf8", timeout: 30000,
    });
    assert.equal(start.status, 0, start.stderr);
    if (i === 1) await redeploy(appUrl, volume, 5);
    const app = createDatabaseConnection(appUrl);
    try {
      const auth = configureAuth(app.db, options);
      assert.equal(await auth.api.getSession({ headers: before.headers }), null);
      assert.equal((await auth.api.getSession({ headers: fresh.headers }))?.user.id, fresh.id);
    } finally { await app.close(); }
    await assert.rejects(reset(), /login fence/);
    await withClient(url, async c => {
      assert.deepEqual((await c.query("select id,round_number from races")).rows, first);
      assert.equal((await c.query("select max(generation) as latest from runtime_deployment")).rows[0].latest, 5 + i);
      assert.equal((await c.query("select * from account")).rows[0].account_id, identity.accountId);
      assert.equal((await c.query('select * from "user"')).rows[0].id, fresh.id);
      assert.equal((await c.query("select * from session")).rowCount, 1);
      assert.equal((await c.query("select * from point_ledger")).rowCount, 0);
    });
    assert.equal(readFileSync(join(live, "replay.gz"), "utf8"), "fixture");
    assert.equal(statSync(lock).ino, lockInode);
  }
});
