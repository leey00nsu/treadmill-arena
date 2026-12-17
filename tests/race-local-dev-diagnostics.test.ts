import assert from "node:assert/strict";
import { test } from "node:test";
import { createCommandLog } from "../src/features/local-dev-tools/command-log";
import { createLog, recordPlayback } from "../src/features/local-dev-tools/diagnostics";
import { EditError } from "../src/features/local-dev-tools/editor";
import { reportPlayback } from "../src/shared/local-dev/telemetry";

test("서버 기록과 브라우저 합산 기록은 최신 500건을 유지하고 재조회 시 중복되지 않는다", () => {
  const server = createCommandLog();
  const tab = createLog();
  server.request({ action: "logout" });
  for (let i = 0; i < 500; i++) server.success({ action: "check" });
  const events = server.after(0);
  assert.equal(events.length, 500);
  assert.ok(events.every(row => row.category === "success"));
  tab.merge(events);
  assert.deepEqual(server.after(tab.cursor()), []);
  tab.add("audio", "음향");
  tab.merge(events);
  const merged = tab.snapshot();
  assert.equal(merged.length, 500);
  assert.equal(merged[0].category, "audio");
  assert.equal(new Set(merged.map(row => row.id)).size, 500);
  server.request({ action: "logout" });
  assert.equal(server.after(tab.cursor()).length, 1);
  tab.merge(server.after(tab.cursor()));
  assert.equal(tab.snapshot()[0].category, "request");
  assert.equal(tab.snapshot().length, 500);
});

test("명령·일괄 결과와 실패 원인은 허용된 값만 남긴다", () => {
  const server = createCommandLog();
  const command = { action: "nickname" as const, nickname: "secret-name", scope: "secret-session", requestId: "secret-id" };
  server.request(command);
  server.success(command);
  server.failure(command, new Error("secret-key secret@example.test"));
  server.failure(command, new EditError("잔액이 부족합니다. secret-session"));
  const result = { requested: 4, accepted: 1, poor: 1, duplicate: 2, users: ["secret-user"], message: "secret-copy" };
  server.batch({ action: "marquee", op: "submit", count: 4, phrase: 1, review: "approve", intervalMs: 0 }, result);
  const entries = server.after(0);
  assert.doesNotMatch(JSON.stringify(entries), /secret|@|scope|requestId|nickname/);
  assert.match(entries[0].message, /1\/4건 성공.*중복 2.*잔액 부족 1/);
  assert.match(entries[1].message, /잔액/);
  assert.deepEqual(entries.map(row => row.category), ["rejected", "rejected", "rejected", "success", "request"]);
});

test("실제 프레임과 시차를 수집하고 구독 해제 뒤에는 표본을 기록하지 않는다", () => {
  const log = createLog();
  const stop = recordPlayback(log);
  reportPlayback("receive");
  reportPlayback("offset", -12.5);
  reportPlayback("error");
  reportPlayback("music");
  for (let i = 0; i <= 50; i++) reportPlayback("frame", i * 20);
  stop();
  reportPlayback("disconnect");
  reportPlayback("frame", 2500);
  const events = log.snapshot();
  assert.deepEqual(events.map(row => row.category), ["fps", "audio", "replay", "clock", "sse"]);
  assert.equal(events[0].message, "50 FPS");
  assert.match(events[3].message, /-12 ms/);
});
