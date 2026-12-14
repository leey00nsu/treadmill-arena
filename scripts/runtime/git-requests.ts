import { createHash, randomUUID } from "node:crypto";
import type { Ports, Prepared, Release } from "./controller";

type Context = { run: string; pending: string | null };
type Pin = Pick<Release, "source" | "version"> & { digest: string; rollback: boolean; parent: string | null };
type Operation =
  | { kind: "main" | "head" }
  | { kind: "template"; source: string }
  | ({ kind: "commit" } & Pin)
  | ({ kind: "publish" | "head"; commit: string } & Pin);
type Request = Context & Operation & { id: string; repository: string };
const templateLimit = 64 * 1024;

function pin(release: Release, rollback: boolean, parent: string | null): Pin {
  const digest = createHash("sha256").update(release.manifest).digest("hex");
  return { source: release.source, version: release.version, digest, rollback, parent };
}

function prepared(attempt: Prepared, release: Release) {
  return { ...pin(release, attempt.rollback, attempt.parent), commit: attempt.commit };
}

// The rendezvous is deliberately ephemeral. Only the controller's prepared
// commit and dispatch intent survive a restart, never an outstanding reply ID.
export function gitRequests(repository: string, context: () => Context, timeout = 90_000) {
  let waiting: { request: Request; finish: (value: string | false) => void } | undefined;
  function ask(operation: Operation) {
    if (waiting) throw new Error("overlapping git requests");
    const request = { ...context(), ...operation, repository, id: randomUUID() };
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => finish(false), timeout);
      function finish(value: string | false) {
        clearTimeout(timer);
        waiting = undefined;
        if (value === false) reject(new Error("unconfirmed git operation"));
        else resolve(value);
      }
      waiting = { request, finish };
    });
  }
  const ports: Pick<Ports, "main" | "head" | "commit" | "publish"> = {
    main: () => ask({ kind: "main" }),
    head: async expected => (await ask(expected
      ? { kind: "head", ...prepared(expected.attempt, expected.release) }
      : { kind: "head" })) || undefined,
    commit: (release, rollback, parent) => ask({ kind: "commit", ...pin(release, rollback, parent ?? null) }),
    publish: async (attempt, release) => {
      await ask({ kind: "publish", ...prepared(attempt, release) });
    },
  };
  return {
    ports,
    template: (source: string) => ask({ kind: "template", source }),
    current: () => waiting?.request,
    limit: () => waiting?.request.kind === "template" ? 2 * templateLimit : 1024,
    accept(body: Record<string, unknown>) {
      const q = waiting?.request;
      if (!waiting || !q || !body || Object.keys(body).length !== 5 ||
          body.run !== q.run || body.id !== q.id || body.kind !== q.kind || body.pending !== q.pending ||
          context().run !== q.run || context().pending !== q.pending) return false;
      const value = body.value;
      if (value === false) waiting.finish(false);
      else if (q.kind === "head" && value === null) waiting.finish("");
      else {
        if (typeof value !== "string" || (q.kind === "template"
          ? !value.length || Buffer.byteLength(value) > templateLimit
          : !/^[a-f0-9]{40}$/.test(value) || (q.kind === "publish" && value !== q.commit))) return false;
        waiting.finish(value);
      }
      return true;
    },
  };
}
