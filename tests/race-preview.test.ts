import assert from "node:assert/strict";
import test from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { simulatePreview } from "../src/features/race-preview/simulate";
import { encodeReplayGzip } from "../src/features/race-simulation/encode-replay";
import { simulateRace } from "../src/features/race-simulation/simulate-race";
import type { PreviewOptions, PreviewResponse } from "../src/features/race-preview/contract";
import { advanceClock, decodeRecording, playbackDuration, sampleRace } from "../src/features/race-preview/playback";
import type { RaceInput } from "../src/features/race-simulation/server";
import { getTrackSettings } from "../src/features/race-simulation/track";
import { raceTiming } from "../src/shared/replay/timing";

const origin = "http://localhost:3000";
const standard = { track: "STANDARD", layout: "default" } as const;

function request(options: unknown, source = origin, mime = "application/json") {
  return new Request(origin + "/dev/race/simulate", {
    method: "POST", headers: { origin: source, "content-type": mime },
    body: typeof options === "string" ? options : JSON.stringify(options),
  });
}

test("운영 환경, 외부 출처, 잘못된 경주 입력은 워커 실행 전에 거부한다", async () => {
  let calls = 0;
  const execute = async () => {
    calls++;
    throw new Error("호출 금지");
  };
  assert.equal((await simulatePreview(request(standard), false, execute)).status, 404);
  assert.equal((await simulatePreview(request(standard, "http://elsewhere"), true, execute)).status, 403);
  assert.equal((await simulatePreview(request(standard, "", "text/plain"), true, execute)).status, 403);
  assert.equal((await simulatePreview(request(standard, origin, "text/plain"), true, execute)).status, 415);
  for (const options of [
    null, "{", [], {}, { track: "STANDARD" }, { ...standard, track: "constructor" },
    { ...standard, track: ["BRAWL"] }, { ...standard, layout: "custom" },
    { track: "HIGH_SPEED", layout: "overtime" }, { ...standard, entrants: [] },
    { ...standard, seed: 1 }, { ...standard, glbUrl: "x" }, { ...standard, mass: 1 },
  ]) {
    assert.equal((await simulatePreview(request(options), true, execute)).status, 400);
  }
  assert.equal(calls, 0);
});

test("다섯 트랙과 연장 예시에서 서버가 출전자, 배치, 모델 순서를 결정한다", async () => {
  const ids = ["cola-can", "blue-duct-tape", "instant-noodle-cup", "watermelon", "tennis-ball", "egg",
    "brick", "milk-carton", "smartphone", "banana"];
  const calls: RaceInput[] = [];
  for (const options of [
    ...["STANDARD", "STEEP_INCLINE", "HIGH_SPEED", "BRAWL", "SLIPPERY"].map((track) => ({ track, layout: "default" })),
    { ...standard, layout: "overtime" },
  ]) {
    const response = await simulatePreview(request(options), true, async (input) => {
      calls.push(input);
      return {
        result: { ...raceTiming(1, 2), track: getTrackSettings(input.track), rankings: [], eliminations: [], falls: [],
          racerIds: input.entrants.map(({ id }) => id) },
        replayGzip: Uint8Array.of(1, 2, 3),
        timings: { initializationMs: 0, physicsMs: 0, encodingMs: 0 },
      };
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const { result, models, replayGzipBase64 } = await response.json();
    const input = calls.at(-1)!;
    const expected = ids.slice(0, options.track === "BRAWL" ? 10 : 8);
    assert.equal(input.seed, options.layout === "overtime" ? 13 : 42);
    assert.equal(input.track, options.track);
    assert.deepEqual(result.racerIds, expected);
    assert.equal(replayGzipBase64, "AQID");
    expected.forEach((id, i) => {
      assert.equal(models[i].id, id);
      assert.equal(models[i].glbUrl, `/racers/arcade-v2/${id}.glb`);
      assert.equal(models[i].thumbnailUrl, `/racers/arcade-v2/${id}.png`);
      assert.deepEqual(models[i].colliderData, input.entrants[i].colliderData);
      assert.equal(input.entrants[i].start, undefined);
    });
  }
  assert.equal(calls.length, 6);
});

function fixture(endTick: number, eliminatedAtTick: number, preset: RaceInput["track"] = "STANDARD") {
  const racerIds = ["a", "b"];
  const timing = raceTiming(endTick, 3);
  const fast = preset === "HIGH_SPEED";
  const frames = Array.from({ length: Math.ceil(endTick / 3) + 1 }, (_, i) => {
    const tick = Math.min(i * 3, endTick);
    const seconds = tick / 60;
    return {
      tick,
      beltSpeedMetersPerSecond: seconds <= 20
        ? (fast ? 1.75 + 0.3625 * seconds : 1 + 0.3 * seconds)
        : (fast ? 9 : 7) + (seconds - 20) / 10,
      inclineDegrees: preset === "STEEP_INCLINE" ? 5 : 1,
      poses: racerIds.map(() => ({
        position: { x: tick, y: 2 * tick, z: -tick },
        rotation: i === 0 ? { x: 0, y: 0, z: 0, w: 1 } : { x: 0, y: -Math.SQRT1_2, z: 0, w: -Math.SQRT1_2 },
      })),
    };
  });
  return {
    replay: { ...timing, racerIds, frames },
    result: { ...timing, racerIds, track: getTrackSettings(preset, "legacy"),
      falls: [{ racerId: "a", startTick: eliminatedAtTick, samples: [0, 3, 6, 8].map((tick) => ({
        tick, position: { x: 7 + tick, y: 2 - tick / 2, z: -4 - tick },
        rotation: tick ? { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } : { x: 0, y: 0, z: 0, w: 1 },
      })) }],
      eliminations: [{ racerId: "a", tick: eliminatedAtTick, lastValidProgressMeters: 1 }],
      rankings: [
        { rank: 1, racerId: "b", eliminatedAtTick: null, progressMeters: 2 },
        { rank: 2, racerId: "a", eliminatedAtTick, progressMeters: 1 },
      ] },
  };
}

test("위치와 최단 회전의 중점, 마지막 2틱 간격과 되감기에서 같은 자세를 복원한다", () => {
  const recording = fixture(5, 4);
  const half = sampleRace(recording, 0.025);
  assert.deepEqual(half.poses[0].position.toArray(), [1.5, 3, -1.5]);
  assert.ok(Math.abs(half.poses[0].rotation.y - Math.sin(Math.PI / 8)) < 1e-8);
  assert.ok(Math.abs(half.poses[0].rotation.w - Math.cos(Math.PI / 8)) < 1e-8);
  const out = sampleRace(recording, 4 / 60);
  assert.deepEqual(out.poses[1].position.toArray(), [4, 8, -4]);
  assert.equal(out.poses[0].visible, true);
  assert.deepEqual(out.poses[0].position.toArray(), [7, 2, -4]);
  assert.equal(sampleRace(recording, 3.5 / 60).poses[0].position.x, 5);
  assert.equal(sampleRace(recording, 4.5 / 60).poses[0].position.x, 7.5);
  assert.deepEqual(out.survivors, ["b"]);
  assert.deepEqual(out.rankings.map((row) => row.rank), [2]);
  const end = sampleRace(recording, 9);
  assert.equal(end.ended, true);
  assert.equal(end.poses[1].position.x, 5);
  assert.deepEqual(end.rankings.map((row) => row.racerId), ["b", "a"]);
  const before = sampleRace(recording, 3.99 / 60);
  assert.equal(before.poses[0].visible, true);
  assert.deepEqual(before.rankings, []);
  assert.deepEqual(before.survivors, ["a", "b"]);
  assert.deepEqual(sampleRace(recording, 0.025), half);
});

test("연장 배율은 관전 시계에 한 번만 적용하고 탈락과 종료를 동일한 틱에 표시한다", () => {
  const recording = fixture(3715, 3690);
  const before = sampleRace(recording, 60.49);
  assert.deepEqual(before.rankings, []);
  const at = sampleRace(recording, 60.5);
  assert.equal(at.tick, 3690);
  assert.equal(at.speed, 11.15);
  assert.equal(at.incline, 1);
  assert.ok(Math.abs(at.distance - 456.6125) < 1e-9);
  assert.equal(at.poses[1].position.x, 3690);
  assert.equal(at.poses[0].visible, true);
  assert.equal(at.poses[0].position.x, 7);
  assert.equal(sampleRace(recording, 60.6).poses[0].visible, false);
  assert.equal(at.ended, false);
  assert.equal(sampleRace(recording, 60 + 115 / 180).tick, 3715);
  assert.equal(sampleRace(recording, 59.99).overtime, false);
  assert.deepEqual(sampleRace(recording, 60.49), before);
});

test("다섯 트랙에서 가속 구간과 연장을 오가도 같은 속도와 경사, 벨트 거리를 복원한다", () => {
  for (const preset of ["STANDARD", "BRAWL", "SLIPPERY", "STEEP_INCLINE", "HIGH_SPEED"] as const) {
    const recording = fixture(5400, 5400, preset);
    const fast = preset === "HIGH_SPEED";
    for (const [seconds, speed, fastSpeed, distance, fastDistance] of [
      [0, 1, 1.75, 0, 0],
      [20, 7, 9, 80, 107.5],
      [40, 9, 11, 240, 307.5],
      [60, 11, 13, 440, 547.5],
      [70, 14, 16, 815, 982.5],
      [65, 12.5, 14.5, 616.25, 753.75],
      [20, 7, 9, 80, 107.5],
    ]) {
      const at = sampleRace(recording, seconds);
      assert.equal(at.speed, fast ? fastSpeed : speed);
      assert.equal(at.incline, preset === "STEEP_INCLINE" ? 5 : 1);
      assert.ok(Math.abs(at.distance - (fast ? fastDistance : distance)) < 1e-8);
    }
    for (const [tick, speed] of [
      [1199, fast ? 9 - 0.3625 / 60 : 6.995],
      [1201, (fast ? 9 : 7) + 1 / 600],
      [3599, (fast ? 13 : 11) - 1 / 600],
      [3601, (fast ? 13 : 11) + 1 / 600],
    ]) {
      const at = sampleRace(recording, tick <= 3600 ? tick / 60 : 60 + (tick - 3600) / 180);
      assert.equal(at.tick, tick);
      assert.ok(Math.abs(at.speed - speed) < 1e-10);
      assert.equal(at.incline, preset === "STEEP_INCLINE" ? 5 : 1);
    }
  }
  const recording = fixture(3715, 3690);
  const endDistance = 440 + (11 + 115 / 1200) * 115 / 60;
  assert.ok(Math.abs(sampleRace(recording, 70).distance - endDistance) < 1e-8);
  assert.ok(Math.abs(sampleRace(recording, 10.025).distance - 25.10009375) < 1e-8);
});

test("60초 경계를 지나는 낙하와 상한 종료 뒤의 재생·정지·되감기는 같은 시계를 사용한다", () => {
  const crossing = fixture(3604, 3599);
  assert.equal(sampleRace(crossing, 60).poses[0].position.x, 8);
  assert.equal(sampleRace(crossing, 60 + 2 / 180).poses[0].position.x, 10);
  const end = 60 + 4 / 180;
  assert.equal(sampleRace(crossing, end).poses[0].position.x, 12);
  const elapsed = advanceClock({ elapsed: end - 0.01, playing: true }, 0.01 + 2 / 60, playbackDuration(crossing));
  assert.ok(Math.abs(sampleRace(crossing, elapsed.elapsed).poses[0].position.x - 14) < 1e-9);

  const recording = fixture(5400, 5400);
  const stopAt = playbackDuration(recording);
  const before = sampleRace(recording, 70 - 1 / 180);
  assert.equal(before.survivors.length, 2);
  assert.deepEqual(before.rankings, []);
  const finish = sampleRace(recording, 70);
  assert.ok(finish.ended && finish.poses[0].visible);
  assert.equal(finish.poses[0].position.x, 7);
  const paused = { elapsed: 70, playing: false };
  assert.deepEqual(advanceClock(paused, 2, stopAt), paused);
  const play = advanceClock({ ...paused, playing: true }, 0.025, stopAt);
  const middle = sampleRace(recording, play.elapsed);
  assert.ok(Math.abs(middle.poses[0].position.x - 8.5) < 1e-9);
  assert.ok(Math.abs(middle.poses[0].rotation.x - Math.sin(Math.PI / 8)) < 1e-9);
  assert.deepEqual({ ...middle, poses: [] }, { ...finish, poses: [] });
  assert.deepEqual(sampleRace(recording, advanceClock({ ...play, playing: false }, 3, stopAt).elapsed), middle);
  const landing = sampleRace(recording, 70 + 8 / 60);
  assert.ok(landing.poses[0].visible);
  assert.ok(Math.abs(landing.poses[0].position.x - 15) < 1e-9);
  const stopped = advanceClock(play, 1, stopAt);
  assert.equal(stopped.playing, false);
  assert.equal(sampleRace(recording, stopped.elapsed).poses[0].visible, false);
  assert.deepEqual(sampleRace(recording, 70 - 1 / 180), before);
  assert.deepEqual(sampleRace(recording, 70), finish);
});

test("같은 틱에 모두 탈락한 경우 우승자도 착지할 때까지 보인다", () => {
  const recording = fixture(6, 6);
  const { falls, eliminations, rankings } = recording.result;
  falls.push({ ...falls[0], racerId: "b" });
  eliminations.push({ ...eliminations[0], racerId: "b" });
  rankings[0].eliminatedAtTick = 6;
  const at = sampleRace(recording, 0.1);
  assert.deepEqual(at.survivors, []);
  assert.deepEqual(at.rankings.map(({ racerId }) => racerId), ["b", "a"]);
  assert.equal(at.rankings[0].rank, 1);
  assert.equal(at.rankings[0].eliminatedAtTick, 6);
  assert.ok(at.poses.every(({ visible }) => visible));
  assert.ok(sampleRace(recording, 0.15).poses.every(({ position }) => Math.abs(position.x - 10) < 1e-9));
  assert.ok(sampleRace(recording, playbackDuration(recording)).poses.every(({ visible }) => !visible));
});

async function actualPreview(options: PreviewOptions, seed?: number, legacy = false) {
  const response = await simulatePreview(request(options), true, async (input) => {
    // 이전 편성의 동시 탈락은 당시의 신형 충돌체·구 물리값과 트랙으로 재생한다.
    const previous = getBaseRacerSeedRows("base");
    const entrants = legacy ? input.entrants.map((entry, i) => {
      const { mass, friction, restitution } = previous[i];
      return { ...entry, mass, friction, restitution };
    }) : input.entrants;
    const trackConfig = legacy ? getTrackSettings(input.track, "legacy") : undefined;
    const race = await simulateRace({ ...input, entrants, trackConfig, seed: seed ?? input.seed });
    const { frames, ...result } = race;
    return { result, replayGzip: encodeReplayGzip({ frames, ...result }),
      timings: { initializationMs: 0, physicsMs: 0, encodingMs: 0 } };
  });
  assert.equal(response.status, 200);
  return await response.json() as PreviewResponse;
}

test("실제 동시·최종 탈락 시점의 모델과 판정이 분리되고 결과 화면에서도 낙하한다", async () => {
  // 연장 예시는 시드를 덮어쓰지 않고 실제 프리뷰 설정으로 끝까지 계산한다.
  for (const [options, seed, tick, ids] of [
    [{ ...standard, track: "SLIPPERY" }, 16, 566, ["instant-noodle-cup", "watermelon"]],
    [{ ...standard, track: "BRAWL" }, 1459, 2412, ["instant-noodle-cup", "egg"]],
    [{ ...standard, layout: "overtime" }, undefined, 4383, ["watermelon"]],
  ] as const) {
    const recording = await decodeRecording(options, await actualPreview(options, seed, options.layout !== "overtime"));
    const seconds = tick <= 3600 ? tick / 60 : 60 + (tick - 3600) / 120;
    const before = sampleRace(recording, seconds - 2 / (tick <= 3600 ? 60 : 120));
    const at = sampleRace(recording, seconds);
    const later = sampleRace(recording, seconds + 0.45);
    assert.equal(at.ended, options.track !== "SLIPPERY");
    assert.equal(at.overtime, options.layout === "overtime");
    assert.equal(before.survivors.length - at.survivors.length, ids.length);
    for (const id of ids) {
      const i = recording.replay.racerIds.indexOf(id);
      assert.ok(at.poses[i].visible && later.poses[i].visible && !at.survivors.includes(id));
      assert.ok(at.poses[i].position.y > later.poses[i].position.y);
      assert.ok(at.poses[i].rotation.angleTo(later.poses[i].rotation) > 0.01);
      assert.equal(sampleRace(recording, seconds + 2).poses[i].visible, false);
    }
    if (at.ended) {
      assert.equal(later.tick, tick);
      assert.deepEqual(later.rankings, recording.result.rankings);
    }
    assert.deepEqual(sampleRace(recording, seconds), at);
  }
});

test("손상·중복·누락된 순위와 낙하를 거부하고 같은 설정으로 재계산할 수 있다", async () => {
  // 2위부터 탈락한 경기에서 탈락 시각 누락과 우승자 교체를 각각 검증한다.
  const seed = 28;
  const response = await actualPreview(standard, seed);
  assert.notEqual(response.result.rankings[1].eliminatedAtTick, null);
  const corruptions: ((result: PreviewResponse["result"]) => void)[] = [
    (r) => { r.rankings = []; },
    (r) => { r.rankings.shift(); },
    (r) => {
      r.rankings = r.rankings.filter(({ racerId }) => racerId !== "cola-can");
      r.eliminations = r.eliminations.filter(({ racerId }) => racerId !== "cola-can");
      r.falls = r.falls.filter(({ racerId }) => racerId !== "cola-can");
    },
    (r) => { r.rankings[0].racerId = "unknown"; },
    (r) => { r.rankings[0] = { ...r.rankings[1], rank: 1 }; },
    (r) => { r.rankings[1].rank = 1; },
    (r) => { r.rankings.reverse(); },
    (r) => {
      const [winner, second] = r.rankings;
      r.rankings[0] = { ...second, rank: 1 };
      r.rankings[1] = { ...winner, rank: 2 };
    },
    (r) => { r.rankings[1].eliminatedAtTick = null; },
    (r) => { r.eliminations[0].tick++; },
    (r) => { Reflect.deleteProperty(r, "falls"); },
    (r) => { r.falls.pop(); },
    (r) => { r.falls.pop(); r.eliminations.pop(); },
    (r) => { r.falls[0] = r.falls[1]; },
    (r) => { r.falls[0].startTick++; },
    (r) => { r.falls[0].racerId = "unknown"; },
    (r) => { r.falls[0].samples[0].tick = 1; },
    (r) => { r.falls[0].samples[0].position.x += 0.1; },
    (r) => { r.falls[0].samples[0].rotation = { x: 0, y: 0, z: 0, w: 1 }; },
    (r) => { r.falls[0].samples[1].tick = 4; },
    (r) => { r.falls[0].samples[2].position.y = NaN; },
    (r) => { r.falls[0].samples[2].rotation.w = 2; },
    (r) => { r.falls[0].samples.at(-1)!.tick = 301; },
    (r) => { r.falls[0].samples.pop(); },
    (r) => { r.falls[0].samples.at(-1)!.position.y += 0.5; },
  ];
  for (const corrupt of corruptions) {
    const result = structuredClone(response.result);
    corrupt(result);
    await assert.rejects(decodeRecording(standard, { ...response, result }), /낙하/);
  }
  const recording = await decodeRecording(standard, await actualPreview(standard, seed));
  assert.deepEqual(recording.result.falls, response.result.falls);
});
