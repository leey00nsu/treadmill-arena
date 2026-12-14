import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { control, validCommand } from "../src/app/api/runtime/handler";
import { localRunner } from "../src/features/race-lifecycle/runtime-config";
import { test } from "node:test";
import { canSwitch, signalsReady, type RuntimeSignal } from "../src/features/race-lifecycle/runtime";

test("교체는 종료·취소 15초 정각부터 미정산이 없을 때만 허용한다", () => {
  const now = new Date(15_000);
  for (const race of [
    { status: "FINISHED", finishedAt: new Date(0), cancelledAt: null },
    { status: "CANCELLED", cancelledAt: new Date(0), finishedAt: null },
  ] as const) {
    assert.equal(canSwitch(race, false, new Date(14_999)), false);
    assert.equal(canSwitch(race, true, now), false);
    assert.equal(canSwitch(race, false, now), true);
  }
  for (const status of ["BETTING", "LOCKED", "RACING"] as const) {
    assert.equal(canSwitch({ status, finishedAt: null, cancelledAt: null }, false, now), false);
  }
  assert.equal(canSwitch(undefined, true, now), false);
  assert.equal(canSwitch(undefined, false, now), true);
});

test("같은 세대·버전의 새 웹과 실행기 준비 신호를 모두 요구한다", () => {
  const ids = { web: "a", runner: "b" };
  const base = { generation: 3, version: "v2", startedAt: new Date(100), seenAt: new Date(200),
    readyAt: new Date(200), stoppedAt: null };
  const web: RuntimeSignal = { ...base, role: "web", instanceId: ids.web };
  const runner: RuntimeSignal = { ...base, role: "runner", instanceId: ids.runner };
  const ready = (signals: RuntimeSignal[], now = 3199) =>
    signalsReady(signals, ids, 3, "v2", new Date(100), new Date(now));
  assert.equal(ready([web, runner]), true);
  assert.equal(ready([web, runner], 3200), false);
  assert.equal(ready([web]), false);
  for (const change of [
    { instanceId: "old" }, { generation: 2 }, { version: "v1" }, { stoppedAt: new Date(300) },
    { startedAt: new Date(99) }, { readyAt: null }, { readyAt: new Date(3200) },
  ]) assert.equal(ready([web, { ...runner, ...change }]), false);
});

test("로컬 예외는 관리 설정이 없는 개발용 루프백 연결에만 적용한다", () => {
  const env = { DATABASE_URL: "postgres://127.0.0.1:5432/local" };
  assert.equal(localRunner(env), true);
  const s3 = { NODE_ENV: "production", DATABASE_URL: "postgres://db/legacy", RACE_S3_BUCKET: "legacy" };
  assert.equal(localRunner(s3), true);
  assert.equal(localRunner({ ...s3, RUNTIME_VERSION: "managed" }), false);
  assert.equal(localRunner({ ...s3, RACE_STORAGE_MODE: "volume" }), false);
  for (const change of [
    { NODE_ENV: "production" }, { RUNTIME_VERSION: "" }, { RUNTIME_DEPLOY_TOKEN: "configured" },
    { COOLIFY_RESOURCE_UUID: "configured" }, { DATABASE_URL: "postgres://db:5432/managed" },
    { DATABASE_URL: env.DATABASE_URL + "?host=db" },
  ]) assert.equal(localRunner({ ...env, ...change }), false);
});

test("관리 제어는 HTTPS 전용 자격과 명시적 전이만 허용한다", async () => {
  const token = randomUUID();
  const send = (protocol: string, authorization: string, key?: string) => control(
    new Request(protocol + "://arena.invalid/api/runtime/control", {
      headers: { authorization, cookie: "session=test" },
    }), undefined, key,
  );
  assert.equal((await send("http", "Bearer " + token, token)).status, 403);
  assert.equal((await send("https", "Bearer " + token)).status, 403);
  assert.equal((await send("https", "Bearer " + randomUUID(), token)).status, 403);
  assert.equal((await send("https", "Bearer " + token, token)).status, 503);
  const valid = { kind: "request", requestId: "r2", currentVersion: "v1", targetVersion: "v2", expectedGeneration: 1 };
  assert.ok(validCommand(valid));
  for (const change of [{ expectedGeneration: 0 }, { kind: "install" }, { targetVersion: "" },
    { requestId: "bad\nkey" }, { generation: 1 }]) assert.ok(!validCommand({ ...valid, ...change }));
  assert.ok(!validCommand({ kind: "install", requestId: "d1", expectedGeneration: 0, targetVersion: "v1" }));
});
