import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { closeSync, constants, existsSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { readRuntimeState } from "../../src/features/race-lifecycle/runtime";
import { adoptLegacy, checkPublic, coordinate, directVersion, type PublicTarget, type Unit } from "../../src/features/race-lifecycle/runtime-direct";
import * as schema from "../../src/shared/db/schema";
import { probePublic } from "./public-probe";
import { gateway } from "./gateway";

const rejected = "/var/lib/arena/rejected";
const root = "/data/replays";
const origin = "http://127.0.0.1:3001";
let server: ReturnType<typeof gateway> | undefined;
const shutdown = new AbortController();
const children = new Set<ChildProcess>();
const writer = 1000;
const reader = 10001;
let failed = false;

function stop(error = false) {
  if (shutdown.signal.aborted) return;
  failed = error;
  shutdown.abort();
  server?.close();
  server?.closeAllConnections();
  // 두 자식의 UID가 다르므로 종료 전달 시에만 감독자의 권한을 복원한다.
  if (process.geteuid!() === writer) process.seteuid!(0);
  for (const child of children) child.kill("SIGTERM");
  setTimeout(() => {
    for (const child of children) child.kill("SIGKILL");
  }, 8000).unref();
  setTimeout(() => process.exit(1), 12_000).unref();
}

function launch(args: string[], env: NodeJS.ProcessEnv, uid: number, init = false) {
  const child = spawn(process.execPath, args, {
    env, uid, gid: uid, stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  children.add(child);
  child.on("error", () => stop(true));
  child.once("close", code => {
    children.delete(child);
    if ((!init || code !== 0) && !shutdown.signal.aborted) {
      console.error("실행 자식 종료", args[0], code);
      stop(true);
    }
  });
  return child;
}

// flock(fd)는 부모와 공유하는 열린 파일에 적용된다. 강제 종료도 커널이 회수한다.
function locked(fd: number) {
  const { status } = spawnSync("flock", ["-n", "3"], {
    stdio: ["ignore", "ignore", "ignore", fd], timeout: 1000, env: { PATH: process.env.PATH, NODE_ENV: "production" },
  });
  if (status !== 0 && status !== 1) throw new Error("볼륨 잠금 확인 실패");
  return status === 1;
}

function fileLocked(version: string) {
  if (!directVersion.test(version)) throw new Error("소유자 식별 실패");
  // 파일 부재는 다른 볼륨이거나 잘못된 복구다. 소유자 종료로 해석하지 않는다.
  const fd = openSync(root + "/." + version, constants.O_RDONLY | constants.O_NOFOLLOW);
  try { return locked(fd); } finally { closeSync(fd); }
}

function identify() {
  const file = "/var/lib/arena/unit";
  if (!existsSync(file)) writeFileSync(file, randomUUID(), { flag: "wx", mode: 0o600 });
  const source = readFileSync("/app/source-commit", "utf8").trim();
  const version = "direct." + source + "." + readFileSync(file, "utf8");
  if (!directVersion.test(version)) throw new Error("소스 또는 실행 ID 오류");
  return version;
}

async function main() {
  const { DATABASE_URL, BETTER_AUTH_URL, BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  const url = BETTER_AUTH_URL && URL.parse(BETTER_AUTH_URL);
  if (existsSync(rejected) || !DATABASE_URL?.trim() || !BETTER_AUTH_SECRET || BETTER_AUTH_SECRET.trim().length < 32 ||
      !url || (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) ||
      !BETTER_AUTH_URL || new URL(BETTER_AUTH_URL).origin !== BETTER_AUTH_URL ||
      Boolean(GOOGLE_CLIENT_ID?.trim()) !== Boolean(GOOGLE_CLIENT_SECRET?.trim())) throw new Error("설정 오류");
  const volume = statSync(root);
  if (volume.uid !== writer || (volume.mode & 0o022) ||
      !readFileSync("/proc/self/mountinfo", "utf8").includes(" /data/replays ")) throw new Error("볼륨 오류");
  const version = identify();
  process.setgroups!([]);
  const base = {
    PATH: process.env.PATH, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", DATABASE_URL,
    RACER_ASSET_VERSION: process.env.RACER_ASSET_VERSION,
  } as const;
  const init = launch(["out/init/scripts/runtime/init.js"], base, writer, true);
  const [code] = await once(init, "close");
  if (code !== 0 || shutdown.signal.aborted) return;
  const client = new Client({ connectionString: DATABASE_URL, connectionTimeoutMillis: 3000,
    statement_timeout: 3000, query_timeout: 4000, idle_in_transaction_session_timeout: 5000 });
  client.on("error", () => stop(true));
  let fd: number | undefined;
  try {
    await client.connect();
    const { rows: [row] } = await client.query(
      "select pg_backend_pid() as pid, pg_try_advisory_lock(1734439526,hashtext($1)) as held", [version]);
    if (!row.held) throw new Error("중복 실행");
    const db = drizzle(client, { schema });
    const initial = await readRuntimeState(db);
    // 같은 컨테이너를 재시작해도 최초 요청 세대를 갱신하지 않는다.
    const generation = "/var/lib/arena/generation";
    if (!existsSync(generation)) writeFileSync(generation, String(initial.generation), { flag: "wx", mode: 0o600 });
    const unit: Unit = { version, session: row.pid, web: randomUUID(), runner: randomUUID(),
      initialGeneration: Number(readFileSync(generation, "utf8")), fileLocked };
    const env = {
      ...base, RUNTIME_VERSION: version, RUNTIME_SESSION: String(unit.session), RUNTIME_WEB: unit.web,
      RACE_STORAGE_MODE: "volume", RACE_VOLUME_DIR: root,
    };
    if (shutdown.signal.aborted) return;
    // 재시작 때 이전 잠금 파일이 없으면 다른 볼륨에서 경기 진행을 허용하지 않는다.
    const existing = initial.currentVersion === version || initial.deployment?.targetVersion === version;
    process.seteuid!(writer);
    fd = openSync(root + "/." + version, (existing ? 0 : constants.O_CREAT) | constants.O_RDWR | constants.O_NOFOLLOW, 0o600);
    if (locked(fd)) throw new Error("중복 실행");
    process.seteuid!(0);
    launch(["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3001"], {
      ...env, NEXT_MANUAL_SIG_HANDLE: "1", BETTER_AUTH_URL, BETTER_AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
      ADMIN_EMAILS: process.env.ADMIN_EMAILS, OPENAI_API_KEY: process.env.OPENAI_API_KEY, OPENAI_MODEL: process.env.OPENAI_MODEL,
    }, reader);
    let lastProbe = -Infinity;
    const runner = launch(["out/race/features/race-lifecycle/main.js"], {
      ...env, RUNTIME_RUNNER: unit.runner, RACE_INTERNAL_ORIGIN: origin,
    }, writer);
    process.setgid!(writer);
    process.seteuid!(writer);
    runner.on("message", message => {
      if (message === "volume-ready") lastProbe = performance.now();
    });
    const buildFile = "/app/.next/BUILD_ID";
    const buildId = existsSync(buildFile) ? readFileSync(buildFile, "utf8") : undefined;
    server = gateway(origin, version, BETTER_AUTH_URL, shutdown.signal, buildId);
    server.on("error", () => stop(true));
    server.listen(3000, "0.0.0.0");
    const started = performance.now();
    let previous = "";
    let checking = false;
    let proof: PublicTarget | undefined;
    let retryAt = 0;
    let unavailableSince: number | undefined;
    while (!shutdown.signal.aborted) {
      const prepared = performance.now() - lastProbe < 2500;
      if (!prepared && !previous && performance.now() - started > 60_000) throw new Error("준비 시간 초과");
      if (prepared || previous) {
        const status = await coordinate(db, unit, prepared);
        // 잠금을 보유한 채 자식이 멈추면 감독자가 둘 다 회수한 뒤 정상 복구 경로에 맡긴다.
        if (status === "unavailable") {
          unavailableSince ??= performance.now();
          if (performance.now() - unavailableSince >= 20_000) throw new Error("활성 상태 복구 시간 초과");
        } else {
          unavailableSince = undefined;
        }
        // 공개 응답을 기다리는 동안에도 준비 검사·30초 경고·소유권 감시는 계속한다.
        if (status === "active" || status === "pending") {
          // Awaiting the DB can overlap completion of a previous network probe.
          const completed = proof;
          proof = undefined;
          const result = await checkPublic(db, unit, completed);
          if (result?.warn) console.warn("공개 경로 확인 30초 지연", version, result.generation);
          const target = result?.target;
          if (target && !proof && !checking && performance.now() >= retryAt) {
            checking = true;
            void probePublic(BETTER_AUTH_URL, target, shutdown.signal).then(ok => {
              if (ok) proof = target;
              retryAt = performance.now() + 1000;
              checking = false;
            });
          }
        }
        if (status !== previous) console.info("runtime", version, status);
        if (status === "legacy" && process.argv[2] === "--adopt" && process.argv[3]) {
          if (!await adoptLegacy(db, process.argv[3], unit)) throw new Error("이행 조건 불충족");
        } else if (status === "legacy" || status === "rejected") {
          stop(true);
          if (status === "rejected") writeFileSync(rejected, version, { mode: 0o600 });
        }
        previous = status;
      }
      await sleep(450, undefined, { signal: shutdown.signal }).catch(() => {});
    }
  } finally {
    stop(true);
    await Promise.all([...children].map(child => once(child, "close").catch(() => {})));
    await client.end();
    if (fd !== undefined) closeSync(fd);
  }
}

process.once("SIGTERM", () => stop());
process.once("SIGINT", () => stop());
main().catch(() => {
  console.error("운영 실행 실패. 설정과 DB, 볼륨 및 소유권을 확인하세요.");
  stop(true);
}).finally(() => { process.exitCode = failed ? 1 : 0; });
