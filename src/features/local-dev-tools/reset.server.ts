import "server-only";

import { accountPanel } from "@/shared/local-dev/accounts.server";
import { launchId, withLocalDatabase, type ToolsConfig } from "@/shared/local-dev/database";
import type { ResetAction } from "@/shared/local-dev/reset";
import { confirmed, proof, resetNotice, resetScope } from "@/shared/local-dev/reset-server";
import { resizePool } from "./crowd-store.server";
import { crowdStatus } from "./crowd.server";
import { guardPanelCommand } from "./clock.server";
import { EditError } from "./editor";
import { operatorScope } from "./faults";

export async function resetPanel(config: ToolsConfig, headers: Headers, csrf: string,
  command: ResetAction & { requestId: string }) {
  const { target, requestId } = command;
  const root = process.env.RACE_VOLUME_DIR;
  if (!root) throw new Error("Missing replay directory");
  return withLocalDatabase(config, "write", async (client, tx) => {
    await guardPanelCommand(client, config);
    // Lock the owner before the wallets, like spectator dispatch. Drain existing
    // writes before rechecking the browser, account set and open transactions.
    const { rows: [owner] } = await client.query(
      "select automation, reservation from devtools.crowd_owner where launch=$1 for update", [launchId(config)]);
    if (!owner) throw new Error("Owner changed");
    if (command.op === "confirm") await client.query(`
      lock table public."user", public.session, public.account, devtools.accounts, devtools.spectators,
        public.bets, public.marquee_order, public.achievement_reaction in share row exclusive mode`);
    const { login, externalScope } = await accountPanel(client, config, headers, csrf);
    const { summary, digest, ids, accounts } = await resetScope(client, config, root, target, login?.user.id);
    const context = [csrf, login ? operatorScope(login.session.token) : externalScope ?? "guest", digest];
    if (command.op === "confirm" && !confirmed(config.key, context, command.confirmation)) {
      throw new EditError("확인 시간이 지났거나 대상이 변경됐습니다. 범위를 다시 확인하세요.");
    }
    if (target === "self" && (!login || ids.length !== 1)) throw new EditError("내 테스트 계정으로 로그인하세요.");
    if (target === "spectators" && !ids.length) throw new EditError("초기화할 가상 계정이 없습니다.");
    if (command.op === "preview") {
      const expires = Date.now() + 30_000;
      return { preview: { ...summary, expires, confirmation: proof(config.key, context, expires) } };
    }

    if (target === "all") {
      await client.query("insert into devtools.commands(request_id,action,result) values ($1,'reset.all','{}')", [requestId]);
      await client.query("select pg_notify('arena_local_reset',$1)",
        [resetNotice(config, requestId, digest, Number(command.confirmation.slice(0, 13)))]);
      return { restarting: true };
    }
    const unsettled = await client.query(`
      select 1 from public.bets where user_id=any($1) and status='PENDING'
      union all select 1 from public.marquee_order where user_id=any($1) and status in ('WAITING','ACTIVE')
      union all select 1 from public.achievement_reaction r
        where user_id=any($1) and golden and broadcast_at is null
          and (exists (select 1 from public.races g where g.id=r.race_id and g.status not in ('FINISHED','CANCELLED'))
            or exists (select 1 from devtools.commands d where d.action='golden.discard'
              and d.result->>'userId'=r.user_id and d.result->>'raceId'=r.race_id::text))
          and not exists (select 1 from public.point_ledger l where l.user_id=r.user_id
            and l.reference_id=r.race_id::text and l.type='LOCAL_GOLDEN_REFUND')
      limit 1`, [ids]);
    if (unsettled.rowCount) {
      throw new EditError("미정산 거래가 있습니다. 대기 광고는 전광판에서 취소하고 베팅 정산과 송출 완료를 기다리세요.");
    }
    if (target === "spectators") {
      const status = await crowdStatus(client);
      if (owner.automation || owner.reservation || status.online || status.pending ||
          status.reactions?.pending || status.marquee.last?.pending) {
        throw new EditError("자동 참여·베팅 예약을 중지하고 관중 전체 퇴장 후 다시 확인하세요.");
      }
    }
    // Retire, never unlink or reassign historical ledger and settlement rows.
    await client.query("delete from public.session where user_id=any($1)", [ids]);
    await client.query("update devtools.accounts set active=false where user_id=any($1)", [ids]);
    if (target === "self") {
      const { cookies } = await accountPanel(client, config, headers, csrf,
        { action: "create", role: accounts[0].role, requestId });
      await client.query("update devtools.commands set action='reset.self' where request_id=$1", [requestId]);
      return { cookies };
    }
    await client.query("delete from devtools.spectators where user_id=any($1)", [ids]);
    await client.query("update devtools.crowd_owner set last_bet=null, auto_last=null, auto_revision=gen_random_uuid()");
    await resizePool(client, tx, [], accounts.filter(a => a.pooled).length);
    await client.query("insert into devtools.commands(request_id,action,result) values ($1,'reset.spectators',$2)",
      [requestId, { retired: ids.length }]);
    return {};
  });
}
