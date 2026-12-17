import { eq, sql } from "drizzle-orm";
import type { WalletTransaction } from "../../entities/wallet/ledger";
import { assertClockOwner } from "../../shared/local-dev/clock-db";
import { runtimeSignal } from "../../shared/db/schema";
import { lockRuntime, type RuntimeState } from "./runtime";

export type Owner = { version: string; instanceId: string; session: number };
export type Runner = "local" | Owner;

// 세션 잠금은 감독 프로세스 전용 연결이 보유한다. 풀의 다른 연결은 관찰만 한다.
export async function sessionHeld(tx: WalletTransaction, version: string, session?: number) {
  const { rows } = await tx.execute(sql`select 1 from pg_locks
    where locktype='advisory' and granted and mode='ExclusiveLock'
    and database=(select oid from pg_database where datname=current_database())
    and classid=1734439526 and objsubid=2 and objid=hashtext(${version})::oid
    ${session === undefined ? sql`` : sql`and pid=${session}`}`);
  return rows.length === 1;
}

export async function ownsRace(tx: WalletTransaction, runner: Runner, state?: RuntimeState) {
  const runtime = state ?? await lockRuntime(tx);
  if (runner === "local") {
    await assertClockOwner(tx);
    return !runtime.deployment;
  }
  if (runtime.phase === "SWITCHING" || runtime.currentVersion !== runner.version) return false;
  const [row] = await tx.select().from(runtimeSignal).where(eq(runtimeSignal.role, "runner"));
  return row && row.version === runner.version && row.instanceId === runner.instanceId &&
    row.generation === runtime.generation && !row.stoppedAt && await sessionHeld(tx, runner.version, runner.session);
}
