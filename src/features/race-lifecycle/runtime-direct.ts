import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { tickMarquee } from "../../entities/marquee/timeline";
import type { WalletDatabase, WalletTransaction } from "../../entities/wallet/ledger";
import { runtimeDeployment, runtimeSignal, runtimeState } from "../../shared/db/schema";
import { boundary, DRAIN_MS, lockRuntime, runtimeClock, transitionRuntime, type Deployment } from "./runtime";
import { inspectRuntime, seeded } from "./runtime-health";
import { sessionHeld } from "./runtime-owner";

export const directVersion = /^direct\.[a-f0-9]{40,64}\.[a-f0-9-]{36}$/;
export const SWITCH_MS = 20_000;

export type Unit = {
  version: string;
  session: number;
  web: string;
  runner: string;
  initialGeneration: number;
  // 다른 컨테이너가 DB에 연결하지 못해도 같은 볼륨의 파일 잠금은 유지된다.
  fileLocked: (version: string) => boolean;
};

function identity(d: Deployment) {
  return { generation: d.generation, requestId: d.requestId, targetVersion: d.targetVersion };
}

// 소유자가 사라진 경우에는 진행 중인 경기 자체를 인수한다. 새 편성이나 정산을 만들지 않는다.
async function resume(tx: WalletTransaction, d: Deployment, previousVersion: string | null, unit: Unit) {
  const now = await runtimeClock(tx);
  const requestId = "resume:" + randomUUID();
  await tickMarquee(tx, { workerId: "runtime", stopping: true, interrupted: true }, () => now);
  if (!d.completedAt) {
    await tx.update(runtimeDeployment).set({ status: "FAILED", failedAt: now, reason: "OWNER_LOST" })
      .where(eq(runtimeDeployment.requestId, d.requestId));
  }
  await tx.insert(runtimeDeployment).values({
    generation: d.generation + 1, requestId, previousVersion, targetVersion: unit.version,
    requestedAt: now, deadlineAt: previousVersion ? new Date(+now + DRAIN_MS) : null,
    status: "SWITCHING", switchingAt: now,
  });
  await tx.update(runtimeState).set({ requestId }).where(eq(runtimeState.id, 1));
  return "recovering";
}

export async function coordinate(db: Pick<WalletDatabase, "transaction">, unit: Unit, prepared: boolean) {
  return db.transaction(async tx => {
    const state = await lockRuntime(tx);
    const d = state.deployment;
    const { version, session, web, runner } = unit;
    if (!directVersion.test(version) || !await sessionHeld(tx, version, session)) return "rejected";
    const absent = async (peer: string) => {
      if (!directVersion.test(peer)) throw new Error("직접 빌드 소유자를 확인할 수 없습니다.");
      return !unit.fileLocked(peer) && !await sessionHeld(tx, peer);
    };
    if (!d) {
      if (!prepared || !await seeded(tx)) return "starting";
      const installed = await transitionRuntime(tx, {
        kind: "install", expectedGeneration: 0, requestId: "direct:" + randomUUID(), targetVersion: version,
      });
      return installed.outcome === "applied" ? "installing" : "rejected";
    }
    const current = state.currentVersion;
    if (!directVersion.test(d.targetVersion) || !/^(direct|resume):/.test(d.requestId)) return "legacy";

    if (state.phase === "DRAINING") {
      if (version === current) {
        if (!await absent(d.targetVersion)) return "serving";
        await transitionRuntime(tx, { kind: "cancel", ...identity(d) });
        return "cancelled";
      }
      if (!current) return "rejected";
      if (version !== d.targetVersion) {
        if (!prepared || state.generation !== unit.initialGeneration ||
            !await absent(d.targetVersion) || !await absent(current) || !await seeded(tx)) return "rejected";
        const [prior] = await tx.select().from(runtimeDeployment)
          .where(eq(runtimeDeployment.targetVersion, version)).limit(1);
        if (prior) return "rejected";
        const cancelled = await transitionRuntime(tx, { kind: "cancel", ...identity(d) });
        if (!cancelled.deployment?.completedAt) return "rejected";
        return resume(tx, cancelled.deployment, current, unit);
      }
      if (!prepared || !await seeded(tx)) return "draining";
      if (!await sessionHeld(tx, current) && unit.fileLocked(current)) return "draining";
      // 정상 인계는 반드시 이전 실행기의 정산과 결과 표시가 끝난 뒤에만 시도한다.
      const result = await transitionRuntime(tx, { kind: "switch", ...identity(d) });
      return result.outcome === "conflict" ? "rejected" : result.state.phase;
    }

    if (state.phase === "SWITCHING") {
      const target = d.rollbackAt ? current : d.targetVersion;
      const since = d.rollbackAt ?? d.switchingAt;
      if (!target || !since) return "rejected";
      const timedOut = +(await runtimeClock(tx)) - +since >= SWITCH_MS;
      if (version === target) {
        if (timedOut && !d.rollbackAt && current && !await absent(current)) {
          await transitionRuntime(tx, { kind: "rollback", ...identity(d), reason: "READINESS_FAILED" });
          return "rejected";
        }
        if (!prepared) return "switching";
        const result = await inspectRuntime(tx, { role: "web", version, session, instanceId: web });
        if (result.status !== "ready" || result.instances?.runner !== runner) return "switching";
        const activated = await transitionRuntime(tx, {
          kind: "activate", ...identity(d), version, instances: { web, runner },
        });
        return activated.outcome === "applied" ? "active" : "switching";
      }
      if (version === current && !d.rollbackAt) {
        if (timedOut || await absent(target)) {
          await transitionRuntime(tx, { kind: "rollback", ...identity(d), reason: "READINESS_FAILED" });
          return "restoring";
        }
        return "standby";
      }
      if (!await absent(target) || (current && current !== target && !await absent(current))) return "rejected";
      // 최초 설치 또는 인수 중 두 프로세스가 모두 사라졌다.
    } else if (current === version) {
      if (!prepared) return "unavailable";
      const result = await inspectRuntime(tx, { role: "web", version, session, instanceId: web });
      return result.status === "ready" && result.instances?.runner === runner ? "serving" : "unavailable";
    }

    const [prior] = await tx.select().from(runtimeDeployment).where(eq(runtimeDeployment.targetVersion, version))
      .orderBy(desc(runtimeDeployment.generation)).limit(1);
    const standby = d.status === "SUCCEEDED" && d.previousVersion === version && prior?.status === "SUCCEEDED";
    if (prior && !standby) return "rejected";
    if (!standby && state.generation !== unit.initialGeneration) return "rejected";
    if (!prepared || !await seeded(tx)) return "starting";
    if (!current) return resume(tx, d, null, unit);
    if (!directVersion.test(current)) return "rejected";
    const file = unit.fileLocked(current);
    const sessionAlive = await sessionHeld(tx, current);
    if (!file && !sessionAlive) return resume(tx, d, current, unit);
    if (standby) return "standby";
    if (state.phase !== "ACTIVE") return "rejected";
    // 복제한 볼륨에는 파일만 남아 있을 수 있다. 두 증거가 일치할 때만 대기를 등록한다.
    if (!file || !sessionAlive) return "starting";
    const requested = await transitionRuntime(tx, {
      kind: "request", expectedGeneration: state.generation, currentVersion: current,
      targetVersion: version, requestId: "direct:" + randomUUID(),
    });
    if (requested.outcome !== "applied") return "rejected";
    // 대기 시작 자체는 기존 서비스나 전광판의 중단이 아니다.
    await tx.update(runtimeSignal).set({ generation: requested.state.generation })
      .where(eq(runtimeSignal.version, current));
    return "draining";
  });
}

// 구 배포가 중지된 뒤 운영자가 일회성으로 지정한 이전 요청만 이행한다.
export async function adoptLegacy(db: Pick<WalletDatabase, "transaction">, expectedRequest: string, unit: Unit) {
  return db.transaction(async tx => {
    const state = await lockRuntime(tx);
    const d = state.deployment;
    if (!d || !state.currentVersion || d.requestId !== expectedRequest || state.phase !== "ACTIVE" ||
        directVersion.test(d.targetVersion) || !await sessionHeld(tx, unit.version, unit.session) ||
        !await seeded(tx) || !(await boundary(tx)).safe) return false;
    const signals = await tx.select().from(runtimeSignal);
    if (signals.some(s => !s.stoppedAt)) return false;
    // 구 버전은 잠금 프로토콜을 지원하지 않으므로 자동 복귀 대상으로 삼지 않는다.
    await resume(tx, d, null, unit);
    return true;
  });
}
