import assert from "node:assert/strict";
import { test } from "node:test";
import { MathUtils, Quaternion, Vector3 } from "three";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { createEntrance, dropHeight } from "../src/features/arena-playback/entrance";
import { ArenaEvents, ImpactTimeline } from "../src/features/arena-playback/events";
import { createArenaPlayback, type ArenaFrame, type ArenaPlayback } from "../src/features/arena-playback/playback";
import type { ArenaRace } from "../src/features/arena-playback/scene";
import { encodeReplayGzip } from "../src/features/race-simulation/encode-replay";
import { simulateRace } from "../src/features/race-simulation/simulate-race";
import { decodeReplayGzip } from "../src/shared/replay/decode-replay";
import { publicFalls } from "../src/shared/replay/falls";
import { sampleReplay } from "../src/shared/replay/interpolate";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings, trackPresets, type TrackPreset } from "../src/shared/replay/track";

const catalog = getBaseRacerSeedRows();
const iso = (ms: number) => new Date(ms).toISOString();
function lineup(count: number, preset: TrackPreset) {
  const entries = catalog.slice(0, count).map(({ id, ...row }, laneIndex) =>
    ({ ...row, laneIndex, racerId: id, propId: id, userBetPool: 0 }));
  const race = {
    raceId: "one", roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 1, status: "BETTING", sequence: 1, serverTime: iso(0),
    bettingEndsAt: iso(60_000), bettingOpen: true, totalBetPool: 0, track: getTrackSettings(preset), entries,
  } satisfies ArenaRace;
  const racers = entries.map(({ colliderData }) => ({
    bottom: Math.min(...colliderData.points.filter((_, i) => i % 3 === 1)),
  }));
  return { race, racers };
}

test("1.6m 자유낙하 시간과 반동 높이 비 e², 최대 탄성에서도 정지", () => {
  const contact = Math.sqrt(3.2 / 9.81);
  for (const { restitution: e } of catalog) {
    assert.equal(dropHeight(0, e), 1.6);
    assert.ok(Math.abs(dropHeight(contact / 2, e) - 1.2) < 1e-10);
    assert.equal(dropHeight(contact, e), 0);
    assert.ok(Math.abs(dropHeight(contact * (1 + e), e) / 1.6 - e ** 2) < 1e-10);
    assert.ok(dropHeight(contact * (1 + 2 * e), e) < 1e-10);
    assert.equal(dropHeight(4.3, e), 0);
  }
});

test("모든 트랙의 8~10명은 수직으로 떨어지고 바닥·레일 안에 안착한다", () => {
  for (const preset of trackPresets) for (const count of [8, 9, 10]) {
    const { race, racers } = lineup(count, preset);
    const enter = createEntrance(racers, race);
    const rest = createEntrance(racers, race)(0, null, undefined, true);
    assert.equal(rest.approach, 0);
    const slope = MathUtils.degToRad(race.track.startInclineDegrees);
    const normal = new Vector3(0, Math.cos(slope), -Math.sin(slope));
    const forward = new Vector3(0, Math.sin(slope), Math.cos(slope));
    for (const ms of [0, 240, 570, 571, 572, 780, 960, 1400, 2100, 3400, 4300, 30_000]) {
      const { poses, approach } = enter(ms, null, undefined, false);
      if (!ms) assert.equal(approach, 1);
      if (ms >= 4300) assert.deepEqual(poses, rest.poses);
      poses.forEach(({ position, rotation }, i) => {
        assert.equal(position.x, rest.poses[i].position.x);
        assert.equal(position.z, rest.poses[i].position.z);
        const points = race.entries[i].colliderData.points;
        let clearance = Infinity;
        for (let j = 0; j < points.length; j += 3) {
          const p = new Vector3().fromArray(points, j).applyQuaternion(rotation).add(position);
          assert.ok(Math.abs(p.x) < race.track.widthMeters / 2);
          assert.ok(Math.abs(p.dot(forward)) < race.track.lengthMeters / 2);
          clearance = Math.min(clearance, p.dot(normal));
        }
        assert.ok(clearance >= -1e-9);
        if (ms >= 4300) assert.ok(clearance < 1e-9);
      });
    }
  }
});

test("중도 합류·시계 보정·동작 줄이기 전환으로 낙하와 정면 이동을 다시 시작하지 않는다", () => {
  const { race, racers } = lineup(9, "STANDARD");
  const enter = createEntrance(racers, race);
  enter(0, null, undefined, false);
  const midway = enter(350, null, undefined, false);
  assert.deepEqual(createEntrance(racers, race)(350, null, undefined, false), midway);
  assert.deepEqual(enter(300, null, undefined, false), midway);
  const rest = enter(410, null, undefined, true);
  assert.deepEqual(enter(420, null, undefined, false), rest);
  assert.deepEqual(createEntrance(racers, race)(33_000, null, undefined, false), rest);
});

function samePose(actual: ArenaFrame["poses"], expected: ArenaFrame["poses"]) {
  actual.forEach(({ position, rotation }, i) => {
    assert.ok(position.distanceTo(expected[i].position) <= 0.001);
    assert.ok(rotation.angleTo(expected[i].rotation) <= MathUtils.degToRad(0.1));
  });
}

test("고정 서버 리플레이의 출발 경계와 순위·기록·충돌·탈락은 입장 여부에 무관하다", async t => {
  const { race, racers } = lineup(10, "BRAWL");
  const result = await simulateRace({ entrants: catalog.slice(0, 10), track: "BRAWL", seed: 43 });
  const gz = encodeReplayGzip(result);
  const replay = await decodeReplayGzip(gz);
  const timing = raceTiming(result.endTick, 2);
  const start = 63_000;
  const snapshot = {
    ...race, status: "RESULT", sequence: 5, bettingOpen: false, raceStartsAt: iso(start),
    raceEndsAt: iso(start + Math.ceil(1000 * timing.viewingDurationSeconds)), timing,
    eliminations: result.eliminations.map(e => ({ ...e, propId: e.racerId })),
    replayUrl: "/one.gz", fallsUrl: "/one.json",
    winnerRacerId: result.rankings[0].racerId, winnerPropId: result.rankings[0].racerId,
    rankings: result.rankings.map(r => ({ ...r, propId: r.racerId,
      eliminatedAtMs: r.eliminatedAtTick === null ? null : Math.round(r.eliminatedAtTick * 1000 / 60) })),
  } satisfies ArenaRace;
  const original = structuredClone(snapshot);
  const reads: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    reads.push((init.method ?? "GET") + " " + url);
    return url === snapshot.replayUrl ? new Response(gz) : Response.json(publicFalls(result));
  });
  const ready = Promise.withResolvers<ArenaPlayback>();
  const player = createArenaPlayback((_, state) => { if (state.status !== "loading") ready.resolve(state); });
  t.after(player.clear);
  player.update({ snapshot, receivedAt: 0, offsetMs: 0, floorMs: -Infinity });
  const state = await ready.promise;
  assert.equal(state.status, "ready");
  const first = sampleReplay(replay, result.eliminations, result.falls, 0).poses;
  for (const reduced of [false, true]) {
    const events = new ArenaEvents();
    const impacts = new ImpactTimeline();
    const enter = createEntrance(racers, race);
    for (const now of [0, 350, 580, 850, 1200, 4300]) {
      const { poses } = enter(now, null, undefined, reduced);
      assert.ok(!events.read({ round: 1, now, startsAt: null, first: !now, entries: race.entries,
        sample: null, winner: null, view: { mode: "front" }, labels: poses.map(() => null) }));
    }
    for (const ms of [-2300, -750, -500, -1e-4, 0, 1000 / 60]) {
      const frame = state.sample(start + ms);
      const { poses, hide } = enter(start + ms, -ms, frame.poses, reduced);
      assert.equal(hide, false);
      if (ms < 0) assert.equal(frame.speed, 0);
      if (ms < -1 && reduced) samePose(poses, first);
      if (ms >= -1 && ms <= 0) samePose(poses, first);
      if (ms > 0) samePose(poses, sampleReplay(replay, result.eliminations, result.falls, 1 / 60).poses);
      if (ms === 0) impacts.read(frame, reduced, false);
    }
    const end = state.sample(start + 71_000);
    assert.deepEqual(enter(start + 71_000, -71_000, end.poses, reduced).poses, end.poses);
    assert.deepEqual(end.eliminations, original.eliminations);
    const collisions = end.collisions.map(c => [c.tick, c.racerId,
      c.target.kind === "racer" ? c.target.racerId : c.target.kind]);
    assert.deepEqual(collisions, result.collisions!.map(([tick, a, b]) =>
      [tick, result.racerIds[a], b < 0 ? ["leftRail", "rightRail", "bumper"][-b - 1] : result.racerIds[b]]));
    assert.equal(impacts.read(end, reduced, false).flatMap(batch => batch.points).length, collisions.length);
    assert.deepEqual(snapshot, original);
  }
  assert.deepEqual(reads, ["GET /one.gz", "GET /one.json"]);
});

test("늦게 시작한 보간도 남은 시간에 위치와 회전을 맞추며 반복 수신으로 되돌리지 않는다", () => {
  const { race, racers } = lineup(8, "STANDARD");
  const enter = createEntrance(racers, race);
  const waiting = enter(62_300, 700, undefined, false).poses;
  const target = waiting.map(({ position, rotation }) => ({
    position: position.clone().addScalar(0.1),
    rotation: rotation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)),
    visible: true,
  }));
  samePose(enter(62_400, 600, target, false).poses, waiting);
  const midway = enter(62_700, 300, target, false).poses;
  assert.deepEqual(enter(62_700, 300, target, false).poses, midway);
  midway.forEach(({ position, rotation }, i) => {
    assert.ok(Math.abs(position.x - waiting[i].position.x - 0.05) < 1e-9);
    assert.ok(Math.abs(rotation.angleTo(target[i].rotation) - Math.PI / 4) < 1e-9);
  });
  samePose(enter(62_999.9999, 0.0001, target, false).poses, target);
  samePose(enter(63_000, 0, target, false).poses, target);
});

test("출발 50ms 전과 500ms 후에 자료가 오면 대기 자세를 숨긴 뒤 현재 자세로 복귀한다", () => {
  const { race, racers } = lineup(8, "STANDARD");
  const current = racers.map((_, i) => ({
    position: new Vector3(0, i, 0), rotation: new Quaternion(0, 1, 0, 0), visible: true,
  }));
  for (const remaining of [50, -500]) {
    const enter = createEntrance(racers, race);
    assert.ok(!enter(62_800, 200, undefined, false).hide);
    assert.ok(enter(62_850, 150, undefined, false).hide);
    assert.ok(enter(63_000 - remaining, remaining, undefined, false).hide);
    const joined = enter(63_000 - remaining, remaining, current, false);
    assert.ok(joined.recovered && !joined.hide);
    assert.equal(joined.poses, current);
    const skipped = createEntrance(racers, race);
    skipped(62_700, 300, undefined, false);
    assert.ok(skipped(63_000 - remaining, remaining, current, false).hide);
    assert.equal(skipped(63_016 - remaining, remaining - 16, current, false).hide, false);
  }
});
