import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { createArenaPlayback, type ArenaPlayback } from "../src/features/arena-playback/playback";
import type { ArenaSync } from "../src/features/arena-playback/sync";
import type { RaceSnapshot } from "../src/features/race-lifecycle/snapshot";
import { encodeReplayGzip } from "../src/features/race-simulation/encode-replay";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const entries = getBaseRacerSeedRows().slice(0, 8).map(({ id, ...entry }, laneIndex) =>
  ({ ...entry, userBetPool: 0, laneIndex, racerId: id, propId: id }));
const racerIds: string[] = entries.map(entry => entry.racerId);

// 이 자료의 회전축은 Y이므로 바닥 접촉 높이는 원래 최저 Y로 결정된다.
const landings = entries.map(e => -3 - Math.min(...e.colliderData.points.filter((_, i) => i % 3 === 1)));

function fixture(endTick = 5400, lineup = entries, heights = landings) {
  const timing = raceTiming(endTick, 3);
  const ticks = endTick === 5400 ? [3599, 4500, 4501, 4800, 5000, 5200, 5400] : Array(7).fill(endTick) as number[];
  const eliminations = ticks.map((tick, i) =>
    ({ tick, racerId: racerIds[i], propId: racerIds[i], lastValidProgressMeters: 1 }));
  const race = {
    roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 42, totalBetPool: 0, raceId: "r42", status: "RACING", sequence: 4, serverTime: iso(0),
    raceStartsAt: iso(0), raceEndsAt: iso(Math.ceil(timing.viewingDurationSeconds * 1000)),
    replayUrl: "/replay.gz", fallsUrl: "/falls.json", bettingEndsAt: iso(-3000), bettingOpen: false,
    track: getTrackSettings("STANDARD", "v2"), entries: [...lineup], eliminations, timing,
  } satisfies RaceSnapshot;
  function pose(tick: number) {
    return {
      position: { x: 2 * Math.min(5, tick), y: 0, z: 0 },
      rotation: tick === 0 ? { x: 0, y: 0, z: 0, w: 1 } : { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 },
    };
  }
  const frames = Array.from({ length: Math.ceil(endTick / 3) + 1 }, (_, i) => {
    const tick = Math.min(3 * i, endTick);
    const speed = tick <= 1200 ? 1 + tick / 200 : 7 + (tick - 1200) / 600;
    return { tick, beltSpeedMetersPerSecond: speed, inclineDegrees: 1, poses: racerIds.map(() => pose(tick)) };
  });
  const gz = encodeReplayGzip({ ...timing, racerIds, frames });
  const json = {
    racerIds: [...racerIds], endTick,
    falls: eliminations.map(({ racerId, tick: startTick }, lane) => ({
      racerId, startTick, samples: Array.from({ length: 21 }, (_, i) => ({
        tick: i * 3, position: { x: 10, y: heights[lane] * (i / 20), z: 0 }, rotation: pose(startTick).rotation,
      })),
    })),
  };
  return { race, gz, json };
}

function sync(snapshot: RaceSnapshot, offsetMs = 0): ArenaSync {
  return { snapshot, receivedAt: 0, floorMs: -Infinity, offsetMs };
}

function watch(t: TestContext, fetch: typeof globalThis.fetch) {
  t.mock.method(globalThis, "fetch", fetch);
  const states: ArenaPlayback[] = [];
  let settled = Promise.withResolvers<ArenaPlayback>();
  const player = createArenaPlayback((_, state) => {
    states.push(state);
    if (state.status === "ready" || state.status === "error") settled.resolve(state);
  });
  t.after(player.clear);
  return {
    ...player, states,
    async result() {
      const state = await settled.promise;
      settled = Promise.withResolvers<ArenaPlayback>();
      return state;
    },
  };
}

test("게시 후 한 번만 병렬 요청하고 다운로드 중 바뀐 시계로 첫 틱과 탈락을 복원한다", async t => {
  const { race, gz, json } = fixture();
  const pending = Promise.withResolvers<void>();
  const requests: string[] = [];
  const player = watch(t, async url => {
    requests.push(String(url));
    await pending.promise;
    return url === race.replayUrl ? new Response(gz) : Response.json(json);
  });
  player.update(sync({ ...race, status: "LOCKED", sequence: 2 }));
  assert.deepEqual(requests, []);
  player.update(sync({ ...race, status: "LOCKED", sequence: 3 }, -500));
  assert.deepEqual(requests, [race.replayUrl, race.fallsUrl]);
  player.update(sync(race, 60_000));
  pending.resolve();
  const state = await player.result();
  assert.equal(state.status, "ready");
  const first = state.sample(5000);
  assert.equal(first.roundNumber, 42);
  assert.equal(first.tick, 4500);
  assert.deepEqual(first.eliminations.map(e => e.racerId), racerIds.slice(0, 2));
  assert.equal(first.speed, 12.5);
  assert.ok(Math.abs(first.distance - 616.25) < 1e-8);
  assert.equal(first.poses[1].position.y, 0);
  assert.equal(first.poses[0].visible, false);
  assert.equal(state.sample(4999).eliminations.length, 1);
  assert.equal(state.sample(5006).eliminations.length, 3);
  const boundary = state.sample(0);
  assert.equal(boundary.tick, 3600);
  assert.ok(Math.abs(boundary.poses[0].position.y - landings[0] / 60) < 1e-8);
  assert.deepEqual(boundary.eliminations.map(e => e.racerId), racerIds.slice(0, 1));
  player.pause();
  player.update(sync(race, 65_000));
  const resumed = await player.result();
  assert.equal(resumed.status, "ready");
  assert.deepEqual(resumed.sample(0), first);
  assert.equal(requests.length, 2);
});

test("종료 틱과 벨트를 고정하고 RESULT가 도착해도 낙하는 60Hz로 착지 표시까지 이어진다", async t => {
  const { race, gz, json } = fixture();
  const player = watch(t, async url => url === race.replayUrl ? new Response(gz) : Response.json(json));
  player.update(sync(race));
  const racing = await player.result();
  assert.equal(racing.status, "ready");
  const end = racing.sample(70_000);
  assert.equal(end.tick, 5400);
  assert.ok(end.ended && !end.complete);
  assert.equal(end.poses[6].position.y, 0);
  assert.ok(!("rankings" in end) && !("winnerRacerId" in end));
  const rankings = racerIds.map((racerId, i) => ({
    racerId, propId: racerId, rank: 8 - i, eliminatedAtTick: race.eliminations[i]?.tick ?? null, eliminatedAtMs: null,
  })).reverse();
  player.update(sync({ ...race, status: "RESULT", sequence: 5, serverTime: iso(70_250),
    winnerRacerId: racerIds[7], winnerPropId: racerIds[7], rankings }));
  const result = await player.result();
  assert.equal(result.status, "ready");
  const middle = result.sample(70_500);
  assert.deepEqual(middle, racing.sample(70_500));
  assert.equal(middle.tick, 5400);
  assert.equal(middle.distance, end.distance);
  assert.equal(middle.poses[6].position.y, landings[6] / 2);
  assert.equal(middle.complete, false);
  const landing = result.sample(71_000);
  assert.equal(landing.poses[6].position.y, landings[6]);
  assert.ok(landing.poses[6].visible && !landing.complete);
  const done = result.sample(71_150);
  assert.ok(!done.poses[6].visible && done.complete);
});

test("출발 전 정지, 두 포즈의 Lerp·Slerp와 3→5틱의 짧은 끝 구간을 보간한다", async t => {
  const { race, gz, json } = fixture(5);
  const player = watch(t, async url => url === race.replayUrl ? new Response(gz) : Response.json(json));
  player.update(sync(race, -100));
  const state = await player.result();
  assert.equal(state.status, "ready");
  assert.equal(state.sample(50).tick, 0);
  const mid = state.sample(125);
  assert.equal(mid.tick, 1.5);
  assert.equal(mid.poses[0].position.x, 3);
  assert.ok(Math.abs(mid.poses[0].rotation.y - Math.sin(Math.PI / 8)) < 1e-10);
  assert.ok(Math.abs(mid.poses[0].rotation.w - Math.cos(Math.PI / 8)) < 1e-10);
  const last = state.sample(100 + 4000 / 60);
  assert.equal(last.tick, 4);
  assert.equal(last.poses[7].position.x, 8);
  assert.equal(last.eliminations.length, 0);
  const end = state.sample(100 + 5000 / 60);
  assert.equal(end.tick, 5);
  assert.equal(end.poses[7].position.x, 10);
  assert.equal(end.eliminations.length, 7);
});

test("손상·누락·불일치 파일을 차단하고 같은 경기의 재시도로 복구한다", async t => {
  type Fixture = ReturnType<typeof fixture>;
  const corruptions: ((data: Fixture) => void)[] = [
    ({ gz }) => { gz[0] = 0; },
    data => { data.gz = data.gz.slice(0, -1); },
    ({ race }) => { race.timing.endTick++; },
    ({ race }) => { race.entries.reverse(); },
    ({ race }) => { race.eliminations[0].tick = 4.5; },
    ({ race }) => { race.eliminations[0].racerId = "unknown"; },
    ({ race }) => { race.eliminations[1] = race.eliminations[0]; },
    ({ race }) => { race.eliminations.pop(); },
    ({ json }) => { Object.assign(json, { collisions: " ".repeat(512 * 1024) }); },
    ({ json }) => { json.endTick++; },
    ({ json }) => { json.racerIds.reverse(); },
    ({ json }) => { json.falls.pop(); },
    ({ json }) => { json.falls[4].samples.splice(2); },
    ({ race }) => { race.track = { ...race.track, startInclineDegrees: 5 }; },
    ({ race }) => { race.track = { ...race.track, beltSpeedMetersPerSecond: 3 }; },
    ({ json }) => { json.falls[0].startTick--; },
    ({ json }) => { json.falls[0].samples[1].tick++; },
    ({ json }) => { json.falls[0].samples[1].position.y = Infinity; },
    ({ json }) => { json.falls[0].samples[0].position.x++; },
  ];
  let data = fixture(5);
  let missing = false;
  const player = watch(t, async url => {
    if (url === data.race.replayUrl) return new Response(data.gz);
    return missing ? new Response(null, { status: 404 }) : Response.json(data.json);
  });
  for (const corrupt of corruptions) {
    data = fixture(5);
    corrupt(data);
    player.update(sync(data.race));
    assert.equal((await player.result()).status, "error", String(corrupt));
    player.clear();
  }
  data = fixture(5);
  missing = true;
  player.update(sync(data.race));
  const error = await player.result();
  assert.equal(error.status, "error");
  assert.ok(player.states.every(state => state.status !== "ready"));
  missing = false;
  error.retry();
  const recovered = await player.result();
  assert.equal(recovered.status, "ready");
  assert.equal(recovered.sample(25).tick, 1.5);
});

test("경기·URL 교체, 취소와 이탈이 진행 중인 두 요청을 중단하고 늦은 응답을 버린다", async t => {
  const { race, gz, json } = fixture(5);
  const pending = Promise.withResolvers<void>();
  const signals: AbortSignal[] = [];
  const player = watch(t, async (url, init) => {
    signals.push(init!.signal!);
    if (signals.length <= 4) {
      await pending.promise;
      return new Response(null, { status: 500 });
    }
    return url === race.replayUrl ? new Response(gz) : Response.json(json);
  });
  player.update(sync(race));
  const next = { ...race, raceId: "r43", roundNumber: 43 };
  player.update(sync(next));
  player.update(sync({ ...next, fallsUrl: "/new.json" }));
  const current = await player.result();
  assert.equal(current.status, "ready");
  assert.equal(current.sample(25).raceId, "r43");
  assert.deepEqual(signals.map(s => s.aborted), [true, true, true, true, false, false]);
  pending.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(player.states.at(-1), current);
  player.update(sync(race));
  player.update(sync({ ...race, status: "CANCELLED", sequence: 5, cancelledAt: iso(0),
    cancelReason: "PREPARATION_FAILED", refund: "FULL" }));
  assert.equal(player.states.at(-1)?.status, "idle");
  assert.ok(signals.slice(-2).every(s => s.aborted));
  player.update(sync(next));
  player.clear();
  assert.ok(signals.slice(-2).every(s => s.aborted));
});

test("동일 URL도 다음 단계 출전 순서가 다르면 이전 장면을 버린다", async t => {
  const { race, gz, json } = fixture(5);
  const player = watch(t, async url => url === race.replayUrl ? new Response(gz) : Response.json(json));
  player.update(sync({ ...race, status: "LOCKED", sequence: 3 }));
  assert.equal((await player.result()).status, "ready");
  player.update(sync({ ...race, entries: [...entries].reverse() }));
  assert.equal((await player.result()).status, "error");
});

test("인라인 충돌만 잘못되거나 없으면 낙하와 주행을 유지하고 같은 틱의 탈락 충격은 허용한다", async t => {
  const { race, gz, json } = fixture(5);
  const first = [1, 0, 1, 100, 250, 300, 150];
  const last = [5, 1, -3, 0, 10, -450, 600];
  let extra: object = {};
  const requests: string[] = [];
  const player = watch(t, async url => {
    requests.push(String(url));
    return url === race.replayUrl ? new Response(gz) : Response.json({ ...json, ...extra });
  });
  const invalid = [
    null, {}, [[1, 0]], [first, first], [last, first],
    ...[[0, 0], [0, 6], [0, 1.5], [1, -1], [1, 1], [1, 2], [2, 8], [2, -4],
      [3, -32769], [4, 32768], [5, 0.5], [6, 29], [6, 65536]].map(([i, value]) => [first.with(i, value)]),
  ];
  for (extra of [{}, { collisions: [first], collisionsExternal: true }, ...invalid.map(collisions => ({ collisions }))]) {
    player.update(sync(race));
    const state = await player.result();
    assert.equal(state.status, "ready");
    const frame = state.sample(100);
    assert.deepEqual(frame.collisions, [], JSON.stringify(extra));
    assert.equal(frame.eliminations.length, 7);
    assert.equal(frame.tick, 5);
    player.clear();
  }
  assert.ok(requests.every(url => url === race.replayUrl || url === race.fallsUrl));
  extra = { collisions: [first, last] };
  player.update(sync(race));
  const state = await player.result();
  assert.equal(state.status, "ready");
  assert.deepEqual(state.sample(100).collisions, [
    { tick: 1, racerId: racerIds[0], target: { kind: "racer", racerId: racerIds[1] },
      point: { x: 1, y: 2.5, z: 3 }, strength100: 150 },
    { tick: 5, racerId: racerIds[1], target: { kind: "bumper" }, point: { x: 0, y: 0.1, z: -4.5 }, strength100: 600 },
  ]);
});

const externalUrl = "https://cdn.example/races/42/collisions.json";
const settle = () => new Promise(resolve => setImmediate(resolve));

test("외부 충돌은 주행 시작을 막지 않고 최신 보정 시각 이후만 합류하며 교체된 경기의 요청은 취소한다", async t => {
  const { race, gz, json } = fixture();
  race.fallsUrl = "https://cdn.example/races/42/falls.json?ignored=1";
  const pending = Promise.withResolvers<Response>();
  const signals: AbortSignal[] = [];
  t.mock.method(performance, "now", () => 5000);
  const player = watch(t, async (url, init) => {
    if (url === race.replayUrl) return new Response(gz);
    if (url === race.fallsUrl) return Response.json({ ...json, collisionsExternal: true, collisionsUrl: "https://evil.example" });
    assert.equal(url, externalUrl);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.credentials, "omit");
    signals.push(init!.signal!);
    return pending.promise;
  });
  player.update(sync(race));
  const ready = await player.result();
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.sample(5000).collisions, []);
  player.update(sync(race, 60000));
  const current = await player.result();
  assert.equal(current.status, "ready");
  assert.equal(current.sample(5000).tick, 4500);
  assert.equal(signals.length, 1);
  pending.resolve(Response.json({
    racerIds, endTick: 5400, collisions: [4499, 4500, 4501].map(tick => [tick, 2, 3, 1, 2, 3, 150]),
  }));
  await settle();
  assert.deepEqual(current.sample(5010).collisions.map(c => c.tick), [4501]);
  player.update(sync({ ...race, raceId: "43", roundNumber: 43 }));
  const next = await player.result();
  assert.equal(next.status, "ready");
  player.clear();
  assert.equal(signals.length, 2);
  assert.ok(signals[1].aborted);
  await settle();
  assert.deepEqual(next.sample(5000).collisions, []);
});

test("외부 충돌 파일 404·손상·식별자 불일치·탈락 이후·용량 초과는 주행과 격리한다", async t => {
  const { race, gz, json } = fixture();
  race.fallsUrl = "https://cdn.example/races/42/falls.json";
  const file = { racerIds, endTick: 5400, collisions: [[4501, 2, 3, 1, 2, 3, 150]] };
  const limit = 20 * 1024 * 1024;
  const large = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(limit).fill(32));
      controller.enqueue(new TextEncoder().encode(JSON.stringify(file)));
      controller.close();
    },
  });
  const failures = [
    new Response(null, { status: 404 }), new Response("["), Response.json({ ...file, endTick: 5399 }),
    Response.json({ ...file, racerIds: [...racerIds].reverse() }), Response.json({ ...file, collisionsExternal: true }),
    Response.json({ ...file, collisions: [[4501, 1, 3, 1, 2, 3, 150]] }),
    Response.json({ ...file, collisions: [[4501, 0, 1, 1, 2, 3, 150]] }),
    Response.json(file, { headers: { "content-length": String(limit + 1) } }), new Response(large),
  ];
  t.mock.method(performance, "now", () => 0);
  let response: Response;
  let calls = 0;
  const player = watch(t, async url => {
    if (url === race.replayUrl) return new Response(gz);
    if (url === race.fallsUrl) return Response.json({ ...json, collisionsExternal: true });
    calls++;
    return response;
  });
  for (response of failures) {
    player.update(sync(race));
    const ready = await player.result();
    await settle();
    assert.equal(ready.status, "ready");
    assert.equal(player.states.at(-1), ready);
    assert.deepEqual(ready.sample(65010).collisions, []);
    assert.equal(ready.sample(65010).eliminations.length, 3);
    player.clear();
  }
  assert.equal(calls, failures.length);
});

test("외부 충돌 전송이 제한 시간에 중단돼도 다음 시계 보정은 주행을 유지한다", async t => {
  const { race, gz, json } = fixture(5);
  race.fallsUrl = "https://cdn.example/races/42/falls.json";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal: AbortSignal | undefined;
  const player = watch(t, async (url, init) => {
    if (url === race.replayUrl) return new Response(gz);
    if (url === race.fallsUrl) return Response.json({ ...json, collisionsExternal: true });
    signal = init!.signal!;
    return new Promise<Response>((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)));
  });
  player.update(sync(race));
  assert.equal((await player.result()).status, "ready");
  assert.equal(signal?.aborted, false);
  t.mock.timers.tick(10000);
  assert.equal(signal?.aborted, true);
  player.update(sync(race, 25));
  const current = await player.result();
  assert.equal(current.status, "ready");
  assert.equal(current.sample(0).tick, 1.5);
});

test("같은 ID의 구형·별칭·신형 출전은 저장된 모델에 맞는 착지 높이만 허용한다", async t => {
  const old = getBaseRacerSeedRows("base").slice(0, 8).map(({ id, ...row }, laneIndex) =>
    ({ ...row, userBetPool: 0, laneIndex, racerId: id, propId: id }));
  const aliases = old.map(e => ({ ...e, glbUrl: e.glbUrl.replace("/racers/", "/props/"),
    thumbnailUrl: e.thumbnailUrl.replace("/racers/", "/props/") }));
  const cdn = entries.map(e => ({ ...e, glbUrl: `https://cdn.example${e.glbUrl}?v=2` }));
  const swapped = entries.map(e => ({ ...e, glbUrl: entries[1].glbUrl }));
  // Y축 회전 시 바닥(-3m)에 닿는 각 모델 원점의 높이. 재생 코드와 독립된 기준값이다.
  const base = [-2.625, -2.625, -2.666897, -2.625, -2.625, -2.625, -2.848466];
  const arcade = [-2.730, -2.8148624, -2.707323, -2.625, -2.7832822, -2.800, -2.8425503];
  let files = fixture(5);
  const player = watch(t, async url => url === files.race.replayUrl ? new Response(files.gz) : Response.json(files.json));
  for (const [lineup, heights, expected] of [
    [old, base, "ready"], [aliases, base, "ready"], [entries, arcade, "ready"],
    [cdn, arcade, "ready"], [swapped, arcade, "error"],
    [old, arcade, "error"], [entries, base, "error"], [old, base, "ready"],
  ] as const) {
    player.clear();
    files = fixture(5, lineup, heights);
    const original = structuredClone(files.race);
    player.update(sync(files.race));
    assert.equal((await player.result()).status, expected);
    assert.deepEqual(files.race, original);
  }
});

test("공식 무효에서만 마지막 착지 60틱과 유지 9틱 뒤 2.4초 간격으로 전환한다", async t => {
  const { race, gz, json } = fixture();
  const racerId = racerIds[7];
  race.eliminations.push({ racerId, propId: racerId, tick: 5400, lastValidProgressMeters: 1 });
  json.falls.push({
    ...json.falls[6], racerId, samples: json.falls[6].samples.map((s, i) => ({
      ...s, position: { ...s.position, y: landings[7] * (i / 20) },
    })),
  });
  const player = watch(t, async url => url === race.replayUrl ? new Response(gz) : Response.json(json));
  player.update(sync(race));
  const waiting = await player.result();
  assert.equal(waiting.status, "ready");
  assert.equal(waiting.sample(72_000).allOut, undefined);
  player.update(sync({ ...race, status: "RESULT", sequence: 5, serverTime: iso(70_000),
    resultReason: "ALL_OUT", refund: "FULL" }));
  const result = await player.result();
  assert.equal(result.status, "ready");
  assert.equal(result.sample(71_149).allOut, undefined);
  assert.ok(result.sample(71_150).poses.every(p => !p.visible));
  assert.deepEqual(result.sample(71_150).allOut, { kind: "allOut", at: 71_150 });
  assert.equal(result.sample(73_549).allOut?.kind, "allOut");
  assert.deepEqual(result.sample(73_550).allOut, { kind: "refund", at: 73_550 });
});
