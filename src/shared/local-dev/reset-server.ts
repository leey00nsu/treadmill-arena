import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { lstat, readdir, realpath } from "node:fs/promises";
import type { Client } from "pg";
import type { ToolsConfig } from "./database";
import type { ResetTarget } from "./reset";

const hash = (input: unknown) => createHash("sha256").update(JSON.stringify(input)).digest("hex");

export function proof(key: string, context: string[], expires = Date.now() + 30_000) {
  return expires + "." + createHmac("sha256", key).update(JSON.stringify([expires, ...context])).digest("hex");
}

export function confirmed(key: string, context: string[], token: string, now = Date.now()) {
  if (!/^\d{13}\.[0-9a-f]{64}$/.test(token)) return false;
  const expires = Number(token.slice(0, 13));
  return now < expires && expires <= now + 30_000 &&
    timingSafeEqual(Buffer.from(token), Buffer.from(proof(key, context, expires)));
}

export async function directoryId(root: string) {
  const stat = await lstat(root, { bigint: true });
  if (!stat.isDirectory() || await realpath(root) !== root) throw new Error("Unsafe local replay directory");
  return stat.dev + ":" + stat.ino;
}

// The launcher independently recomputes the full target after the two children exit.
// Never send user IDs, session IDs or individual balances to the preview UI.
export async function resetScope(client: Client, config: ToolsConfig, root: string, target: ResetTarget, userId?: string) {
  const { rows: accounts } = await client.query<{ id: string; role: "admin" | "user"; pooled: boolean }>(`
    select u.id, u.role, u.points, a.kind, p.user_id is not null as pooled
    from public."user" u left join devtools.registered a on a.user_id=u.id
      left join devtools.spectators p on p.user_id=a.user_id
    where $1='all' or ($1='self' and a.kind='operator' and u.id=$2)
      or ($1='spectators' and a.kind='spectator' and a.role='user')
    order by u.id`, [target, userId]);
  const ids = accounts.map(a => a.id);
  const { rows: [counts] } = await client.query(`
    select (select count(*)::int from public.achievement_reaction r
      join public.races g on g.id=r.race_id
      where r.user_id=any($1) and r.golden and r.broadcast_at is null
        and g.status in ('FINISHED','CANCELLED')
        and not exists (select 1 from public.point_ledger p where p.user_id=r.user_id
          and p.type='LOCAL_GOLDEN_REFUND' and p.reference_id=r.race_id::text)) as unresolved,
      (select count(*)::int from public.point_ledger where user_id=any($1)) as entries,
      (select count(*)::int from public.session where user_id=any($1)) as sessions,
      (select md5(string_agg(id,',' order by id)) from public.session where user_id=any($1)) as cookies,
      (select count(*)::int from public.races) as races,
      (select max(round_number) from public.races) as last,
      (select count(*)::int from public.account where user_id=any($1)) as links`, [ids]);
  const directory = await directoryId(root);
  const files = target === "all" ? (await readdir(root)).sort() : [];
  const { entries, sessions, races } = counts;
  const summary = { unresolved: counts.unresolved, accounts: ids.length, entries, sessions, races, replays: files.length,
    database: config.database, port: config.port, root };
  return { accounts, ids, summary, directory,
    digest: hash([config.identity, target, accounts, counts, summary, directory, files]) };
}

// Only a notification signed by this launch can cause a restart. PostgreSQL
// publishes NOTIFY after the request transaction commits and never replays it.
export function resetNotice(config: ToolsConfig, id: string, digest: string, expires: number) {
  return [id, digest, proof(config.key, ["restart", id, digest], expires)].join("/");
}

export function readNotice(config: ToolsConfig, payload: string) {
  const [id, digest, token, extra] = payload.split("/");
  if (extra === undefined && /^[a-f0-9-]{36}$/.test(id) && /^[a-f0-9]{64}$/.test(digest) &&
      confirmed(config.key, ["restart", id, digest], token)) return { id, digest, token };
}
