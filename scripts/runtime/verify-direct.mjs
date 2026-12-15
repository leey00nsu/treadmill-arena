import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { Pool } from "pg";

const run = promisify(execFile);
const nonce = () => randomBytes(32).toString("hex");

export async function until(label, check, timeout = 20000) {
  const end = performance.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await sleep(100);
  } while (performance.now() < end);
  throw new Error("Timed out: " + label);
}

// Append a failing migration in the disposable container only. Exercise the real
// initializer, including the Drizzle journal transaction on an existing schema.
export async function failMigration(lab) {
  const result = await lab.runOnce("node", "-e", `
    const fs = require("node:fs");
    const dir = fs.mkdtempSync("/tmp/migration-");
    fs.cpSync("drizzle", dir + "/drizzle", { recursive: true });
    process.chdir(dir);
    const file = "drizzle/meta/_journal.json";
    const journal = JSON.parse(fs.readFileSync(file));
    const last = journal.entries.at(-1);
    journal.entries.push({ ...last, idx: last.idx+1, tag: "failure", when: last.when+1 });
    fs.writeFileSync(file, JSON.stringify(journal));
    fs.writeFileSync("drizzle/failure.sql", "create table partial_install(id int); select 1/0;");
    const child = require("node:child_process").spawnSync(process.execPath,
      ["/app/out/init/scripts/runtime/init.js"], { encoding: "utf8" });
    if (child.status !== 1 || !child.stderr.includes("실패 (마이그레이션)")) process.exit(2);
    console.log("migration rejected");
  `);
  assert.equal(result, "migration rejected");
  assert.deepEqual(await lab.rows("select to_regclass('public.partial_install')"), [[null]]);
}

// 실행 중인 로컬 이미지와 전용 임시 자원만 사용한다. 앱의 환경 파일은 읽지 않는다.
export function fixture() {
  const project = "direct-" + nonce().slice(0, 16);
  const dbName = "runtime_test_" + nonce().slice(0, 16);
  const volume = project + "-replays";
  const dbHost = project + "-db";
  const password = nonce();
  const { HOME, PATH, TMPDIR, RUNTIME_TEST_IMAGE_A: a, RUNTIME_TEST_IMAGE_B: b } = process.env;
  const images = { a: a || "treadmill-arena:runtime-a", b: b || "treadmill-arena:runtime-b" };
  const env = {
    HOME, PATH, TMPDIR, POSTGRES_DB: dbName, POSTGRES_PASSWORD: password,
    DATABASE_URL: `postgresql://postgres:${password}@${dbHost}:5432/${dbName}`,
    BETTER_AUTH_SECRET: nonce(), GOOGLE_CLIENT_ID: "local-only", GOOGLE_CLIENT_SECRET: nonce(),
  };
  const flags = ["DATABASE_URL", "BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"]
    .flatMap(name => ["-e", name]);
  const containers = [];
  let network, storage;
  async function docker(...args) {
    try {
      const { stdout, stderr } = await run("docker", args, { env, timeout: 90000 });
      return (args[0] === "logs" ? stdout + stderr : stdout).trim();
    } catch (error) {
      throw new Error(`docker ${args[0]} exit ${error.code}`);
    }
  }
  const address = async (id, port) => {
    const target = await docker("port", id, String(port));
    assert.match(target, /^127\.0\.0\.1:\d+$/);
    return target;
  };
  const runLocal = (...args) => docker("run", "--pull=never", "--network", project, ...args);
  // 앱의 인증 원점은 브라우저와 같은 127.0.0.1로 유지한다. 테스트 컨테이너의
  // 루프백에만 TCP 중계기를 붙여 호스트의 실제 테스트 프록시를 경유한다.
  async function relay(id) {
    const port = proxy.address().port;
    await docker("exec", "-d", "-u", "65534", id, "node", "-e", `
      const net = require("node:net");
      net.createServer(client => {
        const remote = net.connect(${port}, "host.docker.internal");
        remote.on("error", () => client.destroy());
        client.on("error", () => remote.destroy());
        client.pipe(remote).pipe(client);
      }).listen(${port}, "127.0.0.1");
    `);
  }
  const proxy = createServer((req, res) => {
    if (req.headers["x-arena-probe"]) {
      lab.probes++;
      if (lab.blocked) return res.writeHead(503).end();
    }
    if (!lab.direct) return res.writeHead(503).end();
    const upstream = request(lab.direct + req.url, { method: req.method, headers: req.headers }, incoming => {
      res.writeHead(incoming.statusCode, incoming.headers);
      incoming.on("error", () => res.destroy());
      incoming.pipe(res);
    });
    upstream.on("error", () => res.destroy());
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  const lab = {
    docker, blocked: false, probes: 0, secret: env.BETTER_AUTH_SECRET, dbHost,
    async start() {
      const endpoint = await docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}");
      assert.match(endpoint, /^unix:\/\//);
      const imageId = name => docker("image", "inspect", "--format", "{{.Id}}", name);
      assert.notEqual(await imageId(images.a), await imageId(images.b));
      await imageId("postgres:17-alpine");
      console.log("격리 실행", project);
      network = await docker("network", "create", project);
      storage = await docker("volume", "create", volume);
      containers.push(await runLocal("-d", "--name", dbHost, "-p", "127.0.0.1::5432",
        "--tmpfs", "/var/lib/postgresql/data", "-e", "POSTGRES_DB", "-e", "POSTGRES_PASSWORD", "postgres:17-alpine"));
      const port = await address(dbHost, 5432);
      await until("PostgreSQL", () => docker("exec", dbHost, "pg_isready", "-h", "127.0.0.1", "-U", "postgres")
        .then(() => true, () => false));
      lab.db = new Pool({ connectionString: env.DATABASE_URL.replace(dbHost + ":5432", port), statement_timeout: 5000 });
      assert.deepEqual(await lab.rows("select current_database(), current_setting('server_version_num')::int/10000"),
        [[dbName, 17]]);
      proxy.listen(0, "127.0.0.1");
      await once(proxy, "listening");
      lab.proxy = env.BETTER_AUTH_URL = "http://127.0.0.1:" + proxy.address().port;
    },
    async rows(text, values) {
      return (await lab.db.query({ text, values, rowMode: "array" })).rows;
    },
    async rejectBuild() {
      // 빈 컨텍스트의 누락 파일을 복사해 실제 로컬 빌더 오류를 유발한다.
      const build = run("docker", ["build", "--network=none", "--pull=false", "-"], {
        env: { HOME, PATH, TMPDIR }, timeout: 30000,
      });
      build.child.stdin.end("FROM scratch\nCOPY missing-fixture-file /missing\n");
      await assert.rejects(build, error => error.code === 1 && /missing-fixture-file/.test(error.stderr));
    },
    runOnce: (...cmd) => runLocal("--rm", "-e", "DATABASE_URL", images.a, ...cmd),
    async boot(image, broken = false) {
      const id = await runLocal("-d", "-p", "127.0.0.1::3000", "-v", volume + ":/data/replays", ...flags,
        ...(broken ? ["-e", broken === true ? "GOOGLE_CLIENT_ID=" : broken] : []), images[image]);
      containers.push(id);
      if (!broken) await relay(id);
      return { id, origin: broken ? null : "http://" + await address(id, 3000) };
    },
    async restart(app) {
      await docker("restart", "-t", "15", app.id);
      await relay(app.id);
      app.origin = "http://" + await address(app.id, 3000);
      return lab.serve(app);
    },
    async serve(app) {
      const ready = await until("활성 상태", async () => {
        const response = await fetch(app.origin + "/api/runtime/ready").catch(() => null);
        if (!response?.ok) return false;
        const body = await response.json();
        assert.equal(body.active, true);
        assert.equal(body.status, "ready");
        const [[generation, version]] = await lab.rows(`select generation,
          case when status='SUCCEEDED' then target_version else previous_version end
          from runtime_deployment join runtime_state using(request_id)`);
        assert.deepEqual([body.generation, body.version], [generation, version]);
        return body;
      }, 45000);
      lab.app = app;
      lab.direct = app.origin;
      console.log("활성", ready.generation, ready.version);
      return ready;
    },
    exec: (uid, ...args) => docker("exec", "-u", uid, lab.app.id, ...args),
    async close() {
      proxy.closeAllConnections();
      proxy.close();
      await lab.db?.end();
      for (const id of containers.reverse()) await docker("rm", "-fv", id);
      if (storage) await docker("volume", "rm", storage);
      if (network) await docker("network", "rm", network);
      console.log("격리 자원 정리 완료", project);
    },
  };
  return lab;
}
