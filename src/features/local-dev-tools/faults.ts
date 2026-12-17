import { createHash } from "node:crypto";
import { faultKinds, faultLifetime, type FaultEdit, type FaultState } from "../../shared/local-dev/faults";

export function operatorScope(token: string) {
  return createHash("sha256").update("operator:" + token).digest("hex");
}

// No token or user ID is retained. A new login, even for the same operator,
// gets a different scope. Expiry follows wall time even during a paused race.
export function createFaults(now = Date.now) {
  const sessions = new Map<string, FaultState>();
  function read(scope: string) {
    const state = sessions.get(scope);
    if (!state) return {};
    const time = now();
    for (const kind of faultKinds) {
      if ((state[kind] ?? 0) <= time) delete state[kind];
    }
    if (!Object.keys(state).length) sessions.delete(scope);
    return { ...state };
  }

  function change(scope: string, edit: FaultEdit) {
    const state = read(scope);
    if (!("fault" in edit)) {
      sessions.delete(scope);
      return;
    }
    if (edit.mode === "enable") {
      state[edit.fault] = now() + faultLifetime;
      // Also prune abandoned tabs without relying on the next panel poll.
      setTimeout(() => read(scope), faultLifetime).unref();
    } else delete state[edit.fault];
    if (Object.keys(state).length) sessions.set(scope, state);
    else sessions.delete(scope);
  }

  function loseReceipt(scope: string) {
    if (!read(scope).bet) return false;
    change(scope, { mode: "disable", fault: "bet" });
    return true;
  }

  return { read, change, loseReceipt, active: () => sessions.size > 0 };
}
