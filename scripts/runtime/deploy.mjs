import { setTimeout as sleep } from "node:timers/promises";

async function run() {
  const env = process.env;
  const url = new URL(env.RUNTIME_MANAGER_ORIGIN);
  if (url.protocol !== "https:" || url.href !== url.origin + "/" || !env.RUNTIME_MANAGER_TOKEN) throw new Error();
  const run = env.GITHUB_RUN_ID + "-" + env.GITHUB_RUN_ATTEMPT;
  const action = env.ACTION;
  const command = ["install", "deploy"].includes(action)
    ? { action, run, source: env.GITHUB_SHA, image: env.RUNTIME_IMAGE }
    : { action, run, pending: env.PENDING };
  let pending;
  async function call(body) {
    const response = await fetch(url.origin + "/runtime", {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + env.RUNTIME_MANAGER_TOKEN, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    const result = await response.json();
    if (result.pending && result.pending !== pending) console.log("Pending", result.pending);
    pending = result.pending;
    if (!response.ok) throw new Error();
    return result;
  }
  // Once submitted, poll only. The manager continues through runner interruption.
  let state = await call(command).catch(() => call());
  const expected = action === "cancel" && state.pending === command.pending ? state.run : run;
  for (let i = 0; state.run === expected && state.outcome === "RUNNING" && i < 440; i++) {
    await sleep(5000);
    state = await call();
  }
  if (state.run !== expected || (action === "cancel" && state.outcome !== "CANCELLED")) throw new Error();
  console.log("Runtime", state.outcome);
  if (action !== "cancel" && !["SUCCEEDED", "duplicate", "stale"].includes(state.outcome)) process.exitCode = 1;
}

run().catch(() => {
  console.error("관리 작업 결과 미확인");
  process.exitCode = 1;
});
