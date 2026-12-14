import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("운영은 Dockerfile 하나로 기동하고 로컬 PostgreSQL Compose는 유지한다", () => {
  for (const path of [
    "compose.prod.yaml", "compose.management.yaml", ".github/workflows/runtime.yml",
    "src/app/api/runtime/control/route.ts", "scripts/runtime/manager.ts", "scripts/runtime/deploy.mjs",
  ]) assert.ok(!existsSync(path), path);
  assert.match(readFileSync("compose.yaml", "utf8"), /postgres:17/);
  const docker = readFileSync("Dockerfile", "utf8");
  const [build, runtime] = docker.split("\nFROM ");
  for (const step of ["lint", "typecheck", "test:auth", "test:props", "test:race", "test:wallet", "test:betting", "build", "build:init"]) {
    assert.ok(build.includes("pnpm " + step), step);
  }
  assert.match(runtime, /CMD \["node", "out\/init\/scripts\/runtime\/supervisor.js"\]/);
  assert.match(runtime, /EXPOSE 3000\nHEALTHCHECK .*--start-period=540s/);
  assert.match(runtime, /127.0.0.1:3000\/api\/runtime\/ready/);
  assert.doesNotMatch(docker, /DATABASE_URL|SECRET|TOKEN|ghcr\.io|docker\.sock/);
  const ignore = readFileSync(".dockerignore", "utf8");
  assert.ok(ignore.includes("**/.env*") && ignore.includes("!tests/") && ignore.includes("**/.git"));
});
