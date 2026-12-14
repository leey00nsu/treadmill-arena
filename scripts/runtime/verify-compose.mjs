import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

// Compose v2.24.4+. Replace every external resource, including top-level names.
// Never inherit an application environment, a compose project or a deployment URL.
const override = `
networks:
  database: !override {}
  proxy: !override {}
volumes:
  replays: !override {}
services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_DB: \${POSTGRES_DB}
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    networks: [database]
    ports: ["127.0.0.1::5432"]
    healthcheck:
      test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "postgres"]
      interval: 1s
      retries: 30
  management:
    image: \${MANAGEMENT_IMAGE}
    environment:
      DATABASE_URL: \${DATABASE_URL}
    networks: [database]
    command: ["node","-e","setInterval(()=>{},60000)"]
  web:
    ports: ["127.0.0.1::3000"]
    restart: "no"
  runner:
    restart: "no"
  proxy:
    image: nginx:1.28
    networks: [proxy]
    ports: ["127.0.0.1::80"]
    configs:
      - source: proxy
        target: /etc/nginx/conf.d/default.conf
configs:
  proxy:
    content: |
      server {
        listen 80;
        resolver 127.0.0.11 valid=1s ipv6=off;
        location / {
          set $$backend web:3000;
          proxy_pass http://$$backend;
          proxy_http_version 1.1;
          proxy_set_header Host $$http_host;
          proxy_set_header X-Forwarded-Proto https;
          proxy_set_header Connection "";
          proxy_buffering off;
          gzip off;
        }
      }
`;

export async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), "arena-verify-"));
  const project = "arena-" + nonce().slice(0, 16);
  const file = join(dir, "override.yaml");
  const dbName = "runtime_test_" + nonce().slice(0, 16);
  const password = nonce();
  const { HOME, PATH, TMPDIR, RUNTIME_TEST_IMAGE_A: a, RUNTIME_TEST_IMAGE_B: b } = process.env;
  const images = { a: a || "treadmill-arena:runtime-a", b: b || "treadmill-arena:runtime-b" };
  const env = {
    HOME, PATH, TMPDIR, COMPOSE_DISABLE_ENV_FILE: "1",
    POSTGRES_PASSWORD: password, POSTGRES_DB: dbName,
    DATABASE_URL: `postgresql://postgres:${password}@db:5432/${dbName}`,
    BETTER_AUTH_URL: "http://127.0.0.1", BETTER_AUTH_SECRET: nonce(),
    GOOGLE_CLIENT_ID: "local-only", GOOGLE_CLIENT_SECRET: nonce(), RUNTIME_DEPLOY_TOKEN: nonce(),
    RUNTIME_PROXY_NETWORK: project + "_proxy", RUNTIME_DB_NETWORK: project + "_database",
    RUNTIME_REPLAY_VOLUME: project + "_replays", MANAGEMENT_IMAGE: images.b,
    RUNTIME_IMAGE: images.a, RUNTIME_VERSION: "a",
  };
  async function docker(...args) {
    try {
      return (await run("docker", args, { env, timeout: 90000, maxBuffer: 2 ** 22 })).stdout.trim();
    } catch (error) {
      // Docker output can contain an expanded environment. Limit diagnostics to local failures.
      const detail = (error.stderr || "").split("\n").filter(s => /error|failed|invalid|unknown/i.test(s))
        .slice(-2).join(" ").replaceAll(password, "***").replaceAll(env.RUNTIME_DEPLOY_TOKEN, "***")
        .replaceAll(env.BETTER_AUTH_SECRET, "***").replaceAll(env.GOOGLE_CLIENT_SECRET, "***");
      throw new Error(`docker ${args[0]} exit ${error.code} ${detail}`);
    }
  }
  const compose = (...args) => docker("compose", "--env-file", "/dev/null", "-p", project,
    "-f", "compose.prod.yaml", "-f", file, ...args);
  const up = (...args) => compose("up", "--pull", "never", "--no-build", "-d", ...args);
  const port = async (service, number) => {
    const address = await compose("port", service, String(number));
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    return address;
  };
  const manage = async command => JSON.parse(await compose("exec", "-T", "management", "node", "-e", `
    const { manage } = require("./out/init/scripts/runtime/manage.js");
    const { runtimeConnection } = require("./out/init/src/features/race-lifecycle/runtime-monitor.js");
    const connection = runtimeConnection(process.env.DATABASE_URL);
    manage(connection.db, JSON.parse(process.argv[1])).then(r => console.log(JSON.stringify(r)))
      .catch(() => { process.exitCode = 1; }).finally(connection.close);
  `, JSON.stringify(command)));
  let db, started = false;
  const ids = {};
  const lab = {
    project, compose, up, manage, secret: env.BETTER_AUTH_SECRET,
    async start() {
      await writeFile(file, override);
      for (const [version, image] of Object.entries(images)) {
        ids[version] = await docker("image", "inspect", "--format", "{{.Id}}", image);
      }
      assert.notEqual(ids.a, ids.b, "Use two distinct local images");
      const config = JSON.parse(await compose("config", "--format", "json"));
      for (const item of [...Object.values(config.networks), ...Object.values(config.volumes)]) {
        assert.ok(!item.external && item.name.startsWith(project + "_"));
      }
      console.log(project, ids);
      started = true;
      await up("--wait", "db", "proxy", "management");
      const address = await port("db", 5432);
      db = new Pool({ connectionString: env.DATABASE_URL.replace("db:5432", address), statement_timeout: 5000 });
      lab.db = db;
      lab.proxy = env.BETTER_AUTH_URL = "http://" + await port("proxy", 80);
      assert.deepEqual(await lab.rows("select current_database(), current_setting('server_version_num')::int / 10000"),
        [[dbName, 17]]);
    },
    async rows(text, values) {
      return (await db.query({ text, values, rowMode: "array" })).rows;
    },
    async control(body, expected = 200) {
      const response = await fetch(lab.proxy + "/api/runtime/control", {
        headers: { authorization: "Bearer " + env.RUNTIME_DEPLOY_TOKEN, "content-type": "application/json" },
        method: body ? "POST" : "GET", body: JSON.stringify(body), redirect: "error",
      });
      assert.equal(response.status, expected, "control " + (body?.kind ?? "state") + " HTTP " + response.status);
      return response.json();
    },
    select(version) {
      env.RUNTIME_VERSION = version;
      env.RUNTIME_IMAGE = images[version];
    },
    async boot(version) {
      lab.select(version);
      await up("--force-recreate", "runner");
      lab.direct = "http://" + await port("web", 3000);
      for (const service of ["web", "runner"]) {
        const id = await compose("ps", "-q", service);
        assert.equal(await docker("inspect", "--format", "{{.Image}}", id), ids[version]);
      }
      await lab.ready();
    },
    async ready() {
      await until("ready " + env.RUNTIME_VERSION, async () => {
        const r = await fetch(lab.proxy + "/api/runtime/ready").catch(() => null);
        if (!r?.ok) return false;
        assert.deepEqual(await r.json(), { status: "ready", version: env.RUNTIME_VERSION });
        return true;
      }, 35000);
    },
    async close() {
      await db?.end();
      if (started) await compose("down", "-v", "-t", "5");
      await rm(dir, { recursive: true, force: true });
      console.log(project, "cleanup complete");
    },
  };
  return lab;
}

// Append a failing migration in the disposable container only. Exercise the real
// initializer, including the Drizzle journal transaction on an existing schema.
export async function failMigration(lab) {
  const result = await lab.compose("run", "--rm", "--pull", "never", "--no-deps", "-T", "migrate", "node", "-e", `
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
