import assert from "node:assert/strict";
import { test } from "node:test";
import { OrthographicCamera, Vector3 } from "three";
import { createCameras } from "../src/features/arena-playback/camera";
import { impactAnchor } from "../src/features/arena-playback/impacts";
import type { Collision } from "../src/shared/replay/collisions";
import { getTrackSettings } from "../src/shared/replay/track";
import { ArenaEvents, ImpactTimeline } from "../src/features/arena-playback/events";

const entrants = [{ racerId: "a", name: "콜라 캔" }, { racerId: "b", name: "수박" }];
const pair = entrants.map(({ racerId }) => ({ racerId, tick: 5400, lastValidProgressMeters: 0 }));
const start = {
  entries: entrants, round: 42, now: 2300, startsAt: 3000, winner: null, first: false,
  sample: null, labels: [], view: { mode: "front" } as const,
};
const racing = { ...start, now: 72800, sample: { complete: false, eliminations: [] } };
const falling = {
  ...racing, now: 73000, sample: { complete: false, eliminations: pair },
  labels: [22, 75].map(x => ({ x, y: 40, left: x - 2, right: x + 2, bottom: 50 })),
};
const result = {
  ...falling, winner: "b", now: 74160, view: { mode: "winner", lane: 1 } as const,
  sample: { complete: true, eliminations: pair },
};

test("예약 직전 합류와 복귀는 지난 출발음 없이 남은 신호만 한 번 재생한다", () => {
  const events = new ArenaEvents();
  assert.equal(events.read({ ...start, startsAt: null }), null);
  assert.equal(events.read(start)?.sound, 1);
  assert.equal(events.read(start), undefined);
  assert.equal(events.read({ ...start, first: true }), null);
  assert.equal(events.read({ ...start, now: 3000 })?.sound, "GO!");
  assert.equal(events.read({ ...start, now: 3050 }), undefined);
  assert.equal(events.read({ ...start, now: 3850 }), null);
  assert.equal(new ArenaEvents().read({ ...start, now: 3001 }), null);
  assert.equal(events.read({ ...start, round: 43, now: 0 })?.sound, 3);
  assert.equal(events.read({ ...start, round: 43, now: 1000 })?.sound, 2);
  assert.equal(events.read({ ...start, round: 43 })?.sound, 1);
});

test("한 틱의 두 탈락은 이름과 위치를 한 번에 전달하고 새 라운드에 초기화한다", () => {
  const events = new ArenaEvents();
  events.read(racing);
  const ko = events.read(falling);
  assert.equal(ko?.frame.kind, "knockout");
  assert.deepEqual(ko.frame.players.map(p => [p.name, p.x]), [["콜라 캔", 22], ["수박", 75]]);
  assert.equal(events.read(falling), undefined);
  assert.equal(events.read({ ...falling, first: true }), null);
  events.read({ ...racing, round: 43 });
  assert.equal(events.read({ ...falling, round: 43 })?.frame.kind, "knockout");
  assert.equal(events.read({ ...falling, round: 43, now: 75100 }), null);
});

test("공식 결과가 먼저 와도 마지막 착지와 정면 복귀 뒤 우승을 한 번만 연출한다", () => {
  const events = new ArenaEvents();
  events.read(racing);
  events.read(falling);
  assert.equal(events.read({ ...falling, now: 73250, winner: "b" }), undefined);
  assert.equal(events.read({ ...result, now: 73500, sample: falling.sample }), undefined);
  assert.equal(events.read({ ...result, now: 74150, view: start.view }), undefined);
  const won = events.read(result);
  assert.equal(won?.sound, "winner");
  assert.deepEqual(won?.frame, { kind: "winner", name: "수박" });
  assert.equal(events.read(result), undefined);
  assert.equal(events.read({ ...result, first: true })?.quiet, true);
});

test("결과 지연과 중간 입장에서는 순위를 추측하거나 지난 효과를 반복하지 않는다", () => {
  const events = new ArenaEvents();
  assert.equal(events.read(falling), null);
  assert.equal(events.read({ ...result, winner: null }), undefined);
  assert.equal(events.read(result)?.sound, "winner");
  const joined = new ArenaEvents().read(result);
  assert.equal(joined?.quiet, true);
  assert.equal(joined.sound, undefined);
});

test("대기 장면 뒤 첫 재생 표본에 쌓인 탈락은 생략하고 다음 탈락만 알린다", () => {
  const events = new ArenaEvents();
  events.read({ ...start, startsAt: null });
  const late = { ...racing, sample: { complete: false, eliminations: pair.slice(0, 1) } };
  assert.equal(events.read(late), undefined);
  const ko = events.read(falling);
  assert.equal(ko?.frame.kind, "knockout");
  assert.deepEqual(ko.frame.players.map(p => p.name), ["수박"]);
});

function hit(tick: number, strength100: number, x = 0): Collision {
  return {
    tick, strength100, point: { x, y: 0.5, z: 1 },
    racerId: x > 0 ? "b" : "a", target: { kind: "bumper" },
  };
}

const impacts = [
  hit(3600, 350), hit(3601, 600, -1), hit(3601, 599, 1), hit(3605, 500),
];
const sample = (tick: number, collisions = impacts, roundNumber = 42) =>
  ({ tick, roundNumber, collisions, eliminations: [] });

test("충격 경계마다 해당 지점과 음원을 선택하고 강한 충격만 흔든다", () => {
  const timeline = new ImpactTimeline();
  const rows = [29, 30, 149, 150, 349, 350, 599, 600].map((strength, i) => hit(i + 1, strength));
  timeline.read(sample(0, rows), false, false);
  const batches = timeline.read(sample(8, rows), false, false);
  assert.deepEqual(batches.map(b => [b.tick, b.points[0].level, b.sound, b.shake]), [
    [2, "light", "impact-light", false], [3, "light", "impact-light", false],
    [4, "medium", "impact-medium", false], [5, "medium", "impact-medium", false],
    [6, "heavy", "impact-heavy", true], [7, "heavy", "impact-heavy", true],
    [8, "max", "impact-max", true],
  ]);
});

test("연장 진입과 3배속은 그린 프레임 간격에 관계없이 네 지점과 세 번의 소리·흔들림을 전달한다", () => {
  for (const path of [[3599, 3606], [3599, 3600, 3606], [3599, 3600, 3601, 3602, 3605, 3606]]) {
    const timeline = new ImpactTimeline();
    const batches = path.flatMap(tick => timeline.read(sample(tick), false, false));
    assert.deepEqual(batches.map(b => [b.tick, b.points.map(p => p.point.x), b.sound, b.shake]), [
      [3600, [0], "impact-heavy", true], [3601, [-1, 1], "impact-max", true], [3605, [0], "impact-heavy", true],
    ]);
    for (const tick of [3606, 3600, 3606]) assert.deepEqual(timeline.read(sample(tick), false, false), []);
  }
});

test("첫 입장·복귀와 늦은 외부 목록은 지난 틱을 건너뛰며 새 경기는 독립적으로 재생한다", () => {
  const timeline = new ImpactTimeline();
  assert.deepEqual(timeline.read(sample(3606), false, false), []);
  assert.deepEqual(timeline.read(sample(3600, [], 43), false, false), []);
  assert.deepEqual(timeline.read(sample(3601, impacts, 43), false, false).map(b => b.tick), [3601]);
  const resumed = new ImpactTimeline();
  assert.deepEqual(resumed.read(sample(3605, impacts, 43), false, false), []);
  assert.deepEqual(resumed.read(sample(3606, impacts, 43), false, false), []);
});

test("같은 틱의 KO는 소리와 흔들림만 대체하고 우승 장면에서는 충격을 다시 재생하지 않는다", () => {
  const timeline = new ImpactTimeline();
  timeline.read(sample(3599), false, false);
  const eliminations = [{ ...pair[0], tick: 3601 }];
  const batches = timeline.read({ ...sample(3602), eliminations }, false, false);
  assert.deepEqual(batches.map(b => [b.points.length, b.sound, b.shake]), [
    [1, "impact-heavy", true], [2, null, false],
  ]);
  assert.deepEqual(timeline.read(sample(3606), false, true), []);
  assert.deepEqual(timeline.read(sample(3606), false, false), []);
  const reduced = new ImpactTimeline();
  reduced.read(sample(3599), true, false);
  const quiet = reduced.read(sample(3606), true, false);
  assert.deepEqual(quiet.map(b => b.sound), ["impact-heavy", "impact-max", "impact-heavy"]);
  assert.ok(quiet.every(b => !b.shake));
});

test("정면·탑뷰·추적 충격은 광축과 반폭·반높이 절반의 지점을 CSS 2px 안에 표시한다", () => {
  const cameras = createCameras(getTrackSettings("STANDARD"));
  for (const [width, height] of [[851, 503], [311, 352]]) {
    cameras.resize(width / height);
    const follow = cameras.follow(new Vector3(0.2, 0.5, 1));
    for (const camera of [cameras.overview([], 10), cameras.top, follow]) {
      const depth = 3;
      const ortho = camera instanceof OrthographicCamera;
      const halfHeight = ortho ? (camera.top - camera.bottom) / 2 : depth * Math.tan(camera.fov * Math.PI / 360);
      const halfWidth = ortho ? (camera.right - camera.left) / 2 : halfHeight * camera.aspect;
      const world = (factor: number) => new Vector3(halfWidth * factor, halfHeight * factor, -depth)
        .applyQuaternion(camera.quaternion).add(camera.position);
      for (const [factor, x, y] of [[0, 0.5, 0.5], [0.5, 0.75, 0.25]]) {
        const anchor = impactAnchor(world(factor), camera, width, height);
        assert.ok(anchor);
        assert.ok(Math.abs(anchor.x - width * x) <= 2 && Math.abs(anchor.y - height * y) <= 2);
      }
      assert.equal(impactAnchor(world(2), camera, width, height), null);
    }
  }
});
