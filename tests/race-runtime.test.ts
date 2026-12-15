import { probePublic, publicProof } from "../scripts/runtime/public-probe";
import { handoffDocument } from "../src/features/arena-playback/recovery-script";
import assert from "node:assert/strict";
import { drainExpired } from "../src/features/race-lifecycle/runtime";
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
    { NODE_ENV: "production" }, { RUNTIME_VERSION: "" }, { RUNTIME_SESSION: "configured" },
    { COOLIFY_RESOURCE_UUID: "configured" }, { DATABASE_URL: "postgres://db:5432/managed" },
    { DATABASE_URL: env.DATABASE_URL + "?host=db" },
  ]) assert.equal(localRunner({ ...env, ...change }), false);
});

test("DB 대기 시작 뒤 299999ms에는 유효하고 300000ms 정각에는 만료된다", () => {
  const start = 123456;
  const deadline = new Date(start + 300000);
  assert.equal(drainExpired(deadline, new Date(start + 299999)), false);
  assert.equal(drainExpired(deadline, new Date(start + 300000)), true);
});

test("공개 세 경로는 매번 현재 프로세스의 새 증거와 실제 안내·경기 응답을 모두 요구한다", async () => {
  const target = { version: "v2", generation: 2, requestId: "r", web: "w" };
  const signal = new AbortController().signal;
  const seen = new Set<string>();
  for (const fault of ["ok", "old", "generation", "cached", "document", "snapshot", "redirect", "offline", "ok"]) {
    const get: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname;
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.redirect, "error");
      assert.equal(init?.cache, "no-store");
      const nonce = new Headers(init?.headers).get("x-arena-probe")!;
      seen.add(nonce);
      if (fault === "offline") throw new Error("offline");
      if (fault === "redirect") return Response.redirect("https://example.invalid");
      const proof = publicProof(path, fault === "old" ? "v1" : target.version,
        fault === "generation" ? 1 : target.generation, fault === "cached" ? "stale" : nonce);
      const headers = { "x-arena-proof": proof };
      if (path === "/api/races/current") return Response.json({
        serverTime: new Date(), status: "WAITING", roundNumber: 0, sequence: 6,
        runtime: { phase: "ACTIVE", version: fault === "snapshot" ? "v1" : target.version },
      }, { headers });
      return new Response(fault === "document" && path === "/arena" ? "wrong" : handoffDocument,
        { headers: { ...headers, "content-type": "text/html" } });
    };
    assert.equal(await probePublic("https://example.invalid", target, signal, get), fault === "ok", fault);
  }
  assert.equal(seen.size, 27);
});
