import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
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
    commit: async manifest => {
      manifests.push(manifest);
      return "commit" + manifests.length;
    },
    publish: async commit => { config.head = commit; },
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
  assert.match(yaml, /needs: build/);
  assert.match(yaml, /needs.build.result == 'success'/);
  assert.match(yaml, /needs.build.result == 'skipped'.*workflow_dispatch.*!= 'install'/);
  assert.match(yaml, /@\$\{\{ steps.publish.outputs.digest \}\}/);
  assert.match(yaml, /cancel-in-progress: false/);
  assert.doesNotMatch(yaml, /self-hosted|docker exec|contents: write/);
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

test("manager authenticates proxy requests, rejects arbitrary commands and resumes a durable pending generation", async t => {
  const s = simulation();
  const dir = mkdtempSync(join(tmpdir(), "runtime-manager-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const token = "t".repeat(32);
  const launch = async () => {
    const server = manager(dir, token, "example/arena", save => ({
      ports: { ...s.ports, save }, template: async () => template,
    }), s.ports.manage);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => { server.close(); });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    return (body?: object, proto = "https", credential = token) => fetch("http://127.0.0.1:" + address.port + "/runtime", {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer " + credential, "x-forwarded-proto": proto, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
  };
  const call = await launch();
  const install = { action: "install", run: "1-1", source: a.source, image: "ghcr.io/example/arena@sha256:" + a.version };
  assert.equal((await call(install, "http")).status, 403);
  assert.equal((await call(install, "https", "x")).status, 403);
  assert.equal((await call({ ...install, exec: "ignored" })).status, 400);
  assert.equal((await call({ run: "1-1", action: "open", pending: "1" })).status, 400);
  s.results.push("failed");
  assert.equal((await call(install)).status, 202);
  const status = await (await call()).json();
  assert.equal(status.outcome, "FAILED");
  assert.ok(!JSON.stringify(status).includes("manifest"));
  const resume = await launch();
  const retry = { action: "retry", run: "2-1", pending: status.pending };
  assert.equal((await resume({ ...retry, pending: "2:stale" })).status, 409);
  assert.equal((await resume(retry)).status, 202);
  assert.equal((await resume(retry)).status, 200);
  assert.equal((await (await resume()).json()).outcome, "SUCCEEDED");
  assert.equal(s.jobs.length, 2);
});

test("Git and Coolify adapters publish a single-file branch and verify the terminal commit by UUID", async () => {
  const s = simulation();
  const commit = "c".repeat(40);
  let head: string | undefined;
  let calls = 0;
  const mock: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(init!.redirect, "error");
    const body = init?.body && JSON.parse(String(init.body));
    if (url.hostname === "api.github.com") {
      const path = url.pathname.slice("/repos/example/arena".length);
      if (path === "/contents/compose.prod.yaml") {
        assert.equal(url.searchParams.get("ref"), a.source);
        return Response.json({ type: "file", encoding: "base64", content: Buffer.from(template).toString("base64") });
      }
      if (path === "/git/ref/heads/main") return Response.json({ object: { sha: a.source } });
      if (path === "/git/ref/heads/runtime-production") {
        return head ? Response.json({ object: { sha: head } }) : new Response(null, { status: 404 });
      }
      if (path === "/git/trees") {
        assert.deepEqual(body.tree, [{ path: "compose.prod.yaml", type: "blob", mode: "100644", content: a.manifest }]);
        return Response.json({ sha: "d".repeat(40) });
      }
      if (path === "/git/commits") return Response.json({ sha: commit });
      if (path === "/git/refs") {
        assert.deepEqual(body, { ref: "refs/heads/runtime-production", sha: commit });
        head = commit;
        return Response.json({});
      }
    }
    assert.equal(url.hostname, "mock.invalid");
    if (url.pathname === "/api/v1/deploy") {
      assert.equal(head, commit);
      assert.equal(url.searchParams.get("uuid"), "app");
      calls++;
      return Response.json({ deployments: [{ resource_uuid: "app", deployment_uuid: "target" }] });
    }
    assert.equal(url.pathname, "/api/v1/deployments/applications/app");
    return Response.json({ count: calls, deployments: calls ? [
      { deployment_uuid: "target", commit: "f".repeat(40), status: "finished" },
    ] : [] });
  };
  const io = adapters(s.ports.save, s.ports.manage, mock, key => {
    if (key === "RUNTIME_REPOSITORY") return "example/arena";
    if (key === "COOLIFY_APP_UUID") return "app";
    return key.endsWith("ORIGIN") ? "https://mock.invalid" : "test";
  });
  assert.equal(await io.template(a.source), template);
  await assert.rejects(reconcile(io.ports, s.log, "install", a), /unconfirmed/);
  assert.equal(calls, 1);
  assert.equal(s.log.pending?.attempt?.uuid, "target");
  assert.equal(s.log.pending?.attempt?.commit, commit);
  assert.ok(!s.events.includes("db:install"));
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
