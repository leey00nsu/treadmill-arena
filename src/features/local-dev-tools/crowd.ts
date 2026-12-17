import type { CrowdAction } from "@/shared/local-dev/crowd";
import { EditError } from "./editor";

export type CrowdCommand = CrowdAction & { requestId: string };
export type PoolEntry = { userId: string; online: boolean };
export type Movement = {
  requestId: string; entering: boolean; targets: string[]; intervalMs: number; due: number; pausedAt?: number;
};

// A queued operation keeps the original account IDs. Never substitute a new
// spectator when a session has disappeared by the time a step runs.
export function planMovement(pool: PoolEntry[], vacancies: number, now: number, current?: Movement, command?: CrowdCommand) {
  let movement = current;
  let shortage = 0;
  if (command) {
    const { op, requestId } = command;
    if (op === "stop") movement = undefined;
    else if (op === "pause" || op === "resume") {
      if (!current || (op === "pause") !== (current.pausedAt === undefined)) {
        throw new EditError("순차 입퇴장 상태가 변경됐습니다. 다시 확인하세요.");
      }
      movement = op === "pause" ? { ...current, pausedAt: now }
        : { ...current, pausedAt: undefined, due: current.due + now - current.pausedAt! };
    } else {
      if (current && op !== "clear") throw new EditError("진행 중인 순차 입퇴장을 먼저 중지하세요.");
      if (op !== "resize") {
        const entering = op === "enter" || op === "fill";
        const available = pool.filter(p => p.online !== entering);
        if (!entering) available.reverse();
        const count = op === "fill" ? vacancies : "count" in command ? command.count : available.length;
        const targets = available.slice(0, count).map(p => p.userId);
        shortage = count - targets.length;
        movement = { requestId, entering, targets, intervalMs: "intervalMs" in command ? command.intervalMs : 0, due: now };
      }
    }
  }
  if (!movement || movement.pausedAt !== undefined || movement.due > now) return { movement, shortage, step: undefined };
  const limit = movement.intervalMs ? 1 : movement.targets.length;
  const remaining = movement.targets.slice(limit);
  const eligible = new Set(pool.filter(p => p.online !== movement.entering).map(p => p.userId));
  const step = { entering: movement.entering, targets: movement.targets.slice(0, limit).filter(id => eligible.has(id)) };
  return {
    shortage, step,
    movement: remaining.length ? { ...movement, targets: remaining, due: now + movement.intervalMs } : undefined,
  };
}
