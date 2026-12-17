import "server-only";

import { randomInt, randomUUID } from "node:crypto";
import type { Client } from "pg";
import { inventoryCatalog, onSale } from "@/entities/collection/catalog";
import { changePoints, type WalletTransaction } from "@/entities/wallet/ledger";
import { collectionEquipment, collectionOwnership, user } from "@/shared/db/schema";
import { readGameClock } from "@/shared/local-dev/clock-db";
import { localToken } from "@/shared/local-dev/session";
import { ensureProfile } from "@/shared/nickname/profile.server";
import type { PoolEntry } from "./crowd";

export async function readPool(client: Client) {
  const { rows } = await client.query<PoolEntry & { sessionId: string | null; token: string | null }>(`
    select p.user_id as "userId", s.id is not null as online, s.id as "sessionId", s.token
    from devtools.spectators p join devtools.registered a using(user_id)
    left join public.session s on s.id=p.session_id and s.user_id=p.user_id
      and s.expires_at > (clock_timestamp() at time zone 'UTC') and s.token like 'local-%'
    where a.kind='spectator' and a.role='user'
    order by a.created_at, a.user_id`);
  return rows;
}

async function createSpectators(client: Client, tx: WalletTransaction, count: number) {
  if (!count) return;
  const now = new Date((await readGameClock(tx)).gameMs);
  const items = inventoryCatalog.filter(item => onSale(item, now));
  const choose = (kind: "avatar" | "title") => {
    const choices = items.filter(item => item.kind === kind);
    return choices[randomInt(choices.length)].id;
  };
  const outfits = Array.from({ length: count }, () => ({
    userId: "local-" + randomUUID(), avatar: choose("avatar"), title: choose("title"),
  }));
  await tx.insert(user).values(outfits.map(({ userId: id }) => ({ id, name: "가상 관중", email: id + "@arena.invalid" })));
  await client.query(`insert into devtools.accounts(user_id, role, kind)
    select unnest($1::text[]), 'user', 'spectator'`, [outfits.map(item => item.userId)]);
  await tx.insert(collectionOwnership).values(outfits.flatMap(({ userId, avatar, title }) =>
    [{ userId, itemId: avatar, acquiredAt: now }, { userId, itemId: title, acquiredAt: now }]));
  await tx.insert(collectionEquipment).values(outfits);
  for (const { userId } of outfits) {
    await ensureProfile(tx, userId);
    await changePoints(tx, {
      userId, type: "LOCAL_ADJUSTMENT", referenceId: userId, description: "가상 관중 초기 포인트",
      amount: 100, direction: "credit", createdAt: now,
    });
  }
}

export async function moveSpectators(client: Client, entering: boolean, targets: string[]) {
  if (!targets.length) return;
  if (!entering) {
    await client.query(`
      delete from public.session s using devtools.spectators p
      where p.user_id=any($1) and s.id=p.session_id and s.user_id=p.user_id and s.token like 'local-%'`, [targets]);
    return;
  }
  const joined = await client.query(`
    with issued as (
      insert into public.session(id, user_id, token, updated_at, expires_at)
      select gen_random_uuid()::text, a.user_id, i.token, clock_timestamp() at time zone 'UTC', (clock_timestamp() at time zone 'UTC') + interval '1 day'
      from unnest($1::text[], $2::text[]) i(user_id, token)
      join devtools.registered a using(user_id) join devtools.spectators p using(user_id)
      where a.kind='spectator' and a.role='user' and p.session_id is null
      returning id, user_id
    )
    update devtools.spectators p set session_id=i.id from issued i where p.user_id=i.user_id`,
  [targets, targets.map(() => localToken())]);
  if (joined.rowCount !== targets.length) throw new Error("Spectator registration changed");
}

// Removing a pool slot only ends its session. Reuse previously provisioned
// accounts (including their wallet and equipment) before creating more.
export async function resizePool(client: Client, tx: WalletTransaction, pool: PoolEntry[], count: number) {
  if (count < pool.length) {
    const removed = [...pool].sort((a, b) => Number(b.online) - Number(a.online)).slice(count).map(p => p.userId);
    await moveSpectators(client, false, removed);
    await client.query("delete from devtools.spectators where user_id=any($1)", [removed]);
  } else if (count > pool.length) {
    const needed = count - pool.length;
    const spare = `select a.user_id from devtools.registered a left join devtools.spectators p using(user_id)
      where a.kind='spectator' and a.role='user' and p.user_id is null order by a.created_at, a.user_id limit $1`;
    const existing = await client.query(spare, [needed]);
    await createSpectators(client, tx, needed - existing.rows.length);
    await client.query("insert into devtools.spectators(user_id) " + spare, [needed]);
  }
}
