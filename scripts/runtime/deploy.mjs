import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { github } from "./github.mjs";

function check(ok) {
  if (!ok) throw new Error("unconfirmed deployment");
}

function validPending(value) {
  return typeof value === "string" && /^([1-9]\d*):release-[a-f0-9]{40}-\1$/.test(value);
}

export async function run(env = process.env, request = fetch, wait = sleep, log = console.log) {
  const url = new URL(env.RUNTIME_MANAGER_ORIGIN);
  const action = env.ACTION;
  const run = env.GITHUB_RUN_ID + "-" + env.GITHUB_RUN_ATTEMPT;
  check(env.GITHUB_REF === "refs/heads/main" && /^\d{1,24}-\d{1,8}$/.test(run) &&
    url.protocol === "https:" && url.href === url.origin + "/" && env.RUNTIME_MANAGER_TOKEN?.length >= 32 &&
    ["install", "deploy", "recover", "retry", "cancel"].includes(action));
  const build = action === "install" || action === "deploy";
  const command = build
    ? { action, run, source: env.GITHUB_SHA, image: env.RUNTIME_IMAGE }
    : { action, run, pending: env.PENDING };
  check(build ? command.source && command.image : validPending(command.pending));
  const git = action === "cancel" ? null : github(env, command, request);
  let pending = command.pending;

  async function call(body, reply = false) {
    const response = await request(url.origin + "/runtime", {
      method: body ? "POST" : "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + env.RUNTIME_MANAGER_TOKEN, "Content-Type": "application/json",
        ...(reply ? { "X-Runtime-Reply": "git" } : {}) },
      body: body && JSON.stringify(body),
    });
    check(response.ok);
    return response.json();
  }

  // A concurrent cancellation can observe another run only when the manager
  // accepted that cancellation. A rejected command cannot claim its outcome.
  let state = action === "cancel" ? await call(command) : await call(command).catch(() => call());
  const expected = action === "cancel" && state.pending === pending ? state.run : run;
  const deadline = Date.now() + 37 * 60_000;
  while (state.run === expected && state.outcome === "RUNNING" && Date.now() < deadline) {
    if (state.pending !== null) {
      check(validPending(state.pending) && (!pending || state.pending === pending));
      if (!pending) log("Pending", state.pending);
      pending = state.pending;
    }
    if (git && state.git) {
      const q = state.git;
      check(q.run === run && q.pending === state.pending && typeof q.id === "string" &&
        /^[a-f0-9-]{36}$/.test(q.id) && (!["commit", "publish"].includes(q.kind) || pending));
      const value = await git(q, async () => {
        const live = await call();
        check(live.run === run && live.outcome === "RUNNING" && live.pending === pending && live.git?.id === q.id);
      }).catch(() => false);
      await call({ run, id: q.id, pending: q.pending, kind: q.kind, value }, true);
    } else await wait(1000);
    state = await call();
  }
  if (state.pending && !pending && validPending(state.pending)) log("Pending", state.pending);
  check(state.run === expected && ["CANCELLED", "SUCCEEDED", "ROLLED_BACK", "FAILED", "HOLD",
    "EXPIRED", "duplicate", "stale"].includes(state.outcome));
  log("Runtime", state.outcome);
  return state.outcome;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then(outcome => {
    const success = process.env.ACTION === "cancel" ? outcome === "CANCELLED"
      : ["SUCCEEDED", "duplicate", "stale"].includes(outcome);
    if (!success) process.exitCode = 1;
  }).catch(() => {
    console.error("관리 작업 결과 미확인");
    process.exitCode = 1;
  });
}
