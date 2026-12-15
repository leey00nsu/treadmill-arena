import assert from "node:assert/strict";
import { test } from "node:test";
import RAPIER, { type Collider, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { Quaternion, Vector3 } from "three";
import { simulateFall, type ExitState } from "../src/features/race-simulation/fall.js";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers.js";
import {
  initializeRacePhysics,
  simulateRace as simulate,
  type RaceInput,
  type RaceEntrant,
  type RaceSimulationResult,
} from "../src/features/race-simulation/simulate-race.js";
import { settleBet } from "../src/entities/betting/rules";
import { springStrengthAtTick } from "../src/shared/replay/track";
import { RaceStandings } from "../src/features/race-simulation/standings.js";
import { getTrackSettings, raceTiming, trackHudAtTick } from "../src/features/race-simulation/track.js";

// 특정 틱·접지 높이·배치에 고정된 과거 경기의 물리 회귀를 계속 검사한다.
function simulateRace(input: RaceInput) {
  return simulate({ ...input, trackConfig: getTrackSettings(input.track, "legacy") });
}

const catalog = getBaseRacerSeedRows("base");
const brick = catalog.find(({ id }) => id === "brick")!;
const seed = 42;

const trackFixtures = [
  { preset: "STANDARD", speed: 1, rampEnd: 7, max: 11, incline: 1, width: 5, friction: 0.75 },
  { preset: "STEEP_INCLINE", speed: 1, rampEnd: 7, max: 11, incline: 5, width: 5, friction: 0.75 },
  { preset: "HIGH_SPEED", speed: 1.75, rampEnd: 9, max: 13, incline: 1, width: 5, friction: 0.75 },
  { preset: "BRAWL", speed: 1, rampEnd: 7, max: 11, incline: 1, width: 2.75, friction: 0.75 },
  { preset: "SLIPPERY", speed: 1, rampEnd: 7, max: 11, incline: 1, width: 5, friction: 0.12 },
] as const;

function close(actual: number, expected: number, tolerance = 1e-10) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `Expected ${actual} within ${tolerance} of ${expected}`);
}

function frameAt(result: RaceSimulationResult, tick: number) {
  const frame = result.frames.find((sample) => sample.tick === tick);
  assert.ok(frame, `Missing frame at tick ${tick}`);
  return frame;
}

function brickAt(id: string, x: number, progress: number, clearance = 0.002): RaceEntrant {
  // 시험용 벨트의 초기 경사는 1도이고 카탈로그 벽돌 높이는 0.303068m다.
  const angle = Math.PI / 180;
  const height = 0.151534 + clearance;
  return {
    ...brick,
    id,
    start: {
      position: {
        x,
        y: progress * Math.sin(angle) + height * Math.cos(angle),
        z: progress * Math.cos(angle) - height * Math.sin(angle),
      },
    },
  };
}

test("all five tracks reproduce full races with real catalog hulls and the prescribed sample timeline", async () => {
  for (const fixture of trackFixtures) {
    const entrants = catalog.slice(0, fixture.preset === "BRAWL" ? 10 : 8);
    const input = { track: fixture.preset, seed, entrants };
    const result = await simulateRace(input);
    assert.deepEqual(await simulateRace(input), result, fixture.preset);
    assert.deepEqual(result.track, {
      preset: fixture.preset,
      lengthMeters: 9,
      widthMeters: fixture.width,
      beltFriction: fixture.friction,
      beltSpeedMetersPerSecond: fixture.speed,
      rampEndSpeedMetersPerSecond: fixture.rampEnd,
      postRampAccelerationMetersPerSecondSquared: 0.1,
      regulationMaxSpeedMetersPerSecond: fixture.max,
      accelerationSeconds: 20,
      startInclineDegrees: fixture.incline,
      regulationEndInclineDegrees: fixture.incline,
    });
    assert.equal(result.ticksPerSecond, 60);
    assert.equal(result.frameIntervalTicks, 3);
    assert.equal(result.simulationDurationSeconds, result.endTick / 60);
    assert.ok(result.endTick >= 600 && result.endTick <= 5400);
    const inputIds: string[] = entrants.map(({ id }) => id);
    assert.deepEqual(result.racerIds, inputIds);
    assert.deepEqual(result.rankings.map(({ rank }) => rank), entrants.map((_, index) => index + 1));

    const eliminated = new Map(result.eliminations.map((event) => [event.racerId, event]));
    assert.equal(eliminated.size, result.eliminations.length);
    assert.ok(result.eliminations.length >= entrants.length - 1);
    assert.equal(new Set(result.rankings.map(({ racerId }) => racerId)).size, entrants.length);
    for (const { racerId, eliminatedAtTick, progressMeters } of result.rankings) {
      assert.ok(result.racerIds.includes(racerId));
      const event = eliminated.get(racerId);
      assert.equal(eliminatedAtTick, event?.tick ?? null);
      if (event) {
        assert.ok(Number.isInteger(event.tick) && event.tick > 0 && event.tick <= result.endTick);
        assert.equal(progressMeters, event.lastValidProgressMeters);
      }
    }

    assert.deepEqual(result.falls.map(({ racerId, startTick }) => [racerId, startTick]),
      result.eliminations.map(({ racerId, tick }) => [racerId, tick]));
    for (const { racerId, startTick, samples } of result.falls) {
      const index = result.racerIds.indexOf(racerId);
      const frozen = result.frames[Math.ceil(startTick / 3)].poses[index];
      assert.deepEqual(samples[0], { tick: 0, ...frozen });
      const last = samples.at(-1)!;
      const points = entrants[index].colliderData.points;
      let bottom = Infinity;
      for (let i = 0; i < points.length; i += 3) {
        const point = new Vector3().fromArray(points, i).applyQuaternion(new Quaternion().copy(last.rotation));
        bottom = Math.min(bottom, point.y + last.position.y);
      }
      close(bottom, -3, 0.001);
      assert.ok(last.position.y < frozen.position.y - 2);
      assert.ok(new Quaternion().copy(frozen.rotation).angleTo(new Quaternion().copy(last.rotation)) > 0.01);
    }
    if (fixture.preset === "STANDARD") {
      const index = result.racerIds.indexOf("brick");
      assert.ok(frameAt(result, 2379).poses[index].position.z < -4.3);
      assert.ok(frameAt(result, 2394).poses[index].position.z > -3.9);
      assert.ok(!result.falls.some(({ racerId }) => racerId === "brick"));
      assert.equal(result.falls.find(({ racerId }) => racerId === "cola-can")?.startTick, 585);
    }

    const ticks = Array.from({ length: Math.floor(result.endTick / 3) + 1 }, (_, index) => index * 3);
    if (result.endTick % 3) ticks.push(result.endTick);
    assert.deepEqual(result.frames.map(({ tick }) => tick), ticks);
    for (const frame of result.frames) {
      assert.equal(frame.poses.length, entrants.length);
      const initialRate = fixture.preset === "HIGH_SPEED" ? 0.3625 : 0.3;
      const expectedSpeed = frame.tick <= 1200
        ? fixture.speed + initialRate * frame.tick / 60
        : fixture.max + (frame.tick - 3600) / 600;
      close(frame.beltSpeedMetersPerSecond, expectedSpeed);
      assert.equal(frame.inclineDegrees, fixture.incline);
      for (const { position: { x, y, z }, rotation } of frame.poses) {
        assert.ok([x, y, z].every(Number.isFinite));
        close(Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w), 1, 1e-5);
      }
    }
  }
});

test("기본 경주는 출발부터 구르며 가속하고 방향 전환과 탈락이 경기 전반에 분산된다", async () => {
  const { frames, eliminations, endTick } = await simulateRace({ entrants: catalog.slice(0, 8), track: "STANDARD", seed });
  assert.deepEqual([0, 5, 10, 20, 40].map((t) => frames[t * 20].beltSpeedMetersPerSecond), [1, 2.5, 4, 7, 9]);
  assert.ok(endTick >= 35 * 60 && endTick <= 60 * 60);
  assert.ok(eliminations[0].tick < 10 * 60);
  assert.ok(eliminations.filter(({ tick }) => tick > 20 * 60).length >= 3);
  assert.ok(new Set(eliminations.map(({ tick }) => Math.floor(tick / 600))).size >= 4);

  const movement = frames[0].poses.map(({ position }, index) => {
    const start = Math.abs(frames[10].poses[index].position.z - position.z);
    let turns = 0;
    let reversals = 0;
    let lateral = 0;
    let direction = 0;
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1].poses[index];
      const b = frames[i].poses[index];
      const q = a.rotation;
      const r = b.rotation;
      const dot = Math.abs(q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w);
      const norm = Math.hypot(q.x, q.y, q.z, q.w) * Math.hypot(r.x, r.y, r.z, r.w);
      turns += Math.acos(Math.min(1, dot / norm)) / Math.PI;
      lateral += Math.abs(b.position.x - a.position.x);
      const dz = b.position.z - a.position.z;
      if (Math.abs(dz) > 0.012) {
        if (direction * dz < 0) reversals++;
        direction = dz;
      }
    }
    return { start, turns, lateral, reversals };
  });
  assert.ok(movement.filter(({ start }) => start > 0.2).length >= 6);
  assert.ok(movement.filter(({ turns, lateral, reversals }) => turns > 3 && lateral > 2 && reversals >= 3).length >= 5);
});

test("the belt drives contacting hulls, while airborne hulls follow gravity and edge exits are logged once", async () => {
  const entrants = [
    brickAt("airborne", -1, 0, 2),
    brickAt("grounded", 1, 0),
    { ...brickAt("frictionless", 0, 0), friction: 0 },
    brickAt("near-rear", -1, -3.8),
    ...[-1.8, -0.6, 0.6, 1.8].map((x, i) => brickAt(`f${i}`, x, 3.8)),
  ];
  const standard = await simulateRace({ entrants, track: "STANDARD", seed });
  const fast = await simulateRace({ entrants, track: "HIGH_SPEED", seed });
  const slippery = await simulateRace({ entrants, track: "SLIPPERY", seed });

  const start = frameAt(standard, 0).poses[0].position;
  for (const result of [standard, fast, slippery]) {
    const airborne = frameAt(result, 30).poses[0].position;
    close(airborne.x, -1);
    close(airborne.z, start.z);
    close(airborne.y, start.y - 0.5 * 9.81 * 0.5 ** 2, 0.02);
  }
  const standardAtOneSecond = frameAt(standard, 60);
  const fastAtOneSecond = frameAt(fast, 60);
  const slipperyAtOneSecond = frameAt(slippery, 60);
  const standardTravel = frameAt(standard, 90).poses[1].position.z - standardAtOneSecond.poses[1].position.z;
  const fastTravel = frameAt(fast, 90).poses[1].position.z - fastAtOneSecond.poses[1].position.z;
  // 접촉이 안정된 1~1.5초의 평균 벨트 속도에 해당하는 거리를 이동한다.
  close(standardTravel, -1.375 * 0.5, 0.04);
  close(fastTravel, -2.203125 * 0.5, 0.04);

  const slope = Math.PI / 180;
  const frictionlessDisplacement = standardAtOneSecond.poses[2].position.z - frameAt(standard, 0).poses[2].position.z;
  close(frictionlessDisplacement, -0.5 * 9.81 * Math.sin(slope) * Math.cos(slope), 0.02);
  assert.ok(slipperyAtOneSecond.poses[1].position.z > standardAtOneSecond.poses[1].position.z + 0.1);
  assert.ok(slipperyAtOneSecond.poses[1].position.z < standardAtOneSecond.poses[2].position.z - 0.1);
  assert.deepEqual(standardAtOneSecond.poses[2], fastAtOneSecond.poses[2]);
  assert.ok(standardAtOneSecond.poses[0].position.z < start.z - 0.05);

  // 반동판을 먼저 누를수록 빨리 되돌아온다. 이후 충돌에 따라 다른 쪽 끝으로도 탈락할 수 있다.
  const bounceTicks = [fast, standard, slippery].map((result) => {
    const bounce = result.frames.find((frame, i) =>
      i > 0 && frame.poses[3].position.z > result.frames[i - 1].poses[3].position.z);
    assert.ok(bounce && bounce.tick <= 60);
    assert.ok(frameAt(result, bounce.tick - 3).poses[3].position.z < -4);
    assert.ok(frameAt(result, 60).poses[3].position.z > -3.8);

    assert.ok(result.eliminations.length > 0);
    for (const { tick, lastValidProgressMeters, racerId } of result.eliminations) {
      assert.equal(result.eliminations.filter((event) => event.racerId === racerId).length, 1);
      assert.ok(Math.abs(lastValidProgressMeters) <= 4.5);
      const index = result.racerIds.indexOf(racerId);
      const before = frameAt(result, (Math.ceil(tick / 3) - 1) * 3);
      const after = frameAt(result, Math.min(result.endTick, Math.ceil(tick / 3) * 3));
      const inside = (frame: typeof before) => {
        const { x, y, z } = frame.poses[index].position;
        const angle = frame.inclineDegrees * Math.PI / 180;
        return Math.abs(x) <= 2.5 && Math.abs(y * Math.sin(angle) + z * Math.cos(angle)) <= 4.5
          && y * Math.cos(angle) - z * Math.sin(angle) >= -0.5;
      };
      assert.ok(inside(before) && !inside(after));
      assert.deepEqual(after.poses[index], result.frames.at(-1)!.poses[index]);
    }
    return bounce.tick;
  });
  assert.ok(bounceTicks[0] < bounceTicks[1] && bounceTicks[1] < bounceTicks[2]);
  const rearExit = fast.eliminations.find(({ racerId }) => racerId === "near-rear");
  assert.ok(rearExit && rearExit.lastValidProgressMeters < -4.4);
});

test("기본 트랙 연장 예시에서 세 종이 연장에 진입하고 마지막 탈락까지 가속한다", async () => {
  const entrants = catalog.slice(0, 8);
  const result = await simulateRace({ entrants, track: "STANDARD", seed: 9 });
  assert.equal(result.overtimeStartTick, 3600);
  assert.equal(result.overtimePlaybackRate, 3);
  assert.equal(result.endTick, 5059);
  assert.deepEqual(result.frames.slice(-2).map(({ tick }) => tick), [5058, 5059]);
  assert.equal(result.eliminations.filter(({ tick }) => tick <= 3600).length, 5);
  assert.deepEqual(result.eliminations.slice(5).map(({ tick }) => tick), [3885, 5059]);
  assert.equal(result.rankings[0].racerId, "instant-noodle-cup");
  assert.equal(result.rankings[0].eliminatedAtTick, null);
  assert.equal(result.rankings[1].eliminatedAtTick, result.endTick);
  close(result.viewingDurationSeconds, 60 + (result.endTick - 3600) / 180);

  for (const [tick, speed] of [
    [1197, 6.985], [1200, 7], [1203, 7.005], [3597, 10.995], [3600, 11], [3603, 11.005],
    [4050, 11.75], [4500, 12.5], [5059, 11 + 1459 / 600],
  ]) {
    const frame = frameAt(result, tick);
    close(frame.beltSpeedMetersPerSecond, speed);
    assert.equal(frame.inclineDegrees, 1);
  }
});

test("연장 상한에 남은 두 종은 종료 위치 순으로 입상하고 탈락 시각이 없다", async () => {
  const input = { entrants: catalog.slice(0, 8), track: "STANDARD", seed: 72 } as const;
  const result = await simulateRace(input);
  assert.equal(result.endTick, 5400);
  assert.equal(result.viewingDurationSeconds, 70);
  const end = frameAt(result, 5400);
  assert.equal(end.beltSpeedMetersPerSecond, 14);
  assert.equal(end.inclineDegrees, 1);
  const survivors = result.rankings.filter(({ eliminatedAtTick }) => eliminatedAtTick === null);
  assert.deepEqual(survivors.map(({ rank, racerId }) => [rank, racerId]), [[1, "watermelon"], [2, "milk-carton"]]);
  assert.ok(survivors[0].progressMeters > survivors[1].progressMeters);
  assert.equal(result.eliminations.length, 6);
  assert.equal(result.falls.length, 6);
  assert.ok(survivors.every(({ racerId }) => !result.falls.some((fall) => fall.racerId === racerId)));
  assert.deepEqual((await simulateRace(input)).rankings, result.rankings);
});

test("다섯 트랙 모두 20초와 60초 경계를 포함한 모든 틱에서 경사를 유지하고 가속한다", () => {
  for (const fixture of trackFixtures) {
    const settings = getTrackSettings(fixture.preset, "legacy");
    let previous = 0;
    for (let tick = 0; tick <= 5400; tick++) {
      const hud = trackHudAtTick(settings, tick);
      assert.equal(hud.inclineDegrees, fixture.incline);
      assert.ok(hud.beltSpeedMetersPerSecond > previous);
      if (tick > 0) {
        const rate = tick > 1200 ? 0.1 : fixture.preset === "HIGH_SPEED" ? 0.3625 : 0.3;
        close(hud.beltSpeedMetersPerSecond - previous, rate / 60);
      }
      previous = hud.beltSpeedMetersPerSecond;
    }
    for (const [tick, normal, fast] of [
      [0, 1, 1.75], [1199, 6.995, 9 - 0.3625 / 60], [1200, 7, 9], [1201, 7 + 1 / 600, 9 + 1 / 600],
      [2400, 9, 11], [3599, 11 - 1 / 600, 13 - 1 / 600], [3600, 11, 13], [3601, 11 + 1 / 600, 13 + 1 / 600],
      [4050, 11.75, 13.75], [4500, 12.5, 14.5], [5399, 14 - 1 / 600, 16 - 1 / 600], [5400, 14, 16],
    ]) {
      close(trackHudAtTick(settings, tick).beltSpeedMetersPerSecond, fixture.preset === "HIGH_SPEED" ? fast : normal);
    }
  }
});

const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];

test("3599/3600/3601 end ticks, later exits and same-tick exits use fixed ranking and event order", () => {
  const initial = [0, 0, 9, 28, 27, 26, 25, 24];
  for (const endTick of [3599, 3600, 3601]) {
    const order = new RaceStandings(ids, initial, seed, 5400);
    assert.equal(order.recordTick(200, [0, 0, 9, null, null, null, null, null]), false);
    assert.equal(order.recordTick(endTick - 1, [2, 7, -4, null, null, null, null, null]), false);
    assert.equal(order.recordTick(endTick, [-6, null, null, null, null, null, null, null]), true);
    const { rankings, eliminations } = order.result();
    assert.deepEqual(rankings.map(({ racerId }) => racerId), ["a", "b", "c", "d", "e", "f", "g", "h"]);
    assert.deepEqual(rankings.slice(0, 3).map(({ progressMeters }) => progressMeters), [-6, 7, -4]);
    assert.deepEqual(eliminations.map(({ racerId }) => racerId), ["d", "e", "f", "g", "h", "b", "c"]);
    assert.deepEqual(eliminations.slice(-2).map(({ tick, lastValidProgressMeters }) =>
      [tick, lastValidProgressMeters]), [[endTick, 7], [endTick, -4]]);
    assert.equal(raceTiming(endTick, 3).overtimeStartTick, endTick === 3601 ? 3600 : null);
  }
});

test("same-tick all-out and the 5399/5400 cap use last valid and final positions with fixed seeded ties", () => {
  const allOut = new RaceStandings(ids, [9, 1, 8, 7, 6, 5, 4, 3], seed, 5400);
  assert.equal(allOut.recordTick(36, [1, 10, 8, 7, 6, 5, 4, 3]), false);
  assert.equal(allOut.recordTick(37, ids.map(() => null)), true);
  assert.deepEqual(allOut.result().rankings.map(({ racerId }) => racerId), ["b", "c", "d", "e", "f", "g", "h", "a"]);

  const cap = (order: string[], tieSeed: number) => {
    const standings = new RaceStandings(order, ids.map(() => 0), tieSeed, 5400);
    const progress = new Map([["a", 9], ["b", 1], ["c", 9], ["d", null], ["e", null], ["f", 9], ["g", 3], ["h", 9]]);
    assert.equal(standings.recordTick(3599, order.map(() => 0)), false);
    assert.equal(standings.recordTick(3600, order.map(() => 0)), false);
    assert.equal(standings.recordTick(3601, order.map(() => 0)), false);
    assert.equal(standings.recordTick(5399, order.map((id) => id === "d" ? null : 0)), false);
    assert.equal(standings.recordTick(5400, order.map((id) => progress.get(id)!)), true);
    return standings.result();
  };
  const result = cap(ids, seed);
  assert.deepEqual(result.rankings.map(({ racerId }) => racerId), ["f", "h", "a", "c", "g", "b", "e", "d"]);
  assert.deepEqual(result.rankings, cap([...ids].reverse(), seed).rankings);
  assert.deepEqual(result, cap(ids, seed));
  assert.deepEqual(cap(ids, 43).rankings.map(({ racerId }) => racerId), ["h", "a", "f", "c", "g", "b", "e", "d"]);
  assert.deepEqual(result.rankings.map(({ rank }) => rank), ids.map((_, index) => index + 1));
  assert.ok(result.rankings.slice(0, 6).every(({ eliminatedAtTick }) => eliminatedAtTick === null));
  assert.deepEqual(result.eliminations.map(({ tick }) => tick), [5399, 5400]);
  assert.equal(raceTiming(5400, 3).simulationDurationSeconds, 90);
  assert.equal(raceTiming(5400, 3).viewingDurationSeconds, 70);
});

test("start rotations produce unit poses and invalid inputs reject before yielding a result", async () => {
  const entrants = catalog.slice(0, 8);
  const input = { entrants, seed, track: "STANDARD" } as const;
  const changeFirst = (change: Partial<RaceEntrant>) => ({
    ...input,
    entrants: [{ ...entrants[0], ...change }, ...entrants.slice(1)],
  });

  await assert.rejects(simulateRace({ ...input, entrants: entrants.slice(1) }), /8–10 entrants/);
  await assert.rejects(simulateRace({ ...input, seed: 2 ** 32 }), /unsigned 32-bit/);
  await assert.rejects(simulateRace(changeFirst({ id: entrants[1].id })), /nonempty and unique/);
  await assert.rejects(simulateRace(changeFirst({ mass: Infinity })), /Invalid physics stats/);
  await assert.rejects(simulateRace(changeFirst({ colliderData: {
    version: 1, points: [0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1],
  } })), /Invalid collider/);
  await assert.rejects(simulateRace(changeFirst({ colliderData: {
    // 서로 다른 두 Y 좌표가 Rapier의 Float32 입력에서는 같은 값으로 변환된다.
    version: 1, points: [-0.5, 0.2, -0.5, 0.5, 0.2, -0.5, -0.5, 0.200000005, -0.5, -0.5, 0.2, 0.5],
  } })), /convex hull|Invalid dynamic hull/);
  await assert.rejects(simulateRace(changeFirst({ start: { position: { x: 3, y: 1, z: 0 } } })), /outside/);
  await assert.rejects(simulateRace(changeFirst({ start: { position: { x: 0, y: Number.NaN, z: 0 } } })), /Invalid start position/);
  await assert.rejects(simulateRace(changeFirst({ start: {
    position: { x: 0, y: 1, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 0 },
  } })), /Invalid start rotation/);
  const placed = brickAt("first-brick", 0, 0);
  await assert.rejects(simulateRace({ ...input, entrants: [
    placed, { ...placed, id: "second-brick" }, ...entrants.slice(2),
  ] }), /overlap/);

  // 0이 아닌 쿼터니언은 수치 한계까지 크기를 바꿔도 같은 회전을 나타낸다.
  const rotatedBrick = (scale: number) => ({
    ...brick,
    start: {
      position: { x: 0, y: 1, z: 0 },
      rotation: { x: 0, y: scale, z: 0, w: scale },
    },
  });
  const raceWithRotation = (scale: number) => simulateRace({
    ...input,
    entrants: [rotatedBrick(scale), ...catalog.filter(({ id }) => id !== brick.id).slice(0, 7)],
  });
  const reference = await raceWithRotation(1);
  const { x, y, z, w } = frameAt(reference, 0).poses[0].rotation;
  assert.equal(x, 0);
  assert.equal(z, 0);
  close(y, Math.SQRT1_2, 1e-6);
  close(w, Math.SQRT1_2, 1e-6);
  for (const scale of [Number.MIN_VALUE, Number.MAX_VALUE]) {
    const result = await raceWithRotation(scale);
    assert.deepEqual(frameAt(result, 0).poses[0].rotation, { x, y, z, w });
    assert.equal(result.endTick, reference.endTick);
    assert.deepEqual(result.rankings, reference.rankings);
  }
});

test("동시 탈락과 한 틱 차이의 마지막 탈락은 각자 이탈한 시점부터 기록한다", async () => {
  const simultaneous = await simulateRace({ entrants: catalog.slice(0, 8), track: "SLIPPERY", seed: 18 });
  assert.deepEqual(simultaneous.falls.filter(({ startTick }) => startTick === 481).map(({ racerId }) => racerId),
    ["tennis-ball", "brick"]);
  const finish = await simulateRace({ entrants: catalog.slice(0, 10), track: "BRAWL", seed: 7 });
  assert.equal(finish.endTick, 2090);
  assert.deepEqual(finish.falls.slice(-2).map(({ racerId, startTick }) => [racerId, startTick]),
    [["cola-can", 2089], ["brick", 2090]]);
  for (const { startTick, samples } of finish.falls.slice(-2)) {
    assert.ok(startTick + samples.at(-1)!.tick > finish.endTick);
  }
});

test("상한 틱에 이탈해 300틱째에 처음 바닥을 누르면 성공하고 301틱 착지는 거부한다", async () => {
  await initializeRacePhysics();
  const zero = { x: 0, y: 0, z: 0 };
  const drop = (y: number) => simulateFall({
    entrant: brick, startTick: 5400, linear: zero, angular: zero,
    pose: { position: { x: 3, y, z: 0 }, rotation: { ...zero, w: 1 } },
  }, getTrackSettings("STANDARD"));
  // 60Hz 반암시적 오일러 적분의 299·300틱 변위는 각각 122.216m·123.034m다.
  const fall = drop(119.7);
  assert.equal(fall.samples.length, 101);
  assert.equal(fall.samples.at(-1)!.tick, 300);
  close(fall.samples.at(-1)!.position.y - 0.151534, -3, 0.004);
  assert.throws(() => drop(120), /within 300 ticks/);
});

function motion(body: RigidBody) {
  return {
    position: new Vector3().copy(body.translation()),
    rotation: new Quaternion().copy(body.rotation()).normalize(),
    center: new Vector3().copy(body.worldCom()),
    linear: new Vector3().copy(body.linvel()),
    angular: new Vector3().copy(body.angvel()),
  };
}

test("모서리 정체·안쪽 반동·측면 이탈에서 60Hz 원점과 20Hz 보간이 재진입하지 않는다", async (t) => {
  await initializeRacePhysics();
  const angle = Math.PI / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const progress = (p: Vector3) => p.y * s + p.z * c;
  const front = (speed: number, spin: number): ExitState => ({
    entrant: catalog[0], startTick: 40,
    pose: {
      position: { x: 0, y: 0.377 * c - 4.5001 * s, z: -4.5001 * c - 0.377 * s },
      rotation: { x: -Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    },
    linear: { x: 0.1, y: -speed * s - 0.3, z: -speed * c },
    angular: { x: spin, y: 0, z: 0 },
  });

  // 두 축을 모두 넘어간 직후 회전과 함께 안쪽으로 향하는 원점도 양쪽 경계를 지킨다.
  const corner = front(0, 0.5);
  corner.pose.position = { x: 2.5001, y: c - 4.5001 * s, z: -4.5001 * c - s };
  corner.linear = { x: -0.12, y: -0.2, z: 0.2 };
  for (const { position } of simulateFall(corner, getTrackSettings("STANDARD")).samples) {
    if (position.y * c - position.z * s >= 0) {
      assert.ok(position.x > 2.5 && progress(new Vector3().copy(position)) < -4.5);
    }
  }

  // 난투의 첫 이탈 순간을 강체 제거 직전에 독립적으로 읽는다.
  let side: ExitState | undefined;
  const remove = RAPIER.World.prototype.removeRigidBody;
  const capture = t.mock.method(RAPIER.World.prototype, "removeRigidBody", function (this: World, body: RigidBody) {
    side ??= {
      entrant: catalog[5], startTick: 316,
      pose: { position: { ...body.translation() }, rotation: { ...body.rotation() } },
      linear: { ...body.linvel() }, angular: { ...body.angvel() },
    };
    return remove.call(this, body);
  });
  const race = await simulateRace({ entrants: catalog.slice(0, 10), track: "BRAWL", seed: 42 });
  capture.mock.restore();
  assert.ok(side);
  assert.deepEqual(race.eliminations.filter(({ racerId }) => racerId === "egg").map(({ tick }) => tick), [316]);
  assert.deepEqual(race.falls.filter(({ racerId }) => racerId === "egg").map(({ startTick }) => startTick), [316]);

  for (const [kind, exit] of [["정체", front(0.05, 1)], ["반동", front(0.01, 3)], ["측면", side]] as const) {
    const isSide = kind === "측면";
    const track = getTrackSettings(isSide ? "BRAWL" : "STANDARD", "legacy");
    const states: ReturnType<typeof motion>[] = [];
    const rejected: ReturnType<typeof motion>[] = [];
    let landed = false;
    // 매 틱 바닥 검사 직전은 지지 해제와 재계산이 끝난 상태다. 착지 틱 내부의 세부 탐색은 제외한다.
    const contact = RAPIER.Collider.prototype.contactCollider;
    const check = t.mock.method(RAPIER.Collider.prototype, "contactCollider",
      function (this: Collider, other: Collider, distance: number) {
        const hit = contact.call(this, other, distance);
        if (this.shapeType() === RAPIER.ShapeType.HalfSpace && !landed) {
          states.push(motion(other.parent()!));
          landed = hit !== null;
        }
        return hit;
      });
    const detach = RAPIER.World.prototype.removeCollider;
    const release = t.mock.method(RAPIER.World.prototype, "removeCollider",
      function (this: World, edge: Collider, wake: boolean) {
        this.forEachRigidBody((body) => rejected.push(motion(body)));
        detach.call(this, edge, wake);
      });
    const fall = simulateFall(exit, track);
    check.mock.restore();
    release.mock.restore();
    if (isSide) {
      assert.deepEqual(fall, race.falls[0]);
      assert.ok(states[0].position.x > exit.pose.position.x);
    } else {
      assert.equal(rejected.length, 1);
      if (kind === "반동") {
        assert.ok(progress(rejected[0].linear) > 0.1 && progress(rejected[0].position) > -4.5);
      } else {
        close(progress(rejected[0].position), -4.5001, 0.00003);
      }
      close(states[0].linear.x, 0.1, 1e-5);
      close(states[0].angular.x, exit.angular.x, 0.001);
      assert.ok(states[0].linear.y < -0.45);
    }
    assert.deepEqual(fall.samples[0], { tick: 0, ...exit.pose });
    assert.ok(landed && states.length === fall.samples.at(-1)!.tick);
    assert.ok(states.at(-1)!.position.y < -2.5);
    const outside = (p: Vector3) => {
      if (p.y * c - p.z * s >= 0) assert.ok(Math.abs(p.x) > (isSide ? 1.375 : 2.5) || Math.abs(progress(p)) > 4.5);
    };
    const first = states[0];
    const localCenter = first.center.clone().sub(first.position).applyQuaternion(first.rotation.clone().invert());
    const initialRotation = new Quaternion().copy(exit.pose.rotation);
    const initial = {
      center: localCenter.applyQuaternion(initialRotation).add(exit.pose.position),
      rotation: initialRotation,
      linear: new Vector3().copy(exit.linear),
      angular: new Vector3().copy(exit.angular),
    };
    for (const [i, current] of states.entries()) {
      outside(current.position);
      const before = states[i - 1] ?? initial;
      // 질량 중심의 이동량과 각속도에 접촉 충격 및 적분 오차만 허용한다.
      const speed = Math.max(before.linear.length(), current.linear.length());
      const spin = Math.max(before.angular.length(), current.angular.length());
      assert.ok(before.center.distanceTo(current.center) <= speed / 60 + 0.003);
      assert.ok(before.rotation.angleTo(current.rotation) <= spin / 60 + 0.01);
    }
    for (const [i, sample] of fall.samples.entries()) {
      const point = new Vector3().copy(sample.position);
      outside(point);
      if (!i) continue;
      const previous = new Vector3().copy(fall.samples[i - 1].position);
      for (const alpha of [0.25, 0.5, 0.75]) outside(previous.clone().lerp(point, alpha));
      if (i < fall.samples.length - 1) close(point.distanceTo(states[sample.tick - 1].position), 0);
    }
  }
});

test("10,800틱의 복수 생존과 자연 종료는 마지막 진행 거리와 시드 순으로 판정한다", () => {
  // 시드 42의 독립 셔플에서 거리 동점인 f, h, a, c 순이다.
  const positions = [3, 1, 3, -1, 0, 3, 2, 3];
  for (const end of [3601, 5401, 10800]) {
    for (const count of [0, 1, 2]) {
      const standings = new RaceStandings(ids, positions, 42, 10800);
      assert.equal(standings.recordTick(end - 1, positions), false);
      const remaining = ids.map((id, i) => ["f", "h"].slice(0, count).includes(id) ? positions[i] : null);
      const finished = standings.recordTick(end, remaining);
      assert.equal(finished, count <= 1 || end === 10800);
      if (!finished) continue;
      const { rankings, eliminations } = standings.result();
      assert.equal(eliminations.length, 8 - count);
      assert.equal(rankings.filter(r => r.eliminatedAtTick === null).length, count);
      assert.deepEqual(rankings.map(r => r.racerId), ["f", "h", "a", "c", "g", "b", "e", "d"]);
      assert.ok(eliminations.every(e => e.tick === end));
      const paid = Object.fromEntries(rankings.map(({ racerId, rank }) => [racerId, settleBet(10, rank).payout]));
      assert.deepEqual(paid, { f: 30, h: 20, a: 15, c: 10, g: 0, b: 0, e: 0, d: 0 });
    }
  }
});

test("출발부터 60초까지 v2와 같고 연장 속도는 끝까지 u16 범위 안이다", () => {
  for (const preset of ["STANDARD", "STEEP_INCLINE", "HIGH_SPEED", "BRAWL", "SLIPPERY"] as const) {
    const old = getTrackSettings(preset, "v2");
    const track = getTrackSettings(preset);
    assert.deepEqual([3600, 3601, 4200, 4799, 4800, 10800].map(tick => springStrengthAtTick(track, tick)),
      [1, 1199 / 1200, 0.5, 1 / 1200, 0, 0]);
    assert.equal(springStrengthAtTick(old, 5400), 1);
    const start = preset === "HIGH_SPEED" ? 14 : preset === "SLIPPERY" ? 11.5 : 11;
    for (let tick = 0; tick <= 10800; tick++) {
      const hud = trackHudAtTick(track, tick);
      if (tick <= 3600) assert.deepEqual(hud, trackHudAtTick(old, tick));
      else {
        const speed = start + (tick - 3600) / 150;
        assert.ok(Math.abs(hud.beltSpeedMetersPerSecond - speed) < 1e-10);
        assert.ok(hud.beltSpeedMetersPerSecond <= 65.535);
        assert.equal(hud.inclineDegrees, old.startInclineDegrees);
      }
    }
  }
});
