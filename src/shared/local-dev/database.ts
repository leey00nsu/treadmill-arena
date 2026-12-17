import { createHash } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, type ClientBase } from "pg";
import * as schema from "../db/schema";

type Environment = Record<string, string | undefined>;

export function localTarget(env: Environment) {
  const webPort = env.PORT || "3000";
  const connectionString = env.DATABASE_URL;
  const url = URL.parse(connectionString ?? "");
  if (!connectionString || !url) return;
  const database = env.POSTGRES_DB ?? url.pathname.slice(1);
  const user = env.POSTGRES_USER ?? url.username;
  const port = env.POSTGRES_PORT ?? (url.port || "5432");
  if (env.NODE_ENV !== "development" ||
    ["RUNTIME_VERSION", "RUNTIME_SESSION", "RUNTIME_WEB", "RUNTIME_RUNNER", "COOLIFY_RESOURCE_UUID", "VERCEL"]
      .some(key => env[key] !== undefined) ||
    ![user, database].every(value => /^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$/.test(value)) ||
    ![port, webPort].every(value => /^[1-9]\d{0,4}$/.test(value) && Number(value) <= 65535) ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" || (url.port || "5432") !== port || url.username !== user || !url.password ||
    url.pathname !== "/" + database || url.href !== connectionString || url.search || url.hash) return;
  // pg would otherwise fall back to PGPORT when DATABASE_URL omits its port.
  url.port = port;
  const host = "127.0.0.1:" + webPort;
  return { connectionString: url.href, database, user, port, webPort, host, origin: "http://" + host };
}

export function toolsConfig(env: Environment = process.env) {
  const target = localTarget(env);
  const key = env.ARENA_LOCAL_TOOLS_KEY;
  const identity = env.ARENA_LOCAL_DB_ID;
  if (target && env.ARENA_LOCAL_TOOLS === "1" && key && /^[a-f0-9]{64}$/.test(key) &&
      identity && /^\d+:\d+:\d+$/.test(identity) && env.BETTER_AUTH_URL === target.origin &&
      env.RACE_INTERNAL_ORIGIN === target.origin && env.RACE_STORAGE_MODE === "volume") {
    return { ...target, identity, key };
  }
}

export type ToolsConfig = NonNullable<ReturnType<typeof toolsConfig>>;

// Compare the container's own socket with the TCP connection. A cloned volume
// or a restarted cluster must be verified again by the launcher.
export const identitySql = `
  select c.system_identifier::text || ':' || d.oid::text || ':' ||
    (extract(epoch from pg_postmaster_start_time()) * 1000000)::bigint::text as identity
  from pg_control_system() c, pg_database d
  where d.datname = current_database() and current_setting('server_version_num')::int / 10000 = 17
    and exists (select 1 from public.runtime_state where id = 1 and request_id is null)
    and not exists (select 1 from public.runtime_deployment)
    and to_regclass('public."user"') is not null and to_regclass('public.races') is not null
    and to_regclass('public.point_ledger') is not null and to_regclass('public.session') is not null`;

export async function checkDatabase(client: ClientBase, config: ToolsConfig) {
  const { rows } = await client.query(identitySql + " and current_database()=$1 and current_user=$2",
    [config.database, config.user]);
  if (rows.length !== 1 || rows[0].identity !== config.identity) throw new Error("Unknown local database");
}

// Every new business connection (including runner retries) must still reach
// the cluster verified at startup. Normal dev and managed pools are unchanged.
export function localPoolOptions() {
  if (process.env.NODE_ENV !== "development" || process.env.ARENA_LOCAL_TOOLS !== "1") return {};
  return { onConnect: async (client: ClientBase) => {
    const config = toolsConfig();
    if (!config) throw new Error("Missing local configuration");
    await checkDatabase(client, config);
  } };
}

export const launchId = (config: ToolsConfig) => createHash("sha256").update(config.key).digest("hex");

export async function releaseSpectators(client: Client, config: ToolsConfig) {
  const result = await client.query("delete from devtools.crowd_owner where launch=$1", [launchId(config)]);
  if (result.rowCount) await clearSpectatorSessions(client);
}

async function clearSpectatorSessions(client: Client) {
  await client.query(`
    delete from public.session s using devtools.spectators p
    where s.id=p.session_id and s.user_id=p.user_id and s.token like 'local-%'`);
}

type Mode = "prepare" | "read" | "write";
type Database = ReturnType<typeof drizzle<typeof schema>>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function installClock(client: Client) {
  await client.query(`
    create table devtools.clock (
      id int primary key check(id=1), launch text not null, version bigint not null default 1,
      real_ms bigint not null, race_ms bigint not null,
      rate int not null check(rate in (0,1,2)), speed int not null check(speed in (1,2)),
      advancing boolean not null default false, resetting boolean not null default false,
      first_round bigint, publication_deadline timestamptz
    );
    create function devtools.race_time(sample timestamptz) returns timestamptz
      language sql stable as $$
      select to_timestamp((race_ms + greatest(0, floor(extract(epoch from sample)*1000) - real_ms)*rate)/1000.0)
      from devtools.clock where id=1
      $$;
    update devtools.schema_version set version=6`);
}

async function guardDatabase(client: Client, config: ToolsConfig, mode: Mode) {
  await checkDatabase(client, config);
  if (mode !== "read") {
    const locked = await client.query("select id from public.runtime_state where id=1 and request_id is null for share");
    if (locked.rowCount !== 1) throw new Error("Deployment in progress");
  }
  if (mode === "prepare") {
    // Check the arena columns before creating any development objects.
    await client.query(`
      select id, points from public."user" limit 0;
      select round_number, status from public.races limit 0;
      select user_id, balance_after from public.point_ledger limit 0;
      select user_id, expires_at from public.session limit 0`);
    const { rows } = await client.query("select to_regnamespace('devtools') as namespace");
    if (!rows[0].namespace) await client.query(`
      create schema devtools;
      create table devtools.schema_version (version integer primary key);
      insert into devtools.schema_version values (1);
      create table devtools.commands (
        request_id uuid primary key, action text not null, result jsonb not null,
        created_at timestamptz not null default clock_timestamp()
      )`);
  }
  const { rows } = await client.query("select version from devtools.schema_version");
  if (rows.length !== 1) throw new Error("Unsupported devtools schema");
  if (mode === "prepare" && rows[0].version === 1) {
    await client.query(`
      create table devtools.accounts (
        user_id text primary key references public."user"(id) on delete cascade,
        role text not null check (role in ('user', 'admin')),
        kind text not null check (kind in ('operator', 'spectator')),
        active boolean not null default true,
        created_at timestamptz not null default clock_timestamp()
      );
      create table devtools.logins (
        browser_hash text primary key, launch text not null,
        session_id text unique not null references public.session(id) on delete cascade
      );
      create view devtools.registered as
        select a.* from devtools.accounts a join public."user" u on u.id=a.user_id
        where a.active and a.role=u.role and u.id like 'local-%'
          and not u.email_verified and u.email=u.id || '@arena.invalid'
          and not exists (select 1 from public.account where user_id=u.id);
      update devtools.schema_version set version=2`);
    rows[0].version = 2;
  }
  if (mode === "prepare" && rows[0].version === 2) {
    await client.query(`
      create table devtools.spectators (
        user_id text primary key references devtools.accounts(user_id) on delete cascade,
        session_id text unique references public.session(id) on delete set null
      );
      create table devtools.crowd_owner (
        id int primary key check(id=1), launch text not null
      );
      update devtools.schema_version set version=3`);
    rows[0].version = 3;
  }
  if (mode === "prepare" && rows[0].version === 3) {
    await client.query(`
      alter table devtools.crowd_owner add column reservation jsonb, add column last_bet jsonb;
      update devtools.schema_version set version=4`);
    rows[0].version = 4;
  }
  if (mode === "prepare" && rows[0].version === 4) {
    await client.query(`
      alter table devtools.commands add column auto_scope jsonb;
      alter table devtools.crowd_owner add column automation jsonb,
        add column auto_revision uuid not null default gen_random_uuid(), add column auto_last uuid;
      update devtools.schema_version set version=5`);
    rows[0].version = 5;
  }
  if (mode === "prepare" && rows[0].version === 5) {
    await installClock(client);
    rows[0].version = 6;
  }
  if (mode === "prepare" && rows[0].version === 6) {
    await client.query(`
      alter table devtools.clock add column next_race jsonb, add column scenario_race uuid,
        add column scenario text check (scenario in ('cancel','allOut'));
      update devtools.schema_version set version=7`);
    rows[0].version = 7;
  }
  if (mode === "prepare" && rows[0].version === 7) {
    await client.query(`
      create table devtools.prepared_items (
        user_id text not null references devtools.accounts(user_id) on delete cascade,
        item_id text not null, request_id uuid not null references devtools.commands(request_id),
        purchased boolean not null, primary key (user_id,item_id),
        foreign key (user_id,item_id) references public.collection_ownership(user_id,item_id) on delete cascade
      );
      create table devtools.records (
        user_id text primary key references devtools.accounts(user_id) on delete cascade,
        request_id uuid not null references devtools.commands(request_id),
        results text not null check (results ~ '^[WL]{1,200}$'),
        after_round bigint not null, prepared_at timestamptz not null default clock_timestamp()
      );
      update devtools.schema_version set version=8`);
    rows[0].version = 8;
  }
  if (mode === "prepare") {
    await client.query(`
      create unique index if not exists local_pending_move on devtools.commands ((true))
        where result @> '{"pendingMove":true}';
      create unique index if not exists local_discard on devtools.commands((result->>'userId'), (result->>'raceId'))
        where action='golden.discard';
      create or replace view devtools.decisions as
        select b.user_id, b.status::text, b.settled_at, r.round_number, 0 as ordinal
        from public.bets b join public.races r on r.id=b.race_id
        where b.status in ('WON','LOST') and r.status <> 'CANCELLED' and r.result_reason is null
        union all
        select d.user_id, case substr(d.results,i,1) when 'W' then 'WON' else 'LOST' end,
          d.prepared_at, d.after_round, i
        from devtools.records d join devtools.registered a using(user_id),
          generate_series(1,length(d.results)) i where a.kind='operator'`);
  }
  if (mode === "prepare" && rows[0].version === 8) {
    await client.query(`
      create table devtools.reset_journal (
        id int primary key check(id=1), request_id uuid not null, binding text not null,
        directory text not null, committed boolean not null default false
      );
      create function devtools.reject_write() returns trigger language plpgsql as $$
      begin
        raise exception 'Local reset in progress. Restart pnpm dev:tools for recovery.';
      end;
      $$;
      update devtools.schema_version set version=9`);
  } else if (rows[0].version !== 9) throw new Error("Unsupported devtools schema");
  if (mode === "prepare") {
    const changed = await client.query(`
      insert into devtools.crowd_owner(id,launch) values (1,$1)
      on conflict (id) do update set launch=excluded.launch, reservation=null, last_bet=null,
        automation=null, auto_revision=gen_random_uuid(), auto_last=null
      where crowd_owner.launch<>excluded.launch`, [launchId(config)]);
    if (changed.rowCount) await clearSpectatorSessions(client);
  }
}

export async function withLocalDatabase<T>(config: ToolsConfig, mode: Mode,
  work: (client: Client, tx: Transaction) => Promise<T>) {
  const client = new Client({
    connectionString: config.connectionString, connectionTimeoutMillis: 2000, statement_timeout: 2500,
    idle_in_transaction_session_timeout: 5000,
  });
  client.on("error", () => {});
  try {
    await client.connect();
    // Drizzle and the auth adapter share this exact connection and commit boundary.
    return await drizzle(client, { schema }).transaction(async tx => {
      await guardDatabase(client, config, mode);
      return work(client, tx);
    }, { accessMode: mode === "read" ? "read only" : "read write" });
  } finally {
    // Closing also rolls back an incomplete preparation or command.
    await client.end();
  }
}
