import "server-only";

import { eq, sql } from "drizzle-orm";
import type { Client } from "pg";
import {
  createMarqueeStore, marqueeFingerprint, MarqueeError, type MarqueeLogin, type MarqueeRequest,
} from "@/entities/marquee/store.server";
import type { WalletTransaction } from "@/entities/wallet/ledger";
import { createDatabaseConnection } from "@/shared/db/connection";
import { marqueeReview, marqueeReviewCall } from "@/shared/db/schema";
import { launchId, withLocalDatabase, type ToolsConfig } from "@/shared/local-dev/database";
import { marqueePhrases } from "@/shared/local-dev/marquee";
import { marqueeInputError } from "@/shared/marquee-input";
import { marqueeService } from "../live-marquee/service.server";
import { EditError } from "./editor";
import { sendMarquee, type MarqueeBatch, type MarqueeCommand } from "./marquee";
import type { Subscription } from "./reactions.server";

export function marqueeViewers(viewers: Map<string, Subscription>) {
  const active = new Map<string, string>();
  for (const [id, viewer] of viewers) {
    if (viewer.member.key) active.set(id, viewer.member.key);
  }
  return active;
}

async function spectator(client: Client, id: string, token?: string) {
  const { rows } = await client.query<MarqueeLogin["session"]>(`
    select s.token, s.expires_at at time zone 'UTC' as "expiresAt"
    from devtools.spectators p join devtools.registered a using(user_id)
    join public.session s on s.id=p.session_id and s.user_id=p.user_id
    where p.user_id=$1 and a.kind='spectator' and a.role='user' and s.token like 'local-%'
      and ($2::text is null or s.token=$2) and s.expires_at > (clock_timestamp() at time zone 'UTC')
    for share of p,a,s`, [id, token]);
  if (rows[0]) return { user: { id }, session: rows[0] };
}

// Supply a transaction-private proof to the normal purchase checks. Neither
// the real approval cache nor the account's provider quota ever sees it.
async function mockPurchase(tx: WalletTransaction, login: MarqueeLogin, request: MarqueeRequest) {
  const key = { userId: login.user.id, fingerprint: marqueeFingerprint(request.message),
    model: "local-spectator", policy: "mock-approval" };
  const [{ id: callId }] = await tx.insert(marqueeReviewCall)
    .values({ ...key, requestId: request.requestId, outcome: "APPROVED" }).returning({ id: marqueeReviewCall.id });
  await tx.insert(marqueeReview).values({ ...key, callId, approvedUntil: sql`clock_timestamp() + interval '1 minute'` });
  await createMarqueeStore(tx).purchase(login, request, { ...key, callId });
  await tx.delete(marqueeReview).where(eq(marqueeReview.callId, callId));
  await tx.delete(marqueeReviewCall).where(eq(marqueeReviewCall.id, callId));
}

export async function saveMarquee(client: Client, batch: MarqueeBatch) {
  await client.query("update devtools.commands set result=$2 where request_id=$1",
    [batch.command.requestId, { ...batch.result, pending: batch.remaining.length }]);
}

export async function dispatchMarquee(config: ToolsConfig, batch: MarqueeBatch, viewers: Map<string, Subscription>,
  now: () => number) {
  const next = await sendMarquee(batch, marqueeViewers(viewers), now, async (item, review) => {
    const { userId, request } = item;
    const viewer = viewers.get(userId);
    if (!viewer || viewer.member.key !== item.key) return "departed";
    if (!marqueePhrases.includes(request.message) || marqueeInputError(request.message)) return "rejected";
    try {
      const login = await withLocalDatabase(config, "write", async (client, tx) => {
        const owner = await client.query("select id from devtools.crowd_owner where launch=$1 for share", [launchId(config)]);
        if (!owner.rowCount) throw new Error("Spectator owner changed");
        const account = await spectator(client, userId, viewer.token);
        if (account && review === "approve") await mockPurchase(tx, account, request);
        return account;
      });
      if (!login) return "departed";
      if (review === "approve") return "accepted";

      // Keep external I/O outside the owner transaction. The regular service
      // checks this same session both at claim and at purchase.
      const connection = createDatabaseConnection(config.connectionString);
      try {
        const result = await marqueeService(connection.db).submit(login, request);
        switch (result.code) {
          case "MESSAGE_REJECTED": return "rejected";
          case "REVIEW_LIMIT": return "limited";
          case "REVIEW_PENDING": return "delayed";
          case "REVIEW_UNAVAILABLE": return "failed";
          default: return result.order ? "accepted" : "failed";
        }
      } finally {
        await connection.close();
      }
    } catch (error) {
      if (error instanceof MarqueeError && error.code === "INSUFFICIENT_POINTS") return "poor";
      if (error instanceof MarqueeError && error.code === "LOGIN_REQUIRED") return "departed";
      throw error;
    }
  });
  await withLocalDatabase(config, "write", client => saveMarquee(client, next));
  return next;
}

export async function cancelMarquee(client: Client, tx: WalletTransaction,
  command: Extract<MarqueeCommand, { op: "cancel" }>) {
  const { rows } = await client.query<{ user_id: string }>(`
    select o.user_id from public.marquee_order o join devtools.commands c using(request_id)
    where c.action='marquee.submit' and o.id=$1 and o.status='WAITING'`, [command.orderId]);
  const login = rows[0] && await spectator(client, rows[0].user_id);
  if (!login) throw new EditError("대기 중인 가상 관중 광고만 취소할 수 있습니다. 입장 상태를 확인하세요.");
  try {
    await createMarqueeStore(tx).cancel(login, command.orderId);
  } catch (error) {
    if (error instanceof MarqueeError) throw new EditError("광고 상태가 변경됐습니다. 대기열을 다시 확인하세요.");
    throw error;
  }
  await client.query("update devtools.commands set result=$2 where request_id=$1",
    [command.requestId, { refunded: command.orderId }]);
}

export async function marqueeStatus(client: Client) {
  const { rows } = await client.query<{ id: string; nickname: string; message: string; status: "ACTIVE" | "WAITING";
    position: number; online: boolean }>(`
    select o.id, o.nickname, o.message, o.status, o.position, s.id is not null as online
    from (select *, (count(*) filter (where status='WAITING') over (order by sequence))::int as position
      from public.marquee_order where status in ('WAITING','ACTIVE')) o
    join devtools.commands c using(request_id) join devtools.registered a using(user_id)
    left join devtools.spectators p using(user_id)
    left join public.session s on s.id=p.session_id and s.user_id=p.user_id
      and s.expires_at > (clock_timestamp() at time zone 'UTC') and s.token like 'local-%'
    where c.action='marquee.submit' and a.kind='spectator' and a.role='user' order by o.sequence`);
  return rows;
}
