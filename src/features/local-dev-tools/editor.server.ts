import "server-only";

import { sql } from "drizzle-orm";
import { inventoryCatalog } from "@/entities/collection/catalog";
import { readCollection } from "@/entities/collection/store";
import { changePoints, lockWallet, type WalletTransaction } from "@/entities/wallet/ledger";
import { collectionEquipment } from "@/shared/db/schema";
import { readGameClock } from "@/shared/local-dev/clock-db";
import type { EditAction } from "@/shared/local-dev/access";
import type { OperatorLogin } from "@/shared/local-dev/accounts.server";
import { operatorScope } from "./faults";
import { dataStatus, grantShopItem, prepareData } from "./data.server";
import { EditError, equipmentChoices, pointDelta } from "./editor";

export async function operatorEditor(tx: WalletTransaction, login?: OperatorLogin,
  command?: EditAction & { requestId: string }) {
  if (!login) {
    if (command) throw new Error("Missing operator");
    return null;
  }
  const userId = login.user.id;
  // Bind edits to the displayed login. No command accepts a target user ID.
  const scope = operatorScope(login.session.token);
  let now: Date;
  if (command) {
    if (command.scope !== scope) throw new Error("Operator changed");
    const account = await lockWallet(tx, userId);
    const active = await tx.execute(sql`
      select 1 from devtools.registered a join public.session s on s.user_id=a.user_id
      join devtools.logins l on l.session_id=s.id
      where a.kind='operator' and a.user_id=${userId} and s.token=${login.session.token}
      for share`);
    if (active.rowCount !== 1) throw new Error("Operator unavailable");
    now = new Date((await readGameClock(tx)).gameMs);
    const key = command.requestId;
    const reserved = await tx.execute(sql`
      insert into devtools.commands(request_id,action,result,created_at)
      values (${key}, ${command.action}, '{}'::jsonb, ${now.toISOString()}) on conflict do nothing`);
    if (!reserved.rowCount) throw new EditError("이미 처리한 요청입니다. 최신 상태를 확인하세요.");

    if (command.action === "fault") {
      if (command.mode === "expire") {
        await tx.execute(sql`update public.session set expires_at=clock_timestamp() at time zone 'UTC'
          where user_id=${userId} and token=${login.session.token}`);
      }
      const result = { userId, mode: command.mode, ...("fault" in command && { fault: command.fault }) };
      await tx.execute(sql`update devtools.commands set result=${result} where request_id=${key}`);
      if (command.mode === "expire") return null;
    } else if (command.action === "points" || (command.action === "data" && command.mode === "preset" &&
        (command.preset === "rich" || command.preset === "broke"))) {
      const delta = pointDelta(account, command.action === "points" ? command :
        { mode: "set", amount: command.preset === "rich" ? 10000 : 0 });
      if (delta) {
        const result = await changePoints(tx, {
          userId, type: "LOCAL_ADJUSTMENT", referenceId: key, description: "로컬 테스트 포인트 조정",
          direction: delta > 0 ? "credit" : "debit", amount: Math.abs(delta), createdAt: now,
        });
        if (!result.applied) throw new EditError("이미 처리한 거래입니다.");
      }
    } else if (command.action === "data") {
      await prepareData(tx, userId, key, command, account.lastDailyClaimAt, now);
    } else if (command.action === "nickname") {
      // Test operators can prepare another name during the usual seven-day cooldown.
      const updated = await tx.execute(sql`
        update public.player_profile set nickname=${command.nickname}, changed_at=${now.toISOString()}
        where user_id=${userId}`).catch(error => {
        if (error.cause?.constraint === "player_profile_nickname_unique") {
          throw new EditError("이미 사용 중인 닉네임입니다.");
        }
        throw error;
      });
      if (!updated.rowCount) throw new Error("Missing profile");
    } else {
      const { owned } = await readCollection(tx, login);
      const item = equipmentChoices(inventoryCatalog, owned, now).find(item => item.id === command.itemId);
      if (command.itemId && !item) throw new EditError("장착할 수 없는 상품입니다.");
      if (item?.grant) await grantShopItem(tx, userId, item.id, key, false, now);
      const change = item?.kind === "avatar" ? { avatar: item.id } : { title: item?.id ?? null };
      await tx.insert(collectionEquipment).values({ userId, ...change })
        .onConflictDoUpdate({ target: collectionEquipment.userId, set: change });
    }
  } else {
    now = new Date((await readGameClock(tx)).gameMs);
  }

  // This ordinary shop read also rechecks session expiry after any lock waits.
  const { points, equipped, owned } = await readCollection(tx, login);
  if (command && command.action !== "fault") {
    const result = { userId, points, equipped,
      ...(command.action === "data" && { preparation: { ...command, scope: undefined } }) };
    await tx.execute(sql`update devtools.commands set result=${result} where request_id=${command.requestId}`);
  }
  return { scope, points, equipped, data: await dataStatus(tx, userId, owned, now), items: equipmentChoices(inventoryCatalog, owned, now) };
}

export type EditorState = NonNullable<Awaited<ReturnType<typeof operatorEditor>>>;
