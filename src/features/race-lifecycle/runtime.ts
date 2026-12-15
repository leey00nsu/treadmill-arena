import { desc, eq, sql } from "drizzle-orm";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { bets, races, runtimeDeployment, runtimeSignal, runtimeState } from "../../shared/db/schema";
import { tickMarquee } from "../../entities/marquee/timeline";
import { DISPLAY_MS } from "../../shared/replay/timing";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type Deployment = typeof runtimeDeployment.$inferSelect;
export type RuntimeSignal = typeof runtimeSignal.$inferSelect;
export type RuntimeState = {
  phase: "ACTIVE" | "DRAINING" | "SWITCHING";
  generation: number;
  currentVersion: string | null;
  deployment: Deployment | null;
};

type Identity = { requestId: string; generation: number; targetVersion: string };
type Reason = "DEPLOY_FAILED" | "READINESS_FAILED" | "ROLLBACK_FAILED" | "UNKNOWN_RESULT";
export type RuntimeCommand =
  | { kind: "install"; requestId: string; expectedGeneration: 0; targetVersion: string }
  | { kind: "request"; requestId: string; expectedGeneration: number; targetVersion: string; currentVersion: string }
  | (Identity & (
    | { kind: "cancel" | "switch" }
    | { kind: "rollback"; reason: Reason }
    | { kind: "fail"; version: string; reason: Reason }
    | { kind: "activate" | "recover"; version: string; instances: Record<RuntimeSignal["role"], string> }
  ));

export type RuntimeResult = {
  outcome: "applied" | "replay" | "waiting" | "conflict";
  state: RuntimeState;
  // A replay can refer to an older generation. Never use its status as current authority.
  deployment: Deployment | null;
};

export const DRAIN_MS = 5 * 60_000;
export const drainExpired = (deadline: Date, now: Date) => now >= deadline;
export const SIGNAL_TTL_MS = 3000;

// 구 코드가 완료한 요청과 교체 전 취소·만료에는 보류 시각이 없다.
export function publicPending(d: Deployment | null) {
  return !!d?.publicStartedAt && !d.publicConfirmedAt;
}

export function publicRuntime(deployment: Pick<Deployment, "completedAt" | "status" | "targetVersion" | "previousVersion"> | null) {
  const phase: RuntimeState["phase"] = deployment?.completedAt ? "ACTIVE"
    : deployment?.status === "DRAINING" ? "DRAINING" : "SWITCHING";
  const version = deployment?.status === "SUCCEEDED" ? deployment.targetVersion : deployment?.previousVersion ?? null;
  return { phase, version };
}

function describe(deployment: Deployment | null): RuntimeState {
  const { phase, version: currentVersion } = publicRuntime(deployment);
  return { phase, currentVersion, generation: deployment?.generation ?? 0, deployment };
}

export async function readRuntimeState(db: Pick<Database, "select">): Promise<RuntimeState> {
  const [row] = await db.select({ deployment: runtimeDeployment }).from(runtimeState)
    .leftJoin(runtimeDeployment, eq(runtimeState.requestId, runtimeDeployment.requestId))
    .where(eq(runtimeState.id, 1));
  if (!row) throw new Error("Missing runtime state");
  return describe(row.deployment);
}

export async function runtimeClock(tx: Transaction) {
  const { rows: [row] } = await tx.execute<{ ms: number }>(sql`select floor(extract(epoch from clock_timestamp()) * 1000)::float8 as ms`);
  return new Date(row.ms);
}

async function update(tx: Transaction, id: string, change: Partial<Deployment>) {
  const [row] = await tx.update(runtimeDeployment).set(change).where(eq(runtimeDeployment.requestId, id)).returning();
  if (!row) throw new Error("Missing deployment");
  return describe(row);
}

async function expire(tx: Transaction, state: RuntimeState, now: Date) {
  const d = state.deployment;
  if (d?.status !== "DRAINING" || !d.deadlineAt || !drainExpired(d.deadlineAt, now)) return state;
  return update(tx, d.requestId, { status: "EXPIRED", reason: "DRAIN_TIMEOUT", completedAt: now });
}

// The first schedule has no race row to lock. Read the pointer in a new statement
// after acquiring the lock, so a waiting caller observes the preceding commit.
export async function lockRuntime(tx: Transaction) {
  await tx.execute(sql`select pg_advisory_xact_lock(1734439525, 1)`);
  const state = await readRuntimeState(tx);
  return state.phase === "DRAINING" ? expire(tx, state, await runtimeClock(tx)) : state;
}

export function canSwitch(
  race: Pick<typeof races.$inferSelect, "status" | "finishedAt" | "cancelledAt"> | undefined,
  pending: boolean, now: Date,
) {
  if (pending) return false;
  if (!race) return true;
  const end = race.status === "FINISHED" ? race.finishedAt : race.status === "CANCELLED" ? race.cancelledAt : null;
  return !!end && now.getTime() >= end.getTime() + DISPLAY_MS;
}

export async function boundary(tx: Transaction) {
  const [race] = await tx.select({
    status: races.status, finishedAt: races.finishedAt, cancelledAt: races.cancelledAt,
  }).from(races).orderBy(desc(races.roundNumber)).limit(1).for("update");
  // With no open round, even a pending bet from an earlier round must drain.
  const [pending] = await tx.select({ id: bets.id }).from(bets).where(eq(bets.status, "PENDING")).limit(1);
  const now = await runtimeClock(tx);
  return { now, safe: canSwitch(race, !!pending, now) };
}

export function signalsReady(
  signals: RuntimeSignal[], instances: Record<RuntimeSignal["role"], string>,
  generation: number, version: string, since: Date, now: Date,
) {
  return (["web", "runner"] as const).every(role => signals.some(s =>
    s.role === role && s.instanceId === instances[role] && s.generation === generation && s.version === version &&
    !s.stoppedAt && s.startedAt >= since && s.readyAt && s.readyAt >= s.startedAt && s.readyAt <= now &&
    now.getTime() - s.readyAt.getTime() < SIGNAL_TTL_MS));
}

// 감독 프로세스가 동일한 트랜잭션에서 소유권을 확인한 뒤 호출한다.
export function transitionRuntime(db: Pick<Database, "transaction">, command: RuntimeCommand): Promise<RuntimeResult> {
  return db.transaction(async tx => {
    const state = await lockRuntime(tx);
    const d = state.deployment;
    const { requestId, targetVersion } = command;
    const result = (outcome: RuntimeResult["outcome"], current = state, deployment = current.deployment) =>
      ({ outcome, state: current, deployment });
    const conflict = () => result("conflict");
    if (!requestId.trim() || !targetVersion.trim() || requestId.length > 128 || targetVersion.length > 128) return conflict();

    if (command.kind === "request" || command.kind === "install") {
      if (requestId.startsWith("resume:")) return conflict();
      const [prior] = await tx.select().from(runtimeDeployment).where(eq(runtimeDeployment.requestId, requestId));
      const previousVersion = command.kind === "request" ? command.currentVersion : null;
      if (prior) {
        return prior.generation === command.expectedGeneration + 1 && prior.targetVersion === targetVersion &&
          prior.previousVersion === previousVersion ? result("replay", state, prior) : conflict();
      }
      if (command.expectedGeneration !== state.generation || previousVersion !== state.currentVersion ||
          previousVersion === targetVersion) return conflict();
      if (command.kind === "install") {
        if (d || (await tx.select().from(runtimeSignal).limit(1)).length ||
            (await tx.select().from(runtimeDeployment).limit(1)).length ||
            (await tx.select({ id: races.id }).from(races).limit(1)).length ||
            !(await boundary(tx)).safe) return conflict();
      } else if (state.phase !== "ACTIVE" || publicPending(d)) return conflict();

      const now = await runtimeClock(tx);
      const [created] = await tx.insert(runtimeDeployment).values({
        requestId, generation: state.generation + 1, previousVersion, targetVersion, requestedAt: now,
        ...(command.kind === "install" ? { status: "SWITCHING" as const, switchingAt: now }
          : { status: "DRAINING" as const, deadlineAt: new Date(now.getTime() + DRAIN_MS) }),
      }).returning();
      await tx.update(runtimeState).set({ requestId }).where(eq(runtimeState.id, 1));
      return result("applied", describe(created));
    }

    if (!d || d.requestId !== requestId || d.generation !== command.generation || d.targetVersion !== targetVersion) {
      return conflict();
    }
    const apply = async (change: Partial<Deployment>) => result("applied", await update(tx, requestId, change));
    switch (command.kind) {
      case "cancel":
        if (d.status === "CANCELLED") return result("replay");
        if (d.status !== "DRAINING") return conflict();
        return apply({ status: "CANCELLED", reason: "CANCELLED", completedAt: await runtimeClock(tx) });
      case "switch": {
        if (d.status === "SWITCHING") return result("replay");
        if (d.status !== "DRAINING") return conflict();
        const { safe, now } = await boundary(tx);
        // Waiting for a wager's row lock can take us past the drain deadline.
        const checked = await expire(tx, state, now);
        if (checked !== state) return result("conflict", checked);
        if (!safe) return result("waiting");
        // Stop charging at the same DB boundary that sends viewers to the update screen.
        await tickMarquee(tx, { workerId: "runtime", stopping: true }, () => now);
        return apply({ status: "SWITCHING", switchingAt: now });
      }
      case "rollback":
        if (d.status === "ROLLING_BACK") return d.rollbackReason === command.reason ? result("replay") : conflict();
        if (!d.previousVersion || d.rollbackAt || (d.status !== "SWITCHING" && d.status !== "FAILED")) return conflict();
        return apply({ status: "ROLLING_BACK", rollbackReason: command.reason, rollbackAt: await runtimeClock(tx) });
      case "fail":
        if (command.version !== (d.rollbackAt ? d.previousVersion : targetVersion)) return conflict();
        if (d.status === "FAILED") return d.reason === command.reason ? result("replay") : conflict();
        if (d.status !== "SWITCHING" && d.status !== "ROLLING_BACK") return conflict();
        return apply({ status: "FAILED", reason: command.reason, failedAt: await runtimeClock(tx) });
      case "activate":
      case "recover": {
        if (command.version !== (d.rollbackAt ? d.previousVersion : targetVersion)) return conflict();
        if (d.status === "SUCCEEDED" || d.status === "ROLLED_BACK") return result("replay");
        if (command.kind === "recover" ? d.status !== "FAILED"
          : d.status !== "SWITCHING" && d.status !== "ROLLING_BACK") return conflict();
        const since = command.kind === "recover" ? d.failedAt : d.rollbackAt ?? d.switchingAt;
        const signals = await tx.select().from(runtimeSignal).orderBy(runtimeSignal.role).for("share");
        const { safe, now } = await boundary(tx);
        // 부재가 입증된 소유자의 저장 경기를 재개할 때만 진행 중인 경기로 진입한다.
        if ((!safe && !d.requestId.startsWith("resume:")) || !since || !signalsReady(signals, command.instances, d.generation, command.version, since, now)) {
          return result("waiting");
        }
        return apply({
          status: d.rollbackAt ? "ROLLED_BACK" : "SUCCEEDED", completedAt: now,
          publicStartedAt: /^(direct|resume):/.test(requestId) ? now : null,
        });
      }
    }
  });
}
