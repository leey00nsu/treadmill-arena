import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { runRaceLoop } from "../src/features/race-lifecycle/loop";
import type { Preparation, Publication } from "../src/features/race-lifecycle/store";
import { createOperationRecorder, EVENT_BUFFER_LIMIT, monitorBatch } from "../src/shared/operation-events";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

type Event = Parameters<Parameters<typeof createOperationRecorder>[1]>[0][number];

test("기록 장애와 저장 응답 유실 중에도 다음 경기 준비·재시도·게시를 계속하고 복구 요약을 한 번 저장한다", async t => {
  const saved = new Map<string, Event>();
  const secret = "internal-error-marker";
  let offline = true;
  let lostReply = true;
  let writes = 0;
  const log = createOperationRecorder("RUNNER", async batch => {
    writes++;
    if (offline) throw new Error(secret);
    for (const event of batch) if (!saved.has(event.sourceId)) saved.set(event.sourceId, event);
    if (lostReply) {
      lostReply = false;
      throw new Error(secret);
    }
  });
  const stop = new AbortController();
  const track = getTrackSettings("STANDARD");
  const publication: Publication = {
    replayUrl: "replay", fallsUrl: "falls",
    result: { ...raceTiming(600, 2), track, racerIds: [], eliminations: [], falls: [], rankings: [] },
  };
  const rounds = EVENT_BUFFER_LIMIT * 3;
  const published: string[] = [];
  const failed: string[] = [];
  const errors = t.mock.method(console, "error", () => {});
  await runRaceLoop({
    async advance(): Promise<Preparation | null> {
      if (published.length === rounds) {
        stop.abort();
        return null;
      }
      return {
        raceId: randomUUID(), attempt: 1, monotonicDeadline: 4000, expiresAt: new Date(4000),
        trackConfig: track, input: { entrants: [], track: "STANDARD", seed: 42 },
      };
    },
    async fail(lease) {
      failed.push(lease.raceId);
      // Trigger the same background writer between failed preparation and retry.
      await log.flush();
      assert.ok(log.buffered <= EVENT_BUFFER_LIMIT);
      return {
        ...lease, attempt: 2, monotonicDeadline: 14000, expiresAt: new Date(14000),
        trackConfig: track, input: { entrants: [], track: "STANDARD", seed: 42 },
      };
    },
    async publish(lease, result) {
      assert.equal(lease.attempt, 2);
      assert.equal(result, publication);
      published.push(lease.raceId);
      return true;
    },
  }, async job => {
    if (job.attempt === 1) throw new Error(secret);
    return publication;
  }, stop.signal, () => 0, log);

  assert.equal(writes, rounds);
  assert.equal(published.length, rounds);
  assert.deepEqual(published, failed);
  assert.equal(log.buffered, EVENT_BUFFER_LIMIT);
  assert.equal(saved.size, 0);
  offline = false;
  await log.flush();
  await log.flush();
  await log.flush();
  assert.equal(writes, rounds + 2);
  assert.equal(log.buffered, 0);
  const events = [...saved.values()];
  assert.equal(events.length, EVENT_BUFFER_LIMIT + 1);
  assert.deepEqual(events.filter(e => e.kind === "PREPARATION_FAILED").map(e => [e.raceId, e.code]),
    failed.slice(0, EVENT_BUFFER_LIMIT).map(id => [id, "ATTEMPT_1"]));
  assert.deepEqual(events.filter(e => e.kind === "LOG_RECOVERED").map(e => [e.code, e.count]), [["RUNNER", rounds]]);
  assert.ok(!JSON.stringify([events, errors.mock.calls.map(c => c.arguments)]).includes(secret));
});

test("연속 DB 재시도는 최초 장애와 작업별 복구 횟수만 남기고 정상 폴링은 기록하지 않는다", async () => {
  const events: Event[] = [];
  let ms = 1000;
  const log = createOperationRecorder("RUNNER", async batch => { events.push(...batch); }, () => new Date(ms));
  log.started();
  log.database("RACE", true);
  for (let i = 0; i < 500; i++) log.database("RACE", false);
  log.database("MARQUEE", false);
  ms = 2000;
  log.database("RACE", true);
  log.database("RACE", true);
  log.database("MARQUEE", true);
  await Promise.all([log.flush(), log.flush()]);
  assert.deepEqual(events.map(e => [e.kind, e.code, e.count, +e.occurredAt]), [
    ["SERVER_STARTED", "RUNNER", 1, 1000], ["DB_RETRY", "RACE", 1, 1000], ["DB_RETRY", "MARQUEE", 1, 1000],
    ["DB_RECOVERED", "RACE", 500, 2000], ["DB_RECOVERED", "MARQUEE", 1, 2000],
  ]);
});

test("반환된 실패와 예외가 이어지면 실패 없는 배치에서만 한 번 복구를 기록한다", async () => {
  for (const job of ["SPECTATORS", "ACHIEVEMENTS", "SETTLEMENT"] as const) {
    const events: Event[] = [];
    const log = createOperationRecorder("RUNNER", async batch => { events.push(...batch); });
    const run = (n: number) => monitorBatch(log, job, new AbortController().signal, async () => {
      if (n < 0) throw new Error("offline");
      return n;
    });
    await run(2);
    await assert.rejects(run(-1), /offline/);
    await run(1);
    await log.flush();
    assert.deepEqual(events.map(e => e.kind), ["DB_RETRY"]);
    await run(0);
    await run(0);
    await log.flush();
    assert.deepEqual(events.map(e => [e.code, e.kind, e.count]), [[job, "DB_RETRY", 1], [job, "DB_RECOVERED", 3]]);
  }
});
