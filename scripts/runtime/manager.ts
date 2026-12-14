import { timingSafeEqual } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { runtimeConnection } from "../../src/features/race-lifecycle/runtime-monitor";
import { adapters, required } from "./adapters";
import { reconcile, release, type Journal } from "./controller";
import { gitRequests } from "./git-requests";
import { manage } from "./manage";

type Command = { run: string } & (
  | { action: "install" | "deploy"; source: string; image: string }
  | { action: "recover" | "retry" | "cancel"; pending: string }
);
type Snapshot = Journal & { run?: string; outcome?: string };

function valid(body: Partial<Command>, repository: string): body is Command {
  if (!body || typeof body.run !== "string" || !/^\d{1,24}-\d{1,8}$/.test(body.run)) return false;
  if (body.action === "deploy" || body.action === "install") {
    const prefix = "ghcr.io/" + repository.toLowerCase() + "@sha256:";
    return Object.keys(body).length === 4 && typeof body.source === "string" && /^[a-f0-9]{40}$/.test(body.source) &&
      typeof body.image === "string" && body.image.startsWith(prefix) && /^[a-f0-9]{64}$/.test(body.image.slice(prefix.length));
  }
  return Object.keys(body).length === 3 && "pending" in body && typeof body.pending === "string" &&
    ["recover", "cancel", "retry"].includes(body.action ?? "");
}

export function manager(dir: string, token: string, repository: string, backend: typeof adapters,
  operation: Parameters<typeof adapters>[1], gitTimeout?: number) {
  if (!/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(repository)) throw new Error("invalid repository");
  if (token.length < 32) throw new Error("invalid token");
  const expected = Buffer.from("Bearer " + token);
  const file = join(dir, "runtime.json");
  const log: Snapshot = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  function status() {
    const pending = log.pending ? log.pending.generation + ":" + log.pending.requestId : null;
    return { run: log.run, outcome: log.outcome, pending };
  }
  function save(event: string) {
    const tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify(log), { mode: 0o600, flush: true });
    renameSync(tmp, file);
    const entry = {
      at: new Date().toISOString(), event, ...status(), last: log.last, head: log.head,
      version: log.pending?.target.version, attempt: log.pending?.attempt,
    };
    appendFileSync(join(dir, "events.jsonl"), JSON.stringify(entry) + "\n", { mode: 0o600, flush: true });
  }
  if (log.outcome === "RUNNING") {
    log.outcome = "HOLD";
    save("interrupted");
  }
  const git = gitRequests(repository, () => ({ run: log.run!, pending: status().pending }), gitTimeout);
  const ports = { ...backend(save, operation).ports, ...git.ports };
  async function execute(command: Command) {
    try {
      const target = "source" in command
        ? release(command.source, command.image, await git.template(command.source)) : undefined;
      log.outcome = await reconcile(ports, log, command.action, target);
    } catch {
      log.outcome = "HOLD";
    }
    save(log.outcome);
  }

  // One instance, one in-flight operation. Git replies never become management commands.
  return createServer(async (req, res) => {
    function reply(code: number, result: object = {}) {
      res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify(result));
    }
    const auth = Buffer.from(req.headers.authorization ?? "");
    if (req.url !== "/runtime" || req.headers["x-forwarded-proto"] !== "https" ||
        auth.length !== expected.length || !timingSafeEqual(auth, expected)) return reply(403);
    if (req.method === "GET") return reply(200, { ...status(), git: git.current() });
    if (req.method !== "POST" || req.headers["content-type"] !== "application/json") return reply(400);
    try {
      const response = req.headers["x-runtime-reply"] === "git";
      const limit = response ? git.limit() : 1024;
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) return reply(413);
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (response) return reply(git.accept(body) ? 200 : 409);
      if (!valid(body, repository)) return reply(400);
      if (log.run === body.run) return reply(200, status());
      if ("pending" in body ? !log.pending || body.pending !== status().pending : !!log.pending) {
        return reply(409, status());
      }
      if (body.action === "retry" && !log.pending?.attempt?.failed) return reply(409, status());
      if (body.action === "recover" && log.pending?.attempt?.failed) return reply(409, status());
      if (body.action === "cancel" && (!log.good || log.pending?.switching || log.pending?.attempt)) return reply(409, status());
      if (log.outcome === "RUNNING") {
        if (body.action !== "cancel" || !log.pending) return reply(409, status());
        log.pending.cancel = true;
        save("cancel_requested");
        return reply(202, status());
      }
      log.run = body.run;
      log.outcome = "RUNNING";
      save("start");
      void execute(body).catch(() => {
        console.error("관리 기록 저장 실패");
        process.exit(1);
      });
      return reply(202, status());
    } catch {
      return reply(400);
    }
  });
}

if (require.main === module) {
  const { db } = runtimeConnection(required("DATABASE_URL"));
  manager("/data/controller", required("RUNTIME_MANAGER_TOKEN"), required("RUNTIME_REPOSITORY"),
    adapters, op => manage(db, op)).listen(3100, "0.0.0.0");
}
