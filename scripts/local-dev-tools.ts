import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { loadEnvConfig } from "@next/env";
import { Client } from "pg";
import { recoverGolden } from "../src/entities/wallet/local-golden";
import { bindVolume, recoverReset, resetLocal } from "./local-reset";
import { readNotice } from "../src/shared/local-dev/reset-server";
import { checkDatabase, type ToolsConfig } from "../src/shared/local-dev/database";
import { restoreClock } from "../src/shared/local-dev/clock-db";
import { lockRuntime } from "../src/features/race-lifecycle/runtime";
import { launchId, identitySql, localTarget, releaseSpectators, toolsConfig, withLocalDatabase } from "../src/shared/local-dev/database";

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8", timeout: 8000, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function verifyDocker(target: NonNullable<ReturnType<typeof localTarget>>) {
  const endpoint = docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}");
  if (!endpoint.startsWith("unix:///") || (process.env.DOCKER_HOST && !process.env.DOCKER_HOST.startsWith("unix:///"))) {
    throw new Error();
  }
  const candidates = docker("ps", "--no-trunc", "--format", "{{.ID}} {{.Ports}}").split("\n")
    .filter(line => line.split(" ").slice(1).includes("127.0.0.1:" + target.port + "->5432/tcp"));
  if (candidates.length !== 1) throw new Error();
  const id = candidates[0].split(" ")[0];
  const [container] = JSON.parse(docker("inspect", id));
  const labels = container.Config.Labels ?? {};
  const ports = container.NetworkSettings.Ports["5432/tcp"];
  const [mount] = container.Mounts;
  if (container.Config.Image !== "postgres:17" || ports.length !== 1 ||
      ports[0].HostIp !== "127.0.0.1" || ports[0].HostPort !== target.port ||
      container.Mounts.length !== 1 || mount.Type !== "volume" ||
      mount.Destination !== "/var/lib/postgresql/data") throw new Error();
  const [volume] = JSON.parse(docker("volume", "inspect", mount.Name));
  if (volume.Driver !== "local" || volume.Options ||
      docker("ps", "-aq", "--no-trunc", "--filter", "volume=" + mount.Name) !== id) throw new Error();

  // Never treat an unrelated Compose service as a standalone database.
  const compose = Object.keys({ ...labels, ...volume.Labels }).some(key => key.startsWith("com.docker.compose."));
  let project = "postgres-" + target.port;
  if (compose) {
    project = process.env.COMPOSE_PROJECT_NAME || basename(process.cwd()).toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(project) ||
        labels["com.docker.compose.project"] !== project || labels["com.docker.compose.service"] !== "db" ||
        labels["com.docker.compose.project.config_files"] !== join(process.cwd(), "compose.yaml") ||
        !container.Config.Env.includes("POSTGRES_DB=" + target.database) ||
        !container.Config.Env.includes("POSTGRES_USER=" + target.user) ||
        mount.Name !== project + "_postgres-data" || volume.Labels["com.docker.compose.project"] !== project ||
        volume.Labels["com.docker.compose.volume"] !== "postgres-data") throw new Error();
  }
  const identity = docker("exec", id, "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", target.user,
    "-d", target.database, "-c", identitySql);
  return { project, identity };
}

async function main() {
  loadEnvConfig(process.cwd(), true);
  const env = { ...process.env, NODE_ENV: process.env.NODE_ENV ?? "development" };
  const target = localTarget(env);
  if (!target) throw new Error();
  const { project, identity } = verifyDocker(target);
  const root = join(homedir(), ".treadmill-arena", project, identity.split(":")[0], "replays");
  const childEnv = {
    ...env, ARENA_LOCAL_RESET_RESULT: "", DATABASE_URL: target.connectionString, PORT: target.webPort,
    BETTER_AUTH_URL: target.origin, RACE_INTERNAL_ORIGIN: target.origin,
    RACE_STORAGE_MODE: "volume", RACE_VOLUME_DIR: root, ARENA_LOCAL_TOOLS: "1",
    ARENA_LOCAL_TOOLS_KEY: randomBytes(32).toString("hex"), ARENA_LOCAL_DB_ID: identity,
  };
  const config = toolsConfig(childEnv);
  if (!config) throw new Error();
  // A second launch on a busy web port must not start another runner.
  await new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(Number(target.webPort), "127.0.0.1", () => probe.close(() => resolve()));
  });
  const owner = new Client({
    connectionString: config.connectionString, connectionTimeoutMillis: 3000, lock_timeout: 3000,
    statement_timeout: 15_000, options: "-c synchronous_commit=on",
  });
  let stopping = false;
  let stopChildren = () => {};
  function stop() {
    stopping = true;
    stopChildren();
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  owner.on("error", () => {
    process.exitCode = 1;
    stop();
  });
  try {
    await owner.connect();
    await checkDatabase(owner, config);
    if (!(await owner.query("select pg_try_advisory_lock(1734439525,15) as held")).rows[0].held) throw new Error();
    await bindVolume(config, root);
    await owner.query("listen arena_local_reset");
    let outcome = await recoverReset(owner, config, root);
    while (!stopping) {
      if (outcome) console.log(outcome === "complete" ? "로컬 전체 초기화 완료 · 1라운드" : "초기화 취소 · 원래 데이터 복원");
      await mkdir(root, { recursive: true, mode: 0o700 });
      if (await realpath(root) !== root) throw new Error();
      childEnv.ARENA_LOCAL_RESET_RESULT = outcome ?? "";
      childEnv.ARENA_LOCAL_TOOLS_KEY = randomBytes(32).toString("hex");
      const current = toolsConfig(childEnv)!;
      await withLocalDatabase(current, "prepare", async (client, tx) => {
        await lockRuntime(tx);
        await restoreClock(tx, launchId(current), true);
        await recoverGolden(client, tx);
        await client.query("select request_id, action, result from devtools.commands limit 0");
      });
      if (stopping) break;
      console.log("로컬 개발 도구", target.origin, "· DB", target.database);
      const start = (...args: string[]) => spawn(process.execPath, args, { env: childEnv, stdio: "inherit" });
      const web = start(require.resolve("next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", target.webPort);
      const runner = start("out/race/features/race-lifecycle/main.js");
      let payload: string | undefined;
      stopChildren = () => {
        web.kill("SIGTERM");
        runner.kill("SIGTERM");
      };
      function onReset(message: { payload?: string }) {
        if (!stopping && !payload && message.payload && readNotice(current, message.payload)) {
          payload = message.payload;
          // NOTIFY may arrive before Next flushes the 202 response. Allow
          // that request to finish, then recheck the target after shutdown.
          const shutdown = stopChildren;
          setTimeout(shutdown, 400).unref();
        }
      }
      owner.on("notification", onReset);
      await Promise.all([web, runner].map(child => new Promise<void>(resolve => child.once("close", code => {
        if (!stopping && !payload) {
          process.exitCode = code ?? 1;
          stop();
        }
        resolve();
      }))));
      owner.off("notification", onReset);
      stopChildren = () => {};
      if (!payload || stopping) {
        await release(current);
        break;
      }
      const verified = verifyDocker(target);
      if (verified.identity !== identity || verified.project !== project) throw new Error();
      try {
        await resetLocal(owner, current, root, payload);
      } catch {
        console.error("전체 초기화 중단 · DB 잠금, 대상 변경, 기본 레이서와 리플레이 폴더를 확인하세요.");
      }
      // A lost COMMIT response is not proof of rollback. A broken connection
      // leaves the fence in place until a newly verified startup can recover.
      outcome = await recoverReset(owner, current, root) ?? "restored";
    }
  } finally {
    await owner.end();
  }
}

async function release(config: ToolsConfig) {
  await withLocalDatabase(config, "write", async (client, tx) => {
    await lockRuntime(tx);
    await restoreClock(tx, launchId(config));
    await releaseSpectators(client, config);
  }).catch(() => console.error("경기 시계와 가상 관중 세션 정리 실패. 다음 도구 실행 시 정리됩니다."));
}

main().catch(() => {
  console.error("로컬 도구 시작 실패. Docker PostgreSQL 17과 전용 볼륨, DB 설정·마이그레이션, 로컬 웹 포트와 리플레이 경로를 확인하세요. 초기화가 중단됐다면 같은 설정으로 pnpm dev:tools를 다시 실행하세요.");
  process.exitCode = 1;
});
