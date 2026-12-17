import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Client } from "pg";

// Recreate a second historical debit against a pending stake without replacing
// its original equipment snapshot or enabling top-ups through the current API.
export async function seedLegacyReceipt(
  client: Client, owner: { user: { id: string } }, raceId: string, amount: number, allIn = false,
) {
  const requestId = randomUUID();
  const result = await client.query(`
    with stake as (
      update bets set amount=amount+$3 where user_id=$1 and race_id=$2 and status='PENDING'
      returning user_id, race_id, entry_id
    ), pool as (
      update races set total_bet_pool=total_bet_pool+$3 from stake where id=stake.race_id
    ), entry as (
      update race_entries e set user_bet_pool=user_bet_pool+$3 from stake where e.id=stake.entry_id
      returning e.racer_id
    ), debit as (
      update "user" u set points=points-$3, reserved_payout=reserved_payout+3*$3
      from stake where u.id=stake.user_id returning u.id, u.points
    ), receipt as (
      insert into bet_receipts(user_id,request_id,race_id,racer_id,amount,all_in)
      select stake.user_id,$4,stake.race_id,entry.racer_id,$3,$5 from stake cross join entry
      returning request_id,accepted_at
    )
    insert into point_ledger(user_id,type,amount,balance_after,reference_id,description,created_at)
    select debit.id,'BET',-$3,debit.points,receipt.request_id::text,'경기 베팅',receipt.accepted_at
    from debit cross join receipt
  `, [owner.user.id, raceId, amount, requestId, allIn]);
  assert.equal(result.rowCount, 1);
  return requestId;
}
