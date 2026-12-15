import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

// 카탈로그 변환만 별도 프로세스에서 한다. 테스트 본체와 워커는 일반 Node에서 실행한다.
const catalog = JSON.parse(execFileSync(process.execPath, ["--import", "tsx", "-e", `
  const { getBaseRacerSeedRows } = require("./src/entities/racer/base-racers.ts");
  process.stdout.write(JSON.stringify(getBaseRacerSeedRows().slice(0, 10)));
`], { encoding: "utf8" }));
const entrants = catalog.slice(0, 8);
const input = { entrants, seed: 28, track: "STANDARD" };

const root = mkdtempSync(join(tmpdir(), "race-worker-"));
after(() => rmSync(root, { recursive: true, force: true }));
const rapier = "node_modules/@dimforge/rapier3d-compat";
cpSync(realpathSync(rapier), join(root, rapier), { recursive: true });
cpSync("out/race", join(root, "build"), { recursive: true });
const load = createRequire(join(root, "caller.cjs"));
const { getTrackSettings } = load("./build/shared/replay/track.js");
const { getBaseRacerSeedRows } = load("./build/entities/racer/base-racers.js");
const { runRace } = load("./build/features/race-simulation/server.js");
const { decodeReplayGzip } = load("./build/shared/replay/decode-replay.js");

// 시험용 워커만 바꾸고 부모는 실제 빌드한 모듈을 그대로 사용한다.
mkdirSync(join(root, "fixture"));
copyFileSync(join(root, "build/features/race-simulation/server.js"), join(root, "fixture/server.js"));
writeFileSync(join(root, "fixture/worker.js"), `
  const { workerData } = require("node:worker_threads");
  if (workerData.seed === 0) process.exit(0);
  if (workerData.seed === 1) setInterval(() => {}, 1000);
  else require("../build/features/race-simulation/worker.js");
`);
const { runRace: runFixture } = load("./fixture/server.js");

async function observe(t, call, { error, timeoutOrder, expectedErrors } = {}) {
  const schedule = t.mock.method(globalThis, "setTimeout");
  const cancel = t.mock.method(globalThis, "clearTimeout");
  let worker;
  let exits = 0;
  let errors = 0;
  let messages = 0;
  let terminate;
  process.once("worker", (created) => {
    worker = created;
    terminate = t.mock.method(worker, "terminate");
    worker.on("error", () => errors++);
    worker.on("exit", () => exits++);
    worker.on("message", () => messages++);
    if (timeoutOrder) {
      // 같은 메시지를 처리하는 도중 만료 콜백을 앞이나 뒤에 넣어 두 순서를 재현한다.
      const expire = schedule.mock.calls[0].arguments[0];
      if (timeoutOrder === "first") worker.prependOnceListener("message", expire);
      else worker.once("message", expire);
    }
  });

  try {
    const pending = call();
    const timer = schedule.mock.calls[0].result;
    let output;
    if (error) {
      await assert.rejects(pending, (failure) => {
        assert.match(failure.message, error);
        assert.ok(!("result" in failure) && !("replayGzip" in failure));
        return true;
      });
    } else {
      output = await pending;
    }
    assert.equal(messages, error && !timeoutOrder ? 0 : 1);
    assert.equal(exits, 1);
    if (expectedErrors !== undefined) assert.equal(errors, expectedErrors);
    assert.equal(worker.threadId, -1);
    assert.equal(terminate.mock.callCount(), 1);
    assert.equal(cancel.mock.calls.filter(({ arguments: args }) => args[0] === timer).length, 1);
    for (const event of ["message", "messageerror", "error", "exit"]) {
      assert.equal(worker.listenerCount(event), 0);
    }
    return output;
  } finally {
    t.mock.restoreAll();
  }
}

test("일반 Node에서 각 트랙의 설정, 순위, 이벤트와 같은 경주의 Gzip을 한 번에 받는다", async (t) => {
  for (const [preset, seed, start, rampEnd, regulationMax, incline, width, friction, overtime] of [
    ["STANDARD", 42, 1, 7, 11, 1, 5, 0.75, { survivors: 2, endTick: 5400, speed: 14 }],
    ["STEEP_INCLINE", 42, 1, 7, 11, 5, 5, 0.75],
    ["HIGH_SPEED", 42, 1.75, 9, 13, 1, 5, 0.75],
    ["BRAWL", 42, 1, 7, 11, 1, 2.75, 0.75],
    ["SLIPPERY", 42, 1, 7, 11, 1, 5, 0.12],
    ["STANDARD", 23, 1, 7, 11, 1, 5, 0.75, { survivors: 1, endTick: 4720, speed: 12.867 }],
    ["STANDARD", 28, 1, 7, 11, 1, 5, 0.75],
  ]) {
    // 조정 전 arcade-v2 출전은 신형 충돌체와 이전 물리 스탯으로 계산한다.
    const legacy = getBaseRacerSeedRows("base");
    const racers = (preset === "BRAWL" ? catalog : entrants).map((r, i) => {
      const { mass, friction, restitution } = legacy[i];
      return { ...r, mass, friction, restitution };
    });
    const trackConfig = getTrackSettings(preset, "legacy");
    const { result, replayGzip } = await observe(t, () => runRace({ track: preset, trackConfig, seed, entrants: racers }));
    assert.equal(replayGzip.byteOffset, 0);
    assert.equal(replayGzip.buffer.byteLength, replayGzip.byteLength);
    const replay = await decodeReplayGzip(replayGzip);
    const { track, rankings, eliminations, falls, collisions, ...metadata } = JSON.parse(JSON.stringify(result));
    assert.deepEqual(track, {
      preset, lengthMeters: 9, widthMeters: width, beltFriction: friction,
      beltSpeedMetersPerSecond: start, rampEndSpeedMetersPerSecond: rampEnd, accelerationSeconds: 20,
      postRampAccelerationMetersPerSecondSquared: 0.1, regulationMaxSpeedMetersPerSecond: regulationMax,
      startInclineDegrees: incline, regulationEndInclineDegrees: incline,
    });
    assert.deepEqual(metadata.racerIds, racers.map(({ id }) => id));
    assert.deepEqual(rankings.map(({ rank }) => rank), racers.map((_, i) => i + 1));
    assert.deepEqual(rankings.map(({ racerId }) => racerId).sort(), [...metadata.racerIds].sort());
    assert.equal(eliminations.length, racers.length - (overtime?.survivors ?? 1));
    assert.deepEqual(eliminations.map(({ racerId, tick }) => [racerId, tick]).sort(),
      rankings.filter(({ eliminatedAtTick }) => eliminatedAtTick !== null)
        .map(({ racerId, eliminatedAtTick }) => [racerId, eliminatedAtTick]).sort());
    const { frames, ...header } = replay;
    assert.deepEqual(header, metadata);
    assert.ok(Array.isArray(collisions));
    assert.deepEqual(falls.map(({ racerId, startTick }) => [racerId, startTick]),
      eliminations.map(({ racerId, tick }) => [racerId, tick]));
    for (const { racerId, startTick, samples } of falls) {
      const last = samples.at(-1);
      assert.ok(last.tick > 0 && last.tick <= 300 && last.position.y < -2);
      assert.deepEqual(samples.map(({ tick }) => tick),
        Array.from({ length: Math.ceil(last.tick / 3) + 1 }, (_, i) => Math.min(i * 3, last.tick)));
      const frozen = frames[Math.ceil(startTick / 3)].poses[metadata.racerIds.indexOf(racerId)];
      for (const axis of ["x", "y", "z"]) {
        assert.ok(Math.abs(frozen.position[axis] - samples[0].position[axis]) <= 0.005001);
      }
    }
    assert.equal(frames.at(-1).tick, result.endTick);
    assert.equal(frames[0].poses.length, racers.length);
    assert.equal(frames[0].beltSpeedMetersPerSecond, start);
    assert.equal(frames[200].beltSpeedMetersPerSecond, (start + rampEnd) / 2);
    assert.equal(frames[400].beltSpeedMetersPerSecond, rampEnd);
    for (const frame of frames) {
      assert.equal(frame.inclineDegrees, incline);
      if (frame.tick > 1200) {
        const expected = regulationMax + (frame.tick - 3600) / 600;
        assert.ok(Math.abs(frame.beltSpeedMetersPerSecond - expected) <= 0.0005);
      }
    }
    if (overtime) {
      assert.equal(header.endTick, overtime.endTick);
      assert.equal(header.overtimeStartTick, 3600);
      assert.equal(header.overtimePlaybackRate, 3);
      assert.deepEqual([2400, 3597, 3600, 3603, 4050, 4500].map((tick) => frames[tick / 3].beltSpeedMetersPerSecond),
        [9, 10.995, 11, 11.005, 11.75, 12.5]);
      assert.equal(frames.at(-1).beltSpeedMetersPerSecond, overtime.speed);
    } else {
      assert.equal(header.overtimeStartTick, null);
    }
  }
});

for (const [name, run, invalid, error, timeout] of [
  ["입력 오류", runRace, { entrants: entrants.slice(1) }, /8–10 entrants/],
  // 물리 검증은 통과하지만 UTF-8 변환 시 255바이트를 넘는다.
  ["물리 계산 후 인코딩 실패", runRace, {
    entrants: [{ ...entrants[0], id: "가".repeat(86) }, ...entrants.slice(1)],
  }, /Replay racer ID too long/],
  ["응답 없는 정상 코드 종료", runFixture, { seed: 0 }, /exited before responding.*code 0/],
  ["응답 대기 시간 초과", runFixture, { seed: 1 }, /timed out/, 50],
]) {
  test(`${name} 후 정리하고 다음 경주를 실행한다`, async (t) => {
    await observe(t, () => run({ ...input, ...invalid }, timeout), { error });
    const { result } = await observe(t, () => run(input));
    assert.equal(result.rankings.length, 8);
  });
}

test("메시지와 시간 만료가 경쟁하면 먼저 도착한 결과만 확정한다", async (t) => {
  await observe(t, () => runRace(input), { timeoutOrder: "first", error: /timed out/ });
  const { result } = await observe(t, () => runRace(input), { timeoutOrder: "last" });
  assert.equal(result.rankings.length, 8);
});

for (const [fault, error, steps] of [
  ["missing-floor", /within 300 ticks/, 300],
  ["invalid-pose", /non-finite pose/, 8],
]) {
  test(`두 번째 낙하 실패(${fault}) 시 부분 전송 없이 모든 세계와 워커를 정리한다`, async (t) => {
    const directory = join(root, fault);
    mkdirSync(directory);
    copyFileSync(join(root, "build/features/race-simulation/server.js"), join(directory, "server.js"));
    // 격리 사본에서만 Rapier 관찰 지점을 넣는다. 성공·실패 모두 실제 워커 진입점을 통과한다.
    writeFileSync(join(directory, "worker.js"), `
      const { World, ShapeType } = require("@dimforge/rapier3d-compat");
      const { appendFileSync } = require("node:fs");
      const trace = (event) => appendFileSync(__dirname + "/trace", event + "\\n");
      const fall = require("../build/features/race-simulation/fall.js");
      const simulate = fall.simulateFall;
      fall.simulateFall = (...args) => {
        const result = simulate(...args);
        trace("landed " + result.racerId);
        return result;
      };
      const worlds = new Map();
      const { createRigidBody, createCollider, free, step } = World.prototype;
      let ticks = 0;
      World.prototype.createRigidBody = function (...args) {
        if (!worlds.has(this)) {
          worlds.set(this, worlds.size);
          trace("created " + worlds.get(this));
        }
        const body = createRigidBody.apply(this, args);
        if (worlds.get(this) === 2 && "${fault}" === "invalid-pose") {
          const translation = body.translation.bind(body);
          body.translation = () => ticks === 8 ? { x: 0, y: NaN, z: 0 } : translation();
        }
        return body;
      };
      World.prototype.step = function (...args) {
        if (worlds.get(this) === 2) ticks++;
        return step.apply(this, args);
      };
      World.prototype.createCollider = function (desc, ...args) {
        if (worlds.get(this) === 2 && "${fault}" === "missing-floor" && desc.shape.type === ShapeType.HalfSpace) {
          desc.setTranslation(0, -1000, 0);
        }
        return createCollider.call(this, desc, ...args);
      };
      World.prototype.free = function () {
        const index = worlds.get(this);
        free.call(this);
        trace("freed " + index + (index === 2 ? " at " + ticks : ""));
      };
      require("../build/features/race-simulation/worker.js");
    `);
    const run = load(join(directory, "server.js")).runRace;
    await observe(t, () => run(input), { error, expectedErrors: 1 });
    const trace = readFileSync(join(directory, "trace"), "utf8").trim().split("\n");
    assert.deepEqual(trace.filter((event) => !event.startsWith("freed")), [
      "created 0", "created 1", "landed tennis-ball", "created 2",
    ]);
    assert.deepEqual(trace.filter((event) => event.startsWith("freed")).sort(),
      ["freed 0", "freed 1", `freed 2 at ${steps}`]);

    const { result, replayGzip } = await observe(t, () => runRace(input), { expectedErrors: 0 });
    assert.equal(result.rankings.length, 8);
    assert.equal(result.falls.length, 7);
    assert.equal(result.falls[1].racerId, "cola-can");
    assert.equal((await decodeReplayGzip(replayGzip)).endTick, 3326);
  });
}

test("신형의 다섯 프리셋과 저장한 설정을 동일하게 재생하고 혼합 설정을 거절한다", async () => {
  for (const [preset, start, ramp, max, incline, width, friction] of [
    ["STANDARD", 1, 7, 11, 1, 5, 0.84],
    ["STEEP_INCLINE", 1, 7, 11, 3, 5, 0.84],
    ["HIGH_SPEED", 2, 10, 14, 2, 5, 0.84],
    ["BRAWL", 1, 7, 11, 1, 2.6, 0.84],
    ["SLIPPERY", 1.25, 7.5, 11.5, 1, 5, 0.12],
  ]) {
    const trackConfig = {
      preset, version: 3, lengthMeters: 9, widthMeters: width, beltFriction: friction,
      beltSpeedMetersPerSecond: start, rampEndSpeedMetersPerSecond: ramp, accelerationSeconds: 20,
      postRampAccelerationMetersPerSecondSquared: 0.1, regulationMaxSpeedMetersPerSecond: max,
      startInclineDegrees: incline, regulationEndInclineDegrees: incline,
    };
    const race = { track: preset, seed: 42, entrants: preset === "BRAWL" ? catalog : entrants };
    const output = await runRace(race);
    const saved = await runRace({ ...race, trackConfig });
    assert.deepEqual(output.result.track, trackConfig);
    assert.deepEqual(output.result, saved.result);
    assert.deepEqual(output.replayGzip, saved.replayGzip);
    for (const frame of (await decodeReplayGzip(saved.replayGzip)).frames) {
      const seconds = frame.tick / 60;
      const speed = seconds <= 20 ? start + (ramp - start) * seconds / 20
        : seconds <= 60 ? ramp + (seconds - 20) / 10 : max + (seconds - 60) * 0.4;
      assert.ok(Math.abs(frame.beltSpeedMetersPerSecond - speed) < 0.000501);
      assert.equal(frame.inclineDegrees, incline);
    }
  }
  const current = getTrackSettings("HIGH_SPEED");
  const previous = getTrackSettings("HIGH_SPEED", "legacy");
  for (const trackConfig of [
    { ...current, version: 4 },
    { ...current, beltFriction: previous.beltFriction },
    { ...previous, beltFriction: current.beltFriction },
    { ...previous, version: 2 },
  ]) {
    await assert.rejects(runRace({ ...input, track: "HIGH_SPEED", trackConfig }), /Invalid race track settings/);
  }
});
