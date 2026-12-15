import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";
import { encodeReplay, encodeReplayGzip } from "../src/features/race-simulation/encode-replay.js";
import { decodeReplay, decodeReplayGzip } from "../src/shared/replay/decode-replay.js";
import { decodeFalls } from "../src/shared/replay/falls.js";
import type { ReplayData } from "../src/shared/replay/format.js";
import { replayAtViewingTime } from "../src/shared/replay/playback.js";
import { simulationTickAtViewingTime, viewingSecondsAtTick } from "../src/shared/replay/timing.js";

const ids = ["z", "a", "c", "b", "d", "e", "f", "é"];
const identity = { x: 0, y: 0, z: 0, w: 1 };

function fixture(endTick: number, racerIds = ids): ReplayData {
  const ticks = [0];
  for (let tick = 3; tick < endTick; tick += 3) ticks.push(tick);
  ticks.push(endTick);
  return {
    racerIds: [...racerIds],
    ticksPerSecond: 60,
    frameIntervalTicks: 3,
    endTick,
    overtimeStartTick: endTick > 3600 ? 3600 : null,
    overtimePlaybackRate: 3,
    simulationDurationSeconds: endTick / 60,
    viewingDurationSeconds: endTick <= 3600 ? endTick / 60 : 60 + (endTick - 3600) / 180,
    frames: ticks.map((tick) => ({
      tick,
      beltSpeedMetersPerSecond: tick <= 1200 ? 1 + tick / 200 : 7 + (tick - 1200) / 600,
      inclineDegrees: 1,
      poses: racerIds.map(() => ({
        position: { x: tick / 100, y: 0, z: 0 },
        rotation: { ...identity },
      })),
    })),
  };
}

// 인코더의 상수나 오프셋을 참조하지 않고 v1 규약으로 직접 구성한 2틱 경주다.
const stationary = [...Array(24).fill(0), 0xff, 0, 0x7f, 0];
const binary = Uint8Array.from([
  0x54, 0x52, 0x50, 0x4c, 1, 8, 60, 3, 2, 0, 2, 0, 0, 0, 3, 0,
  1, 0x7a, 1, 0x61, 1, 0x63, 1, 0x62, 1, 0x64, 1, 0x65, 1, 0x66, 2, 0xc3, 0xa9,
  // 채널마다 첫 값과 변화량의 하위 바이트 두 개, 상위 바이트 두 개를 쓴다.
  0xe8, 0xee, 3, 2, 0xe8, 0xb0, 3, 0x36,
  0x85, 0x7b, 0xff, 0, 0x2c, 0xd4, 1, 0xfe, 0xff, 1, 0xff, 0,
  0xff, 1, 0x7f, 0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0, 0x7f,
  ...Array(6).fill(stationary).flat(),
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0x34, 0, 0x12,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0, 0x7f, 0,
]);

test("v1 little-endian header, UTF-8 IDs, pose order, HUD and final partial sample match independent bytes", async () => {
  const expected = fixture(2);
  expected.frames[0].poses[0] = {
    position: { x: -1.23, y: 3, z: -0.01 },
    rotation: { x: 1, y: 0, z: 0, w: 0 },
  };
  const end = expected.frames[1];
  end.beltSpeedMetersPerSecond = 1.75;
  end.inclineDegrees = 15;
  for (const pose of end.poses) pose.position.x = 0;
  end.poses[7].position.z = 46.6;
  assert.deepEqual(encodeReplay(expected), binary);
  assert.deepEqual(decodeReplay(Uint8Array.of(1, ...binary, 2).subarray(1, -1)), expected);
  const gzip = encodeReplayGzip(expected);
  assert.equal(gzip.byteOffset, 0);
  assert.equal(gzip.buffer.byteLength, gzip.byteLength);
  assert.deepEqual(new Uint8Array(gunzipSync(gzip)), binary);
  assert.deepEqual(await decodeReplayGzip(gzipSync(binary)), expected);
});

test("quantization limits round-trip and opposite quaternion signs yield the same representation", () => {
  const source = fixture(1);
  const poses = source.frames[0].poses;
  poses[0].position = { x: -327.68, y: 327.67, z: 0 };
  source.frames[1].poses[0].position = { x: 327.67, y: -327.68, z: 0 };
  source.frames[1].inclineDegrees = 65.535;
  poses[1].position = { x: -1.235, y: 2.345, z: 0.005 };
  poses[1].rotation = { x: -1, y: 2, z: -3, w: -0.00001 };
  const bytes = encodeReplay(source);
  poses[1].rotation = { x: 1, y: -2, z: 3, w: 0.00001 };
  assert.deepEqual(encodeReplay(source), bytes);
  const [start, end] = decodeReplay(bytes).frames;
  assert.deepEqual(end.poses[0].position, source.frames[1].poses[0].position);
  assert.equal(end.inclineDegrees, 65.535);
  const decoded = start.poses;
  assert.deepEqual(decoded[0].position, poses[0].position);
  const { position: p, rotation: q } = decoded[1];
  assert.ok(Math.hypot(p.x + 1.235, p.y - 2.345, p.z - 0.005) <= 0.01);
  const cosine = Math.abs(q.x - 2 * q.y + 3 * q.z + 0.00001 * q.w) / Math.sqrt(14 + 1e-10);
  assert.ok(2 * Math.acos(Math.min(1, cosine)) * 180 / Math.PI <= 0.1);
});

test("viewing time selects the same poses, HUD and exact exit ticks through overtime and mid-race entry", async () => {
  const replay = await decodeReplayGzip(encodeReplayGzip(fixture(5400)));
  const exits = [3597, 3599, 3600, 3601, 3603, 4500, 5400].map((tick, index) => ({ racerId: ids[index], tick }));
  assert.equal(replay.simulationDurationSeconds, 90);
  assert.equal(replay.viewingDurationSeconds, 70);
  assert.equal(replay.overtimeStartTick, 3600);
  assert.equal(replay.overtimePlaybackRate, 3);
  assert.equal(replay.frames.length, 1801);
  for (const [seconds, tick, sample, speed, count] of [
    [65, 4500, 4500, 12.5, 6],
    [-1, 0, 0, 1, 0],
    [1199 / 60, 1199, 1197, 6.985, 0],
    [20, 1200, 1200, 7, 0],
    [1201 / 60, 1201, 1200, 7, 0],
    [59.95, 3597, 3597, 10.995, 1],
    [3599 / 60, 3599, 3597, 10.995, 2],
    [60, 3600, 3600, 11, 3],
    [60 + 1 / 180, 3601, 3600, 11, 4],
    [60 + 1 / 60, 3603, 3603, 11.005, 5],
    [62.5, 4050, 4050, 11.75, 5],
    [70, 5400, 5400, 14, 7],
    [90, 5400, 5400, 14, 7],
  ]) {
    const state = replayAtViewingTime(replay, exits, seconds);
    assert.equal(state.tick, tick);
    assert.equal(state.frame.tick, sample);
    assert.equal(state.frame.poses[0].position.x, sample / 100);
    assert.equal(state.frame.beltSpeedMetersPerSecond, speed);
    assert.equal(state.frame.inclineDegrees, 1);
    assert.deepEqual(state.eliminations, exits.slice(0, count));
  }
  assert.equal(viewingSecondsAtTick(4500, 3), 65);
  assert.equal(viewingSecondsAtTick(5400, 3), 70);
  for (let tick = 0; tick <= 5400; tick++) {
    assert.equal(simulationTickAtViewingTime(viewingSecondsAtTick(tick, 3), 5400, 3), tick);
  }
});

test("non-sample endings preserve their final pose and clamp both the clock and event display", () => {
  for (const endTick of [3599, 3600, 3601, 4502]) {
    const replay = decodeReplay(encodeReplay(fixture(endTick)));
    const seconds = endTick <= 3600 ? endTick / 60 : 60 + (endTick - 3600) / 180;
    const exits = [{ racerId: "a", tick: endTick }];
    const before = replayAtViewingTime(replay, exits, seconds - 0.001);
    assert.equal(before.frame.tick, endTick === 4502 ? 4500 : endTick === 3601 ? 3600 : 3597);
    assert.deepEqual(before.eliminations, []);
    for (const time of [seconds, seconds + 100]) {
      const state = replayAtViewingTime(replay, exits, time);
      assert.equal(state.tick, endTick);
      assert.equal(state.frame.tick, endTick);
      assert.equal(state.frame.poses[0].position.x, endTick / 100);
      assert.deepEqual(state.eliminations, exits);
    }
  }
});

test("encoder rejects inconsistent timelines, IDs, invalid rotations and out-of-range samples", () => {
  const invalid: Array<(source: ReplayData) => void> = [
    (r) => { r.endTick = 0; },
    (r) => { r.endTick = 5401; },
    (r) => { r.endTick = 1.5; },
    (r) => { r.frames.pop(); },
    (r) => { r.frameIntervalTicks = 4; },
    (r) => { r.frames[1].tick = 1; },
    (r) => { r.frames[1].poses.pop(); },
    (r) => { r.racerIds[1] = r.racerIds[0]; },
    (r) => { r.racerIds[0] = "한".repeat(86); },
    (r) => { r.racerIds[0] = "\ud800"; },
    (r) => { r.frames[0].poses[0].position.x = NaN; },
    (r) => { r.frames[0].poses[0].position.z = 327.68; },
    (r) => { r.frames[0].poses[0].position.y = -327.69; },
    (r) => { r.frames[1].poses[0].rotation.w = 0; },
    (r) => { r.frames[1].poses[0].rotation.y = Infinity; },
    (r) => { r.frames[0].inclineDegrees = NaN; },
    (r) => { r.frames[0].beltSpeedMetersPerSecond = 66; },
  ];
  for (const mutate of invalid) {
    const replay = fixture(2);
    mutate(replay);
    assert.throws(() => encodeReplay(replay), String(mutate));
  }
});

test("decoder rejects malformed headers, forged counts, IDs, lengths, rotations and corrupt Gzip", async () => {
  for (const [offset, value] of [
    [0, 0], [4, 2], [5, 7], [5, 11], [6, 30], [7, 2], [8, 0], [9, 255], [11, 255],
    [12, 1], [14, 1], [16, 0], [16, 255], [17, 32], [17, 0x61], [17, 0xff], [55, 0],
  ]) {
    const bad = binary.slice();
    bad[offset] = value;
    assert.throws(() => decodeReplay(bad), "offset " + offset);
  }
  assert.throws(() => decodeReplay(binary.slice(0, 10)));
  assert.throws(() => decodeReplay(binary.slice(0, -1)));
  assert.throws(() => decodeReplay(Uint8Array.of(...binary, 0)));
  const gzip = gzipSync(binary);
  await assert.rejects(decodeReplayGzip(gzip.subarray(0, -1)));
  await assert.rejects(decodeReplayGzip(Uint8Array.of(...gzip, 0)));
  gzip[gzip.length - 8] ^= 1;
  await assert.rejects(decodeReplayGzip(gzip));
});

test("ten 255-byte IDs at 180 seconds fit exactly and excess raw or inflated bytes are refused", async () => {
  const maxBytes = 16 + 10 * 256 + 3601 * (4 + 10 * 14);
  const longIds = Array.from({ length: 10 }, (_, index) => String(index).repeat(255));
  const raw = encodeReplay({ ...fixture(10800, longIds), overtimePlaybackRate: 2, viewingDurationSeconds: 120 });
  assert.equal(raw.length, maxBytes);
  const decoded = await decodeReplayGzip(gzipSync(raw));
  assert.deepEqual(decoded.racerIds, longIds);
  assert.equal(decoded.frames.at(-1)?.tick, 10800);
  const excess = new Uint8Array(maxBytes + 1);
  assert.throws(() => decodeReplay(excess), /size/);
  await assert.rejects(decodeReplayGzip(gzipSync(excess)), /decompression limit/);
  const forged = gzipSync(new Uint8Array(maxBytes * 4));
  forged.writeUInt32LE(100, forged.length - 4);
  await assert.rejects(decodeReplayGzip(forged), /decompression limit/);
});

test("기존·신규 낙하 JSON은 v1 ID 순서를 따르고 두 표기가 충돌하면 거부한다", () => {
  const replay = decodeReplay(binary);
  const legacy = JSON.parse(`{
    "propIds":["z","a","c","b","d","e","f","é"],"endTick":2,
    "falls":[{"propId":"é","startTick":2,"samples":[
      {"tick":0,"position":{"x":0,"y":0,"z":46.6},"rotation":{"x":0,"y":0,"z":0,"w":1}},
      {"tick":2,"position":{"x":0,"y":-0.1,"z":46.6},"rotation":{"x":0,"y":0,"z":0,"w":1}}
    ]}]
  }`);
  const fall = {
    racerId: "é", startTick: 2,
    samples: [
      { tick: 0, position: { x: 0, y: 0, z: 46.6 }, rotation: identity },
      { tick: 2, position: { x: 0, y: -0.1, z: 46.6 }, rotation: identity },
    ],
  };
  const current = { racerIds: ids, endTick: 2, falls: [fall] };
  assert.deepEqual(decodeFalls(legacy, replay), current);
  assert.deepEqual(decodeFalls(current, replay), current);
  assert.deepEqual(decodeFalls({ ...legacy, racerIds: ids, falls: [{ ...fall, propId: "é" }] }, replay), current);
  for (const bad of [
    { ...legacy, racerIds: ids.toReversed() },
    { ...current, propIds: ids.toReversed() },
    { ...current, falls: [{ ...fall, propId: "a" }] },
    { ...legacy, endTick: 3 },
    { ...current, falls: [fall, fall] },
    { ...current, falls: [{ ...fall, racerId: "unknown" }] },
    { ...current, falls: [{ ...fall, samples: [] }] },
  ]) assert.throws(() => decodeFalls(bad, replay), /낙하/);
});

test("세대별 연장 시계는 마지막 부분 프레임과 배속·상한을 함께 검증한다", () => {
  for (const [rate, cap, version] of [[3, 5400, 1], [2, 10800, 2]]) {
    for (let tick = 0; tick <= cap; tick++) {
      const seconds = Math.min(tick, 3600) / 60 + Math.max(0, tick - 3600) / (60 * rate);
      assert.ok(Math.abs(viewingSecondsAtTick(tick, rate) - seconds) < 1e-10);
      assert.equal(simulationTickAtViewingTime(seconds, cap, rate), tick);
    }
    for (const end of [3599, 3600, 3601, 5399, 5400, 5401, 10799, 10800, 10801]) {
      const data = { ...fixture(end), overtimePlaybackRate: rate,
        viewingDurationSeconds: Math.min(end, 3600) / 60 + Math.max(0, end - 3600) / (60 * rate) };
      if (end > cap) {
        assert.throws(() => encodeReplay(data));
        assert.throws(() => viewingSecondsAtTick(end, rate));
        continue;
      }
      const bytes = encodeReplay(data);
      assert.equal(bytes[4], version);
      const replay = decodeReplay(bytes);
      assert.equal(replay.frames.at(-1)?.tick, end);
      assert.equal(replay.frames.length, Math.ceil(end / 3) + 1);
      assert.equal(replay.overtimeStartTick, end > 3600 ? 3600 : null);
      assert.ok(Math.abs(replay.viewingDurationSeconds - data.viewingDurationSeconds) < 1e-10);
      for (const [offset, wrong] of [[4, 3], [4, 3 - version], [14, 5 - rate], [14, 4]]) {
        const bad = bytes.slice();
        bad[offset] = wrong;
        assert.throws(() => decodeReplay(bad));
      }
      assert.throws(() => decodeReplay(bytes.subarray(0, -1)));
    }
  }
  assert.equal(viewingSecondsAtTick(5400, 2), 75);
  assert.equal(viewingSecondsAtTick(10800, 2), 120);
  assert.throws(() => viewingSecondsAtTick(1, 4));
});
