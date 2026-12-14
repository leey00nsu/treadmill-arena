import "server-only";

import { randomUUID } from "node:crypto";
import { adminAction } from "@/shared/db/schema";
import { AdminWriteError, withAdminAction, type AdminLogin } from "../admin/action.server";
import { pointTypes, type AdminPointReceipt, type AdminPointRequest } from "../admin/types";
import { changePoints, signedAmount, type WalletDatabase } from "./ledger";

function receipt(action: typeof adminAction.$inferSelect): AdminPointReceipt {
  const { id, ledgerId, targetId, occurredAt, beforePoints, afterPoints } = action;
  if (ledgerId === null || beforePoints === null || afterPoints === null) throw new Error("Missing point adjustment");
  return {
    actionId: id, ledgerId: String(ledgerId), targetId, occurredAt: occurredAt.toISOString(), beforePoints, afterPoints,
  };
}

export function adjustAdminPoints(
  db: WalletDatabase, login: AdminLogin, request: AdminPointRequest,
): Promise<AdminPointReceipt> {
  const { targetId, direction, amount, expectedPoints } = request;
  const delta = signedAmount(request);
  return withAdminAction(db, login, "POINTS", request, async ({ tx, account, previous, audit }) => {
    // A later trade must never alter the receipt returned for a lost response.
    if (previous) {
      if (previous.beforePoints !== expectedPoints || previous.afterPoints !== expectedPoints + delta) {
        throw new AdminWriteError("KEY_CONFLICT");
      }
      return receipt(previous);
    }
    if (account.points !== expectedPoints) throw new AdminWriteError("STALE_BALANCE");
    const actionId = randomUUID();
    const type = direction === "credit" ? "ADMIN_CREDIT" : "ADMIN_DEBIT";
    const change = await changePoints(tx, {
      userId: targetId, type, direction, amount, referenceId: actionId,
      description: pointTypes[type], createdAt: audit.occurredAt,
    });
    if (!change.applied) throw new Error("Unexpected admin ledger entry");
    const [action] = await tx.insert(adminAction).values({
      ...audit, id: actionId, kind: "POINTS", ledgerId: BigInt(change.entry.id),
      beforePoints: account.points, afterPoints: change.points,
    }).returning();
    return receipt(action);
  });
}
