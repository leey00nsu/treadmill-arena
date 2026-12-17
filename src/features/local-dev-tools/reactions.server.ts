import "server-only";

import { createHash, randomInt } from "node:crypto";
import type { Client } from "pg";
import { recoverGolden, type UnsentGolden } from "@/entities/wallet/local-golden";
export type { UnsentGolden } from "@/entities/wallet/local-golden";
import { GOLDEN_CHEER_PRICE, isPositivePhrase } from "@/shared/cheers";
import { launchId, withLocalDatabase, type ToolsConfig } from "@/shared/local-dev/database";
import { audienceSeatOrder, seatAudience, type AudiencePlacement } from "../arena-playback/audience";
import { seats } from "../arena-playback/seating";
import { raceFeed, readCurrentRace, receiveCheer } from "../race-lifecycle/current.server";
import { readPool } from "./crowd-store.server";
import { EditError } from "./editor";
import { liveRacers, planReactions, sendReactions, type ReactionBatch, type ReactionCommand } from "./reactions";

export type Subscription = ReturnType<typeof raceFeed.subscribeSpectator> & { token: string };
const priority = audienceSeatOrder(seats);

// Use the common admission order, without a particular browser's self-seat override.
export function placeSpectators(previous?: AudiencePlacement) {
  return seatAudience(raceFeed.audienceMembers(), undefined, priority, previous);
}

export async function prepareReactions(client: Client, command: ReactionCommand, viewers: Map<string, Subscription>,
  placement: AudiencePlacement, pool: Awaited<ReturnType<typeof readPool>>) {
  const { race, serverTime } = await readCurrentRace(client);
  if (!race || race.id !== command.raceId) throw new EditError("경기가 변경됐습니다. 대상을 다시 확인하세요.");
  const bets = new Map<string, string>();
  if (command.target === "bet") {
    const { rows } = await client.query<{ user_id: string; racer_id: string }>(`
      select b.user_id, e.racer_id from devtools.spectators p join public.bets b using(user_id)
      join public.race_entries e on e.id=b.entry_id and e.race_id=b.race_id
      where b.race_id=$1 and b.status='PENDING'`, [race.id]);
    for (const row of rows) bets.set(row.user_id, row.racer_id);
  }
  const senders = pool.flatMap(({ userId, token }) => {
    const viewer = viewers.get(userId);
    const key = viewer?.member.key;
    if (!key || viewer.token !== token) return [];
    const index = placement.seats.findIndex(member => member?.key === key);
    const section = seats[index]?.section ?? placement.waiting.get(key);
    return section ? [{ userId, key, section, bet: bets.get(userId) }] : [];
  });
  const batch = planReactions(command, race.roundNumber, liveRacers(race, serverTime), senders, randomInt);
  await client.query("update devtools.commands set result=$2 where request_id=$1",
    [command.requestId, { ...batch.result, raceId: race.id, pending: batch.remaining.length }]);
  return batch;
}

// Commit the command key before the independent domain transactions. A lost
// response must never cause another broadcast, even after the owner restarts.
export function dispatchReactions(config: ToolsConfig, batch: ReactionBatch, viewers: Map<string, Subscription>,
  onDiscard: (receipt: UnsentGolden) => void) {
  return withLocalDatabase(config, "write", async client => {
    const owner = await client.query("select id from devtools.crowd_owner where launch=$1 for update", [launchId(config)]);
    if (!owner.rowCount) throw new Error("Spectator owner changed");
    const active = new Map<string, string>();
    for (const { userId, token } of await readPool(client)) {
      const viewer = viewers.get(userId);
      if (viewer?.member.key && viewer.token === token) active.set(userId, viewer.member.key);
    }
    const { requestId, raceId } = batch.command;
    const { race, serverTime, clock } = await readCurrentRace(client);
    const sample = performance.now();
    const now = () => +serverTime + (performance.now() - sample) * (clock?.rate ?? 1);
    if (race?.id !== raceId || race.status !== "RACING") batch = { ...batch, due: 0 };
    if (now() < batch.due && batch.remaining.every(item => active.get(item.userId) === item.key)) return batch;
    const next = await sendReactions(batch, active, now, async ({ userId, racerId, phrase }) => {
      const { token, member } = viewers.get(userId)!;
      const input = { requestId, raceId, racerId, phrase, proof: member.proof };
      if (batch.command.op === "golden") {
        if (!isPositivePhrase(phrase)) throw new Error("Invalid golden phrase");
        const scope = createHash("sha256").update("wallet:" + token).digest("base64url");
        const { body } = await receiveCheer({ userId, token, scope },
          { ...input, golden: true, expectedPrice: GOLDEN_CHEER_PRICE, scope },
          () => onDiscard({ userId, requestId, raceId }));
        return "code" in body ? body.code : "OK";
      }
      const { body } = await receiveCheer({ userId, token }, input);
      return "code" in body ? body.code : "OK";
    });
    await client.query("update devtools.commands set result=$2 where request_id=$1",
      [requestId, { ...next.result, raceId, pending: next.remaining.length }]);
    return next;
  });
}

export async function rememberDrops(config: ToolsConfig, receipts: UnsentGolden[]) {
  await withLocalDatabase(config, "write", async client => {
    await client.query(`insert into devtools.commands(request_id,action,result)
      select gen_random_uuid(),'golden.discard',item from jsonb_array_elements($1::jsonb) item
      on conflict do nothing`, [JSON.stringify(receipts)]);
  });
}

export async function refundUnsent(config: ToolsConfig, receipts: UnsentGolden[]) {
  await rememberDrops(config, receipts);
  await withLocalDatabase(config, "write", async (client, tx) => {
    const owner = await client.query("select id from devtools.crowd_owner where launch=$1 for update", [launchId(config)]);
    if (!owner.rowCount) throw new Error("Spectator owner changed");
    await recoverGolden(client, tx);
  });
}

export async function goldenStatus(client: Client, { raceId, requestId }: ReactionCommand) {
  const { rows } = await client.query<{ sent: number; refunded: number }>(`
    select count(r.broadcast_at)::int as sent, count(l.id)::int as refunded
    from public.achievement_reaction r
    left join public.point_ledger l on l.user_id=r.user_id and l.reference_id=r.race_id::text
      and l.type='LOCAL_GOLDEN_REFUND'
    where r.race_id=$1 and r.request_id=$2 and r.golden`, [raceId, requestId]);
  return rows[0];
}
