import type { Operation } from "./manage";
import type { RuntimeCommand, RuntimeState } from "../../src/features/race-lifecycle/runtime";

export type Release = { source: string; version: string; manifest: string };
export type Prepared = { rollback: boolean; commit: string; parent: string | null };
type Attempt = Prepared & { sent?: boolean; uuid?: string; failed?: boolean; rejected?: boolean };
type Pending = {
  requestId: string; generation: number; target: Release;
  cancel?: boolean; switching?: boolean; reserved?: boolean; installed?: boolean; attempt?: Attempt;
};
export type Journal = { good?: Release; previous?: Release; head?: string; pending?: Pending; last?: string };
export type Deployment = { uuid: string; commit: string; status: "running" | "finished" | "failed" };
type Reply = { outcome?: string; state?: RuntimeState; migrated?: boolean; status?: string };
export type Ports = {
  save: (event: string) => void;
  main: () => Promise<string>;
  head: (prepared?: { attempt: Prepared; release: Release }) => Promise<string | undefined>;
  commit: (release: Release, rollback: boolean, parent?: string) => Promise<string>;
  publish: (attempt: Prepared, release: Release) => Promise<void>;
  history: () => Promise<Deployment[]>;
  deploy: () => Promise<string | null>;
  publicReady: (version: string) => Promise<boolean>;
  control: (command: RuntimeCommand) => Promise<Reply>;
  manage: (command: Operation) => Promise<Reply>;
  wait: () => Promise<void>;
};
export type Action = "deploy" | "install" | "recover" | "cancel" | "retry";

export function release(source: string, image: string, template: string): Release {
  if (!/^[a-f0-9]{40}$/.test(source) || !/^ghcr\.io\/[a-z0-9_.-]+\/[a-z0-9_.-]+@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new Error("invalid release");
  }
  const version = image.split(":")[1];
  check(template.includes("${RUNTIME_IMAGE:?RUNTIME_IMAGE}") && template.includes("${RUNTIME_VERSION:?RUNTIME_VERSION}"));
  const manifest = template.replace("${RUNTIME_IMAGE:?RUNTIME_IMAGE}", image)
    .replace("${RUNTIME_VERSION:?RUNTIME_VERSION}", JSON.stringify(version));
  if (!manifest.includes(image) || !manifest.includes(JSON.stringify(version)) ||
      /\$\{RUNTIME_(IMAGE|VERSION)/.test(manifest)) throw new Error("invalid template");
  return { source, version, manifest };
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("unconfirmed deployment");
}

function verify(p: Pending, good: Release | undefined, state?: RuntimeState) {
  const d = state?.deployment;
  check(d && state.generation === p.generation && d.requestId === p.requestId &&
    d.targetVersion === p.target.version && d.previousVersion === (good?.version ?? null));
  return d;
}

async function idle(io: Ports) {
  const history = await io.history();
  check(!history.some(d => d.status === "running"));
  return history;
}

// Save intent before the non-idempotent call. A new commit identifies exactly
// one attempt, even when restoring byte-for-byte identical Compose content.
async function runAttempt(io: Ports, log: Journal, p: Pending, rollback: boolean) {
  const release = rollback ? log.good! : p.target;
  if (!p.attempt || p.attempt.rollback !== rollback) {
    await idle(io);
    check(await io.head() === log.head);
    p.attempt = { rollback, parent: log.head ?? null, commit: await io.commit(release, rollback, log.head) };
    io.save(rollback ? "rollback_prepared" : "prepared");
  }
  const a = p.attempt;
  const prepared = { attempt: a, release };
  if (!a.sent) {
    check(log.head === (a.parent ?? undefined) || log.head === a.commit);
    const head = await io.head(prepared);
    if (head !== a.commit) {
      check(head === log.head && head === (a.parent ?? undefined));
      await io.publish(a, release);
    }
    const history = await idle(io);
    check(!history.some(d => d.commit === a.commit) && await io.head() === a.commit);
    log.head = a.commit;
    a.sent = true;
    io.save("dispatching");
    // A transport error does not prove that the deploy was rejected.
    const accepted = await io.deploy().catch(() => undefined);
    if (accepted === null) {
      a.rejected = true;
      a.failed = true;
      io.save("dispatch_rejected");
      return "rejected";
    }
    a.uuid = accepted;
    io.save(a.uuid ? "accepted" : "response_lost");
  } else {
    check(log.head === a.commit && await io.head(prepared) === a.commit);
  }
  for (let i = 0; i < 300; i++) {
    const history = await io.history();
    const matches = history.filter(d => d.commit === a.commit || d.uuid === a.uuid);
    check(matches.length <= 1);
    const job = matches[0];
    check(!history.some(d => d.status === "running" && d !== job));
    if (job && job.status !== "running") {
      check(job.commit === a.commit && (!a.uuid || a.uuid === job.uuid) && await io.head() === a.commit);
      a.uuid = job.uuid;
      io.save(job.status);
      return job.status;
    }
    await io.wait();
  }
  throw new Error("unconfirmed execution");
}

export async function reconcile(io: Ports, log: Journal, action: Action, target?: Release) {
  const good = log.good;
  if (action === "retry") check(log.pending?.attempt?.failed);
  if (action === "install" || action === "deploy") {
    check(target && !log.pending && (action === "install" ? !good && !log.head : !!good && !!log.head));

    const history = await idle(io);
    check(await io.head() === log.head);
    let generation = 1;
    if (good) {
      const { state } = await io.manage({ kind: "state" });
      check(state?.phase === "ACTIVE" && state.currentVersion === good.version);
      if (target.version === good.version && await io.publicReady(good.version)) return "duplicate";
      check(target.version !== good.version);
      generation = state.generation + 1;
    } else check(!history.some(d => d.status === "finished"));
    if (target.source !== await io.main()) return "stale";
    const requestId = "release-" + target.source + "-" + generation;
    log.pending = { requestId, target, generation };
    io.save("requested");
  }
  const p = log.pending;
  if (!p) return "idle";
  const id = { requestId: p.requestId, generation: p.generation, targetVersion: p.target.version };
  const finish = (result: "SUCCEEDED" | "ROLLED_BACK" | "CANCELLED" | "EXPIRED") => {
    if (result === "SUCCEEDED") {
      log.previous = good;
      log.good = p.target;
    }
    log.last = p.requestId;
    delete log.pending;
    io.save(result);
    return result;
  };

  let rollback = false;
  if (!good && !p.installed) {
    check(action !== "cancel");
    if (!p.reserved) {
      check(!log.head && !await io.head() && !(await idle(io)).some(d => d.status === "finished"));
      const result = await io.manage({ kind: "reserve", ...id });
      check(result.migrated === false);
      p.reserved = true;
      io.save("reserved");
    }
  } else {
    let { state } = await io.manage({ kind: "state" });
    if (good && state?.generation === id.generation - 1 && state.phase === "ACTIVE" && !p.attempt) {
      check(state.currentVersion === good.version);
      if (p.cancel || action === "cancel" || await io.main() !== p.target.source) return finish("CANCELLED");
      const reply = await io.control({
        kind: "request", requestId: id.requestId, targetVersion: id.targetVersion,
        currentVersion: good.version, expectedGeneration: id.generation - 1,
      });
      state = reply.state;
    }
    let d = verify(p, good, state);
    for (let i = 0; d.status === "DRAINING" && i < 155; i++) {
      const stale = !p.cancel && action !== "cancel" && await io.main() !== p.target.source;
      const cancel = p.cancel || action === "cancel" || stale;
      const result = await io.control({ kind: cancel ? "cancel" : "switch", ...id });
      d = verify(p, good, result.state);
      if (d.status === "DRAINING") await io.wait();
    }
    if (d.status === "CANCELLED" || d.status === "EXPIRED") return finish(d.status);
    if (d.status === "SUCCEEDED" || d.status === "ROLLED_BACK") {
      const release = d.status === "ROLLED_BACK" ? good : p.target;
      check(release && p.attempt?.uuid && p.attempt.rollback === (d.status === "ROLLED_BACK") &&
        state?.currentVersion === release.version && log.head === p.attempt.commit &&
        await io.head({ attempt: p.attempt, release }) === log.head);
      return finish(d.status);
    }
    check(action !== "cancel" && ["SWITCHING", "ROLLING_BACK", "FAILED"].includes(d.status));
    if (!p.switching) {
      p.switching = true;
      io.save("switching");
    }
    rollback = !!d.rollbackAt;
  }

  for (;;) {
    const version = rollback ? good!.version : id.targetVersion;
    if (p.attempt?.failed) {
      check(action === "retry" && p.attempt.rollback === rollback);
      const history = await idle(io);
      const attempt = p.attempt;
      if (attempt.rejected) {
        check(!history.some(d => d.commit === attempt.commit) && await io.head() === attempt.commit);
        delete attempt.failed;
        delete attempt.rejected;
        delete attempt.sent;
      } else {
        check(history.some(d => d.uuid === attempt.uuid && d.commit === attempt.commit));
        delete p.attempt;
      }
      io.save("retry");
    }
    if (!good && !p.attempt?.sent) await io.manage({ kind: "retry", ...id });
    const result = await runAttempt(io, log, p, rollback);
    if (result === "rejected") return "FAILED";
    if (result === "finished") {
      // Some Compose hosts report completion before the one-shot container
      // exits. Never infer a successful migration from the host status alone.
      let lastStatus;
      for (let i = 0; i < 45; i++) {
        if (!good && !p.installed) {
          const { migrated } = await io.manage({ kind: "retry", ...id });
          if (!migrated) {
            await io.wait();
            continue;
          }
          const installed = await io.manage({ kind: "install", ...id });
          check(verify(p, good, installed.state).status === "SWITCHING");
          p.installed = true;
          io.save("installed");
        }
        if (!await io.publicReady(version).catch(() => false)) {
          if (lastStatus !== "public_unavailable") io.save("public_unavailable");
          lastStatus = "public_unavailable";
          await io.wait();
          continue;
        }
        const reply = await io.manage({ kind: "open", ...id, version });
        const d = verify(p, good, reply.state);
        if (d.status === (rollback ? "ROLLED_BACK" : "SUCCEEDED")) {
          return finish(rollback ? "ROLLED_BACK" : "SUCCEEDED");
        }
        check(reply.outcome === "waiting");
        if (reply.status && reply.status !== lastStatus) {
          lastStatus = reply.status;
          io.save(lastStatus);
        }
        await io.wait();
      }
    }
    const reason = result === "finished" ? "READINESS_FAILED" : "DEPLOY_FAILED";
    if (good && !rollback) {
      const reply = await io.manage({ kind: "rollback", ...id, reason });
      check(verify(p, good, reply.state).status === "ROLLING_BACK");
      rollback = true;
      io.save(reason);
      continue;
    }
    if (good || p.installed) {
      const reply = await io.manage({ kind: "fail", ...id, reason: rollback ? "ROLLBACK_FAILED" : reason, version });
      check(verify(p, good, reply.state).status === "FAILED");
    }
    p.attempt!.failed = true;
    io.save(rollback ? "ROLLBACK_FAILED" : reason);
    return "FAILED";
  }
}
