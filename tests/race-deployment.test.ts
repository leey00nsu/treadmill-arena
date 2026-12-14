import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { reconcile, release, type Deployment, type Journal, type Ports } from "../scripts/runtime/controller";
import { adapters } from "../scripts/runtime/adapters";
import { manager } from "../scripts/runtime/manager";
import type { RuntimeState } from "../src/features/race-lifecycle/runtime";

const template = readFileSync("compose.prod.yaml", "utf8");
const build = (id: string) => release(id.repeat(40), "ghcr.io/example/arena@sha256:" + id.repeat(64), template);
const a = build("a");
const b = build("b");

function simulation() {
  const log: Journal = {};
  const events: string[] = [];
  const jobs: Deployment[] = [];
  const manifests: string[] = [];
  const results: Deployment["status"][] = [];
  const state: RuntimeState = { generation: 0, currentVersion: null, phase: "SWITCHING", deployment: null };
  const config = { main: a.source, head: undefined as string | undefined, ready: true, lost: false, offline: false };
  const ports: Ports = {
    save: event => events.push(event),
    main: async () => config.main,
    head: async () => config.head,
    commit: async ({ manifest }) => {
      manifests.push(manifest);
      return "commit" + manifests.length;
    },
    publish: async ({ commit }) => { config.head = commit; },
    history: async () => jobs,
    publicReady: async () => true,
    deploy: async () => {
      config.offline = true;
      const job = { uuid: "job" + jobs.length, commit: config.head!, status: results.shift() ?? "finished" };
      jobs.push(job);
      if (config.lost) throw new Error();
      return job.uuid;
    },
    control: async command => {
      events.push("http:" + command.kind);
      assert.equal(config.offline, false);
      if (command.kind === "request") {
        assert.equal(command.expectedGeneration, state.generation);
        state.phase = "DRAINING";
        state.generation++;
        state.deployment = { ...command, status: "DRAINING", previousVersion: a.version } as unknown as RuntimeState["deployment"];
      } else if (command.kind === "cancel") {
        state.phase = "ACTIVE";
        state.deployment!.status = "CANCELLED";
      } else {
        assert.equal(command.kind, "switch");
        state.phase = "SWITCHING";
        state.deployment!.status = "SWITCHING";
      }
      return { state };
    },
    manage: async command => {
      events.push("db:" + command.kind);
      if (command.kind === "reserve" || command.kind === "retry") {
        return { migrated: jobs.at(-1)?.status === "finished" };
      }
      if (command.kind === "install") {
        state.generation = 1;
        state.deployment = { ...command, status: "SWITCHING", previousVersion: null } as unknown as RuntimeState["deployment"];
      }
      if (command.kind === "rollback") {
        assert.equal(command.generation, state.generation);
        state.deployment!.rollbackAt = new Date();
        state.deployment!.status = "ROLLING_BACK";
      }
      if (command.kind === "fail") state.deployment!.status = "FAILED";
      if (command.kind === "open") {
        if (!config.ready && command.version === b.version) return { outcome: "waiting", state };
        assert.equal(command.generation, state.generation);
        state.currentVersion = command.version;
        state.phase = "ACTIVE";
        state.deployment!.status = state.deployment!.rollbackAt ? "ROLLED_BACK" : "SUCCEEDED";
        events.push("opened");
        config.offline = false;
      }
      return { state };
    },
    wait: async () => {},
  };
  async function start() {
    assert.equal(await reconcile(ports, log, "install", a), "SUCCEEDED");
    assert.equal(events.some(event => event.startsWith("http:")), false);
    config.main = b.source;
    events.length = 0;
  }
  return { ports, log, start, config, jobs, manifests, results, state, events };
}

test("failed builds cannot dispatch and the controller refuses mutable images and superseded main", async () => {
  const yaml = readFileSync(".github/workflows/runtime.yml", "utf8");
  const [build, deploy, cancel] = yaml.split(/\n  (?:build|deploy|cancel):\n/).slice(1);
  for (const job of [build, deploy, cancel]) {
    assert.match(job, /github.ref == 'refs\/heads\/main'/);
    assert.match(job, /persist-credentials: false/);
  }
  assert.match(build, /@\$\{\{ steps.publish.outputs.digest \}\}/);
  assert.match(build, /contents: read\s+packages: write/);
  assert.match(deploy, /needs: build/);
  assert.match(deploy, /needs.build.result == 'success'.*github.event_name == 'push'.*inputs.action == 'install'/);
  assert.match(deploy, /needs.build.result == 'skipped'.*workflow_dispatch.*== 'recover'.*== 'retry'/);
  assert.match(deploy, /contents: write\s+environment: production/);
  assert.match(deploy, /GITHUB_TOKEN: \$\{\{ github.token \}\}/);
  assert.match(deploy, /cancel-in-progress: false/);
  assert.match(cancel, /inputs.action == 'cancel'/);
  assert.match(cancel, /contents: read\s+environment: production/);
  assert.doesNotMatch(cancel, /GITHUB_TOKEN|: write/);
  assert.doesNotMatch(build, /contents: write|RUNTIME_MANAGER_TOKEN/);
  assert.doesNotMatch(yaml, /self-hosted|docker exec|RUNTIME_GIT_TOKEN/);
  assert.doesNotMatch(readFileSync("compose.management.yaml", "utf8"), /GIT_TOKEN|GITHUB/);
  assert.throws(() => release(a.source, "ghcr.io/example/arena:latest", template));
  const s = simulation();
  await s.start();
  s.config.main = a.source;
  assert.equal(await reconcile(s.ports, s.log, "deploy", b), "stale");
  assert.equal(s.jobs.length, 1);
  assert.equal(s.state.phase, "ACTIVE");
});

test("first migration failure is retried under the same reservation without HTTP or a new build", async () => {
  const s = simulation();
  s.results.push("failed");
  assert.equal(await reconcile(s.ports, s.log, "install", a), "FAILED");
  const request = s.log.pending!.requestId;
  await assert.rejects(reconcile(s.ports, s.log, "install", b));
  assert.equal(await reconcile(s.ports, s.log, "retry"), "SUCCEEDED");
  assert.equal(s.state.deployment!.requestId, request);
  assert.deepEqual(s.manifests, [a.manifest, a.manifest]);
  assert.equal(s.events.filter(e => e === "db:reserve").length, 1);
  assert.equal(s.events.some(e => e.startsWith("http:")), false);
});

test("unreachable existing web cannot bootstrap and interrupted drains can cancel", async () => {
  const s = simulation();
  await s.start();
  s.config.offline = true;
  await assert.rejects(reconcile(s.ports, s.log, "deploy", b));
  await assert.rejects(reconcile(s.ports, s.log, "install", b));
  assert.ok(!s.events.includes("db:reserve"));
  s.config.offline = false;
  const control = s.ports.control;
  s.ports.control = async command => { await control(command); throw new Error(); };
  await assert.rejects(reconcile(s.ports, s.log, "recover"));
  s.ports.control = control;
  assert.equal(await reconcile(s.ports, s.log, "cancel"), "CANCELLED");
  assert.equal(s.jobs.length, 1);
});

test("lost Coolify response and controller restart never submit a second deployment", async () => {
  const s = simulation();
  await s.start();
  s.config.lost = true;
  s.results.push("running");
  await assert.rejects(reconcile(s.ports, s.log, "deploy", b));
  assert.ok(s.events.indexOf("http:switch") < s.events.indexOf("prepared"));
  assert.ok(s.events.includes("response_lost"));
  const resumed = structuredClone(s.log);
  await assert.rejects(reconcile(s.ports, resumed, "deploy", b));
  await assert.rejects(reconcile(s.ports, resumed, "recover"));
  assert.equal(s.jobs.length, 2);
  s.jobs[1].status = "finished";
  assert.equal(await reconcile(s.ports, resumed, "recover"), "SUCCEEDED");
  assert.equal(await reconcile(s.ports, resumed, "deploy", b), "duplicate");
  assert.equal(s.jobs.length, 2);
  assert.equal(s.events.filter(e => e === "opened").length, 1);
  assert.ok(s.manifests[1].includes("@sha256:" + b.version));
  assert.ok(s.manifests[1].includes('RUNTIME_VERSION: "' + b.version + '"'));
});

for (const failure of ["migration", "web", "rollback"]) {
  test(failure + " failure uses only the independent manager after switching", async () => {
    const s = simulation();
    await s.start();
    if (failure === "web") s.config.ready = false;
    else s.results.push("failed");
    if (failure === "rollback") s.results.push("failed");
    const outcome = await reconcile(s.ports, s.log, "deploy", b);
    assert.deepEqual(s.manifests, [a.manifest, b.manifest, a.manifest]);
    assert.deepEqual(s.events.filter(e => e.startsWith("http:")), ["http:request", "http:switch"]);
    assert.equal(s.state.generation, 2);
    if (failure === "rollback") {
      assert.equal(outcome, "FAILED");
      assert.equal(s.state.phase, "SWITCHING");
      assert.equal(s.state.deployment!.status, "FAILED");
      assert.ok(!s.events.includes("opened"));
      assert.equal(await reconcile(s.ports, s.log, "retry"), "ROLLED_BACK");
    } else assert.equal(outcome, "ROLLED_BACK");
    assert.equal(s.state.currentVersion, a.version);
    assert.equal(s.events.filter(e => e === "opened").length, 1);
  });
}

test("manager authenticates proxy requests and rejects malformed or late Git replies", async t => {
  const s = simulation();
  const dir = mkdtempSync(join(tmpdir(), "runtime-manager-"));
  const token = "t".repeat(32);
  const server = manager(dir, token, "example/arena", save => ({ ports: { ...s.ports, save } }), s.ports.manage, 200);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const call = (body?: object, reply = false, proto = "https", credential = token) =>
    fetch("http://127.0.0.1:" + address.port + "/runtime", {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + credential, "x-forwarded-proto": proto, "content-type": "application/json",
        ...(reply ? { "x-runtime-reply": "git" } : {}) },
      body: body && JSON.stringify(body),
    });
  const install = { action: "install", run: "1-1", source: a.source, image: "ghcr.io/example/arena@sha256:" + a.version };
  assert.equal((await call(install, false, "http")).status, 403);
  assert.equal((await call(install, false, "https", "x")).status, 403);
  assert.equal((await call({ ...install, exec: "ignored" })).status, 400);
  assert.equal((await call({ run: "1-1", action: "open", pending: "1" })).status, 400);
  assert.equal((await call({ ...install, image: "x".repeat(1024) })).status, 413);
  assert.equal((await call(install)).status, 202);
  assert.equal((await call(install)).status, 200);
  const { git } = await (await call()).json();
  const reply = { run: "1-1", id: git.id, kind: "template", pending: null, value: template };
  for (const bad of [{ id: "old" }, { kind: "head" }, { run: "0-1" }, { pending: "1:old" }, { extra: 1 },
    { value: "x".repeat(65537) }]) assert.equal((await call({ ...reply, ...bad }, true)).status, 409);
  assert.equal((await call(reply, true)).status, 200);
  assert.equal((await call(reply, true)).status, 413);
  const next = await (await call()).json();
  assert.equal(next.git.kind, "head");
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal((await (await call()).json()).outcome, "HOLD");
  assert.equal((await call({ ...install, run: "2-1" })).status, 202);
  assert.equal((await call(reply, true)).status, 409);
  const fresh = await (await call()).json();
  assert.equal((await call({ ...reply, run: "2-1", id: fresh.git.id, value: false }, true)).status, 200);
  assert.equal((await (await call()).json()).outcome, "HOLD");
});

test("neither successful deployment history nor a running job permits bootstrap", async () => {
  for (const status of ["finished", "running"] as const) {
    const s = simulation();
    s.jobs.push({ uuid: "old", commit: "old", status });
    await assert.rejects(reconcile(s.ports, s.log, "install", a));
    assert.deepEqual(s.events, []);
  }
});

test("explicit Coolify denial allows retry only after history confirms no dispatch", async () => {
  const s = simulation();
  await s.start();
  const real = s.ports.deploy;
  const denied = adapters(s.ports.save, s.ports.manage, async () => new Response(null, { status: 403 }),
    key => key === "RUNTIME_REPOSITORY" ? "example/arena" : key.endsWith("ORIGIN") ? "https://mock.invalid" : "test");
  s.ports.deploy = denied.ports.deploy;
  assert.equal(await reconcile(s.ports, s.log, "deploy", b), "FAILED");
  const generation = s.state.generation;
  assert.equal(s.state.phase, "SWITCHING");
  assert.ok(s.events.includes("dispatch_rejected"));
  s.jobs.push({ commit: s.config.head!, status: "finished", uuid: "unexpected" });
  await assert.rejects(reconcile(s.ports, s.log, "retry"));
  s.jobs.pop();
  s.ports.deploy = real;
  assert.equal(await reconcile(s.ports, s.log, "retry"), "SUCCEEDED");
  assert.equal(s.state.generation, generation);
  assert.equal(s.jobs.length, 2);
});

test("an unavailable public origin rolls back, then the same source is eligible again", async () => {
  const s = simulation();
  await s.start();
  s.ports.publicReady = async version => version === a.version;
  assert.equal(await reconcile(s.ports, s.log, "deploy", b), "ROLLED_BACK");
  assert.equal(s.state.currentVersion, a.version);
  assert.equal(s.events.filter(e => e === "opened").length, 1);
  s.ports.publicReady = async () => true;
  assert.equal(await reconcile(s.ports, s.log, "deploy", b), "SUCCEEDED");
  assert.equal(s.state.currentVersion, b.version);
  assert.equal(s.state.generation, 3);
});

test("readiness requires a public 200 with the expected version", async () => {
  const s = simulation();
  for (const [status, version] of [[502, b.version], [200, a.version], [200, b.version]] as const) {
    const io = adapters(s.ports.save, s.ports.manage, async (input, init) => {
      assert.equal(String(input), "https://mock.invalid/api/runtime/ready");
      assert.equal(init?.headers, undefined);
      return Response.json({ version, status: "ready" }, { status });
    }, key => key === "RUNTIME_REPOSITORY" ? "example/arena" : key.endsWith("ORIGIN") ? "https://mock.invalid" : "test");
    assert.equal(await io.ports.publicReady(b.version), status === 200 && version === b.version);
  }
});

// Real runner -> loopback HTTP manager -> controller and adapters. Only the
// database, app, Coolify and GitHub are simulated, with separate credentials.
async function deployment(t: TestContext) {
  const runner = "../scripts/runtime/deploy.mjs";
  const { run } = await import(runner);
  const s = simulation();
  const dir = mkdtempSync(join(tmpdir(), "runtime-publish-"));
  const journal = () => JSON.parse(readFileSync(join(dir, "runtime.json"), "utf8"));
  const gitToken = "synthetic-git-marker";
  const managerToken = "synthetic-manager-token".repeat(2);
  const record: string[] = [];
  const published: string[] = [];
  const trees = new Map<string, string>();
  const commits = new Map<string, { tree: string; parents: string[] }>();
  const fault = { dbDown: false, advance: false, interrupt: "", hidden: false, badCommit: false, occupied: false, tamper: "", drain: false };
  const errors: unknown[] = [];
  let crashSnapshot: string | undefined;
  let gitCalls = 0;
  let refWrites = 0;
  let sequence = 0;
  let server: ReturnType<typeof manager>;
  let endpoint: string;
  const hash = (text: string) => createHash("sha1").update(text).digest("hex");
  const pending = () => {
    const p = journal().pending;
    return p && p.generation + ":" + p.requestId;
  };
  const config: Record<string, string> = {
    COOLIFY_ORIGIN: "https://coolify.invalid", COOLIFY_APP_UUID: "app", COOLIFY_TOKEN: "coolify",
    RUNTIME_ORIGIN: "https://app.invalid", RUNTIME_DEPLOY_TOKEN: "app",
  };
  const backend: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const auth = new Headers(init?.headers).get("authorization");
    assert.equal(init?.redirect, "error");
    record.push(JSON.stringify([url, init]));
    if (url.origin === config.RUNTIME_ORIGIN) {
      if (url.pathname === "/api/runtime/ready") {
        assert.equal(auth, null);
        return Response.json({ status: "ready", version: published.at(-1)?.match(/@sha256:([a-f0-9]+)/)?.[1] });
      }
      assert.equal(auth, "Bearer app");
      assert.equal(url.pathname, "/api/runtime/control");
      const command = JSON.parse(String(init?.body));
      if (fault.drain && command.kind === "switch") throw new Error("drain interrupted");
      const result = await s.ports.control(command);
      if (fault.advance && command.kind === "switch") s.config.main = "c".repeat(40);
      return Response.json(result);
    }
    assert.equal(url.origin, config.COOLIFY_ORIGIN);
    assert.equal(auth, "Bearer coolify");
    if (url.pathname === "/api/v1/deploy") {
      assert.equal(url.search, "?uuid=app&force=true");
      assert.equal(journal().pending.attempt.sent, true);
      assert.equal(journal().pending.attempt.commit, s.config.head);
      const uuid = await s.ports.deploy();
      return Response.json({ deployments: [{ resource_uuid: "app", deployment_uuid: uuid }] });
    }
    assert.equal(url.pathname, "/api/v1/deployments/applications/app");
    const jobs = fault.hidden ? [] : s.jobs.map(job => ({
      deployment_uuid: job.uuid, commit: fault.badCommit ? "f".repeat(40) : job.commit, status: job.status,
    }));
    return Response.json({ deployments: jobs, count: jobs.length });
  };
  const github: typeof fetch = async (input, init) => {
    gitCalls++;
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + gitToken);
    assert.ok(String(input).startsWith("https://api.github.com/repos/example/arena/"));
    const path = String(input).slice("https://api.github.com/repos/example/arena".length);
    const body = init?.body && JSON.parse(String(init.body));
    if (path.startsWith("/git/ref/heads/")) {
      assert.ok(["/git/ref/heads/main", "/git/ref/heads/runtime-production"].includes(path));
      const sha = path.endsWith("/main") ? s.config.main : s.config.head;
      return sha ? Response.json({ ref: path.replace("/git/ref", "refs"), object: { sha, type: "commit" } })
        : new Response(null, { status: 404 });
    }
    if (path.startsWith("/contents/")) {
      assert.ok([a, b].some(x => path === "/contents/compose.prod.yaml?ref=" + x.source));
      const text = path.endsWith(a.source) ? template : template + "# second revision\n";
      return Response.json({ path: "compose.prod.yaml", type: "file", encoding: "base64",
        size: Buffer.byteLength(text), content: Buffer.from(text).toString("base64") });
    }
    if (path === "/compare/" + b.source + "..." + "c".repeat(40) + "?per_page=1") {
      return Response.json({ status: "ahead", merge_base_commit: { sha: b.source } });
    }
    if (path === "/compare/" + a.source + "..." + b.source + "?per_page=1") {
      return Response.json({ status: "ahead", merge_base_commit: { sha: a.source } });
    }
    if (path === "/git/trees") {
      assert.equal(init?.method, "POST");
      const content = body.tree[0].content;
      assert.deepEqual(body, { tree: [{ path: "compose.prod.yaml", type: "blob", mode: "100644", content }] });
      const sha = hash(content);
      trees.set(sha, content);
      return Response.json({ sha });
    }
    if (path === "/git/commits") {
      assert.equal(init?.method, "POST");
      assert.deepEqual(body.parents, s.config.head ? [s.config.head] : []);
      const sha = hash(JSON.stringify(body));
      commits.set(sha, body);
      return Response.json({ sha });
    }
    if (path.startsWith("/git/commits/")) {
      const sha = path.slice(13);
      const commit = commits.get(sha)!;
      const parents = fault.tamper === "parent" ? ["e".repeat(40)] : commit.parents;
      return Response.json({ sha, tree: { sha: commit.tree }, parents: parents.map(sha => ({ sha })) });
    }
    if (path.startsWith("/git/trees/")) {
      const sha = path.slice(11);
      const text = trees.get(sha)!;
      const blob = hash("blob " + Buffer.byteLength(text) + "\0" + text);
      const file = { path: "compose.prod.yaml", mode: "100644", type: "blob", sha: fault.tamper === "blob" ? sha : blob };
      return Response.json({ sha, truncated: false, tree: fault.tamper === "tree" ? [file, file] : [file] });
    }
    if (s.config.head) {
      assert.equal(path, "/git/refs/heads/runtime-production");
      assert.equal(init?.method, "PATCH");
      assert.deepEqual(body, { sha: body.sha, force: false });
    } else {
      assert.equal(path, "/git/refs");
      assert.equal(init?.method, "POST");
      assert.deepEqual(body, { ref: "refs/heads/runtime-production", sha: body.sha });
    }
    assert.equal(journal().pending.attempt.commit, body.sha);
    assert.equal(journal().pending.attempt.sent, undefined);
    refWrites++;
    if (fault.interrupt) crashSnapshot = readFileSync(join(dir, "runtime.json"), "utf8");
    if (fault.interrupt === "before") throw new Error("before ref");
    s.config.head = body.sha;
    published.push(trees.get(commits.get(body.sha)!.tree)!);
    s.events.push("published");
    if (fault.interrupt === "after") throw new Error("after ref");
    return Response.json({});
  };
  // Keep assertions observable even when the implementation converts a remote error to HOLD.
  function checked(fn: typeof fetch): typeof fetch {
    return async (...args) => {
      try { return await fn(...args); }
      catch (error) {
        if (error instanceof assert.AssertionError || error instanceof TypeError) errors.push(error);
        throw error;
      }
    };
  }
  async function restart() {
    if (server) server.close();
    if (crashSnapshot) {
      // Restart from the last durable bytes before the interrupted HTTP call,
      // excluding any handling of the transport failure by the old process.
      writeFileSync(join(dir, "runtime.json"), crashSnapshot);
      assert.equal(journal().outcome, "RUNNING");
      crashSnapshot = undefined;
    }
    server = manager(dir, managerToken, "example/arena", (save, manage) => {
      const { ports } = adapters(save, manage, checked(backend), key => {
        assert.ok(config[key]);
        return config[key];
      });
      return { ports: { ...ports, wait: s.ports.wait } };
    }, async op => {
      if (fault.dbDown) throw new Error("DB unavailable");
      if (fault.occupied && op.kind === "reserve") throw new Error("existing DB objects");
      return s.ports.manage(op);
    }, 2000);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    endpoint = "http://127.0.0.1:" + address.port + "/runtime";
  }
  await restart();
  t.after(() => {
    server.close();
    try {
      assert.deepEqual(errors, []);
      for (const file of ["events.jsonl", "runtime.json"]) record.push(readFileSync(join(dir, file), "utf8"));
      assert.ok(![...record, ...published].join("").includes(gitToken));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  const proxy: typeof fetch = checked(async (input, init) => {
    assert.equal(init?.redirect, "error");
    if (String(input).startsWith("https://api.github.com/")) return checked(github)(input, init);
    assert.equal(input, "https://manager.invalid/runtime");
    record.push(JSON.stringify([input, init]));
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer " + managerToken);
    headers.set("x-forwarded-proto", "https");
    const response = await fetch(endpoint, { ...init, headers });
    record.push(await response.clone().text());
    return response;
  });
  async function execute(action: string, env: Record<string, string | undefined> = {}): Promise<string> {
    return run({
      ACTION: action, GITHUB_RUN_ID: String(++sequence), GITHUB_RUN_ATTEMPT: "1",
      GITHUB_REF: "refs/heads/main", GITHUB_REPOSITORY: "example/arena", GITHUB_SHA: s.config.main,
      RUNTIME_IMAGE: "ghcr.io/example/arena@sha256:" + (s.config.main === a.source ? a : b).version,
      GITHUB_TOKEN: action === "cancel" ? undefined : gitToken,
      RUNTIME_MANAGER_ORIGIN: "https://manager.invalid", RUNTIME_MANAGER_TOKEN: managerToken,
      PENDING: ["install", "deploy"].includes(action) ? undefined : pending(), ...env,
    }, proxy, () => new Promise(resolve => setImmediate(resolve)), (...args: string[]) => record.push(args.join(" ")));
  }
  return { ...s, execute, journal, fault, restart, published, calls: () => ({ gitCalls, refWrites, jobs: s.jobs.length }) };
}

test("only an authenticated main build can reserve an empty installation", async t => {
  const d = await deployment(t);
  for (const env of [{ GITHUB_REF: "refs/heads/topic" }, { RUNTIME_MANAGER_TOKEN: "" }, { GITHUB_TOKEN: "" },
    { RUNTIME_IMAGE: "" }, { RUNTIME_MANAGER_ORIGIN: "https://manager.invalid/other" }]) {
    await assert.rejects(d.execute("install", env));
  }
  assert.deepEqual(d.calls(), { gitCalls: 0, refWrites: 0, jobs: 0 });
  assert.equal(await d.execute("deploy"), "HOLD");
  assert.equal(await d.execute("install", { GITHUB_SHA: b.source }), "stale");
  assert.equal(d.journal().pending, undefined);
  d.fault.occupied = true;
  assert.equal(await d.execute("install"), "HOLD");
  assert.equal(d.calls().refWrites, 0);
  assert.equal(d.jobs.length, 0);
});

test("a failed update restores the prior source file and digest in a new commit", async t => {
  const d = await deployment(t);
  assert.equal(await d.execute("install"), "SUCCEEDED");
  d.config.main = b.source;
  d.results.push("failed");
  assert.equal(await d.execute("deploy"), "ROLLED_BACK");
  const expected = (id: string) => template.replace("image: ${RUNTIME_IMAGE:?RUNTIME_IMAGE}",
    "image: ghcr.io/example/arena@sha256:" + id.repeat(64))
    .replace("RUNTIME_VERSION: ${RUNTIME_VERSION:?RUNTIME_VERSION}", 'RUNTIME_VERSION: "' + id.repeat(64) + '"');
  assert.deepEqual(d.published, [expected("a"), expected("b") + "# second revision\n", expected("a")]);
  assert.deepEqual(d.events.filter(event => ["http:switch", "published"].includes(event)),
    ["published", "http:switch", "published", "published"]);
  assert.equal(d.events.filter(x => x === "db:reserve").length, 1);
  assert.equal(new Set(d.jobs.map(j => j.commit)).size, 3);
  assert.equal(d.state.currentVersion, a.version);
  assert.equal(d.journal().good.version, a.version);
});

for (const interrupt of ["before", "after", "conflict"]) {
  test("restart reconciles the prepared commit " + interrupt + " ref update", async t => {
    const d = await deployment(t);
    assert.equal(await d.execute("install"), "SUCCEEDED");
    d.config.main = b.source;
    d.fault.interrupt = interrupt === "conflict" ? "before" : interrupt;
    assert.equal(await d.execute("deploy"), "HOLD");
    const prepared = d.journal().pending.attempt;
    assert.equal(prepared.parent, d.jobs[0].commit);
    assert.equal(d.jobs.length, 1);
    d.fault.interrupt = "";
    if (interrupt === "conflict") d.config.head = "f".repeat(40);
    await d.restart();
    assert.equal(d.journal().outcome, "HOLD");
    const before = d.calls();
    await assert.rejects(d.execute("recover", { PENDING: "3:release-" + b.source + "-3" }));
    await assert.rejects(d.execute("retry"));
    await assert.rejects(d.execute("cancel"));
    assert.deepEqual(d.calls(), before);
    assert.equal(await d.execute("recover"), interrupt === "conflict" ? "HOLD" : "SUCCEEDED");
    assert.equal(d.calls().refWrites - before.refWrites, interrupt === "before" ? 1 : 0);
    assert.equal(d.jobs.length, interrupt === "conflict" ? 1 : 2);
    if (interrupt !== "conflict") assert.equal(d.jobs[1].commit, prepared.commit);
  });
}

test("dispatching survives a lost response and missing history without resubmission", async t => {
  const d = await deployment(t);
  d.config.lost = d.fault.hidden = true;
  assert.equal(await d.execute("install"), "HOLD");
  assert.equal(d.journal().pending.attempt.sent, true);
  assert.equal(d.journal().pending.attempt.uuid, undefined);
  await d.restart();
  assert.equal(await d.execute("recover"), "HOLD");
  d.fault.hidden = false;
  await d.restart();
  assert.equal(await d.execute("recover"), "SUCCEEDED");
  assert.equal(d.jobs.length, 1);
  assert.equal(d.calls().refWrites, 1);
});

test("a Coolify UUID with a different commit cannot open the generation", async t => {
  const d = await deployment(t);
  d.fault.badCommit = true;
  assert.equal(await d.execute("install"), "HOLD");
  assert.equal(d.journal().pending.attempt.uuid, "job0");
  assert.equal(d.jobs.length, 1);
  assert.ok(!d.events.includes("db:install"));
});

test("confirmed failure permits retry, interrupted drain permits read-only cancellation", async t => {
  const d = await deployment(t);
  d.results.push("failed");
  assert.equal(await d.execute("install"), "FAILED");
  await d.restart();
  await assert.rejects(d.execute("recover"));
  assert.equal(await d.execute("retry"), "SUCCEEDED");
  d.config.main = b.source;
  d.fault.drain = true;
  assert.equal(await d.execute("deploy"), "HOLD");
  const before = d.calls();
  assert.equal(await d.execute("cancel"), "CANCELLED");
  assert.deepEqual(d.calls(), before);
  assert.equal(d.state.phase, "ACTIVE");
  assert.equal(d.journal().pending, undefined);
});

for (const tamper of ["parent", "tree", "blob"]) {
  test("unexpected " + tamper + " prevents publication", async t => {
    const d = await deployment(t);
    d.fault.tamper = tamper;
    assert.equal(await d.execute("install"), "HOLD");
    assert.equal(d.calls().refWrites, 0);
    assert.equal(d.jobs.length, 0);
  });
}

test("a new main while still draining cancels before the next switch", async () => {
  const s = simulation();
  await s.start();
  const control = s.ports.control;
  let switches = 0;
  s.ports.control = async command => {
    if (command.kind === "switch" && ++switches === 1) {
      s.config.main = "c".repeat(40);
      return { state: s.state };
    }
    return control(command);
  };
  assert.equal(await reconcile(s.ports, s.log, "deploy", b), "CANCELLED");
  assert.equal(switches, 1);
  assert.equal(s.jobs.length, 1);
  assert.equal(s.state.phase, "ACTIVE");
});

test("a fast-forward after switching completes the already pinned release", async t => {
  const d = await deployment(t);
  assert.equal(await d.execute("install"), "SUCCEEDED");
  d.config.main = b.source;
  d.fault.advance = true;
  assert.equal(await d.execute("deploy"), "SUCCEEDED");
  assert.equal(d.state.currentVersion, b.version);
  assert.equal(d.jobs.length, 2);
});

test("a rollback retry interrupted before clearing failed still requires retry", async t => {
  const d = await deployment(t);
  assert.equal(await d.execute("install"), "SUCCEEDED");
  d.config.main = b.source;
  d.results.push("failed", "failed");
  assert.equal(await d.execute("deploy"), "FAILED");
  d.fault.dbDown = true;
  assert.equal(await d.execute("retry"), "HOLD");
  assert.equal(d.journal().pending.attempt.failed, true);
  d.fault.dbDown = false;
  await d.restart();
  await assert.rejects(d.execute("recover"));
  assert.equal(await d.execute("retry"), "ROLLED_BACK");
  assert.equal(d.jobs.length, 4);
});
