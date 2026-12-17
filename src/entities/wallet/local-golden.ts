import type { Client } from "pg";
import { GOLDEN_CHEER_PRICE } from "../../shared/cheers";
import { changePoints, type WalletTransaction } from "./ledger";

export type UnsentGolden = { userId: string; raceId: string; requestId: string };

// Discard evidence commits before the financial transaction. A process crash
// between them leaves a retryable row. Absence of broadcast_at is insufficient.
export async function recoverGolden(client: Client, tx: WalletTransaction) {
  const { rows } = await client.query<UnsentGolden>(`
    select r.user_id as "userId", r.race_id as "raceId", r.request_id as "requestId"
    from devtools.commands d
    join public.achievement_reaction r on d.result->>'userId'=r.user_id
      and d.result->>'raceId'=r.race_id::text and d.result->>'requestId'=r.request_id::text
    join devtools.accounts a on a.user_id=r.user_id and a.kind='spectator' and a.role='user'
    join devtools.commands c on c.request_id=r.request_id and c.action='reaction.golden'
    join public.point_ledger l on l.user_id=r.user_id and l.reference_id=r.race_id::text
      and l.type='GOLDEN_CHEER' and l.amount=$1
    where d.action='golden.discard' and r.golden and r.broadcast_at is null
      and not exists (select 1 from public.point_ledger p where p.user_id=r.user_id
        and p.reference_id=r.race_id::text and p.type='LOCAL_GOLDEN_REFUND')
    order by r.user_id for update of r`, [-GOLDEN_CHEER_PRICE]);
  if (!rows.length) return;
  // Startup recovery runs after restoreClock, before the launcher enables
  // toolsConfig in its children. This transaction already verified devtools.
  const { rows: [sample] } = await client.query<{ at: Date }>("select devtools.race_time(statement_timestamp()) as at");
  for (const { userId, raceId } of rows) {
    await changePoints(tx, {
      userId, type: "LOCAL_GOLDEN_REFUND", referenceId: raceId, description: "가상 관중 황금 확성기 미송출 반환",
      amount: GOLDEN_CHEER_PRICE, direction: "credit", createdAt: sample.at,
    });
  }
}
