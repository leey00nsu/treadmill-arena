import assert from "node:assert/strict";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers.js";
import { encodeReplayGzip } from "../src/features/race-simulation/encode-replay.js";
import { simulateRace } from "../src/features/race-simulation/simulate-race.js";
import { decodeReplayGzip } from "../src/shared/replay/decode-replay.js";
import { replayAtViewingTime } from "../src/shared/replay/playback.js";
import { viewingSecondsAtTick } from "../src/shared/replay/timing.js";

async function checkRoundTrip(track: "STANDARD" | "BRAWL", count: number) {
  const entrants = getBaseRacerSeedRows().slice(0, count);
  const result = await simulateRace({ entrants, track, seed: 42 });
  const compressed = encodeReplayGzip(result);
  const replay = await decodeReplayGzip(compressed);
  const { frames, ...timingAndIds } = replay;
  assert.deepEqual(timingAndIds, {
    racerIds: entrants.map(({ id }) => id),
    ticksPerSecond: 60,
    frameIntervalTicks: 3,
    endTick: result.endTick,
    overtimeStartTick: result.overtimeStartTick,
    overtimePlaybackRate: 2,
    simulationDurationSeconds: result.simulationDurationSeconds,
    viewingDurationSeconds: result.viewingDurationSeconds,
  });
  assert.equal(frames.length, result.frames.length);
  let maxDistance = 0;
  let maxAngle = 0;
  for (const [index, original] of result.frames.entries()) {
    const decoded = frames[index];
    assert.equal(decoded.tick, original.tick);
    assert.ok(Math.abs(decoded.beltSpeedMetersPerSecond - original.beltSpeedMetersPerSecond) <= 0.000500001);
    assert.ok(Math.abs(decoded.inclineDegrees - original.inclineDegrees) <= 0.000500001);
    assert.equal(decoded.poses.length, entrants.length);
    for (const [racer, { position: p, rotation: q }] of original.poses.entries()) {
      const { position: r, rotation: s } = decoded.poses[racer];
      maxDistance = Math.max(maxDistance, Math.hypot(p.x - r.x, p.y - r.y, p.z - r.z));
      const norm = Math.hypot(s.x, s.y, s.z, s.w);
      assert.ok(Math.abs(norm - 1) < 1e-12);
      // 두 쿼터니언의 부호가 달라도 같은 회전이므로 최단 회전각을 비교한다.
      const dot = Math.abs(q.x * s.x + q.y * s.y + q.z * s.z + q.w * s.w);
      const cosine = dot / (Math.hypot(q.x, q.y, q.z, q.w) * norm);
      maxAngle = Math.max(maxAngle, 2 * Math.acos(Math.min(1, cosine)) * 180 / Math.PI);
    }
  }
  assert.ok(maxDistance <= 0.01);
  assert.ok(maxAngle <= 0.1);

  assert.ok(result.eliminations.length > 0);
  for (const event of result.eliminations) {
    const seconds = viewingSecondsAtTick(event.tick, 2);
    const atExit = replayAtViewingTime(replay, result.eliminations, seconds);
    assert.equal(atExit.tick, event.tick);
    assert.ok(atExit.eliminations.includes(event));
    const before = replayAtViewingTime(replay, result.eliminations, seconds - 0.001);
    assert.ok(!before.eliminations.includes(event));
  }
  return { track, count, endTick: replay.endTick, frames: frames.length, bytes: compressed.length, maxDistance, maxAngle };
}

test("Rapier poses, HUD and elimination ticks survive Node gzip and web decompression", async (context) => {
  context.diagnostic(JSON.stringify(await checkRoundTrip("STANDARD", 8)));
  context.diagnostic(JSON.stringify(await checkRoundTrip("BRAWL", 10)));
});
