import assert from "node:assert/strict";
import { test } from "node:test";
import { OrthographicCamera, Vector3 } from "three";
import { createCameras } from "../src/features/arena-playback/camera";
import { idleMotion, SpectatorMotion } from "../src/features/arena-playback/spectator-motion";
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
  // Front optical axis, in CSS pixels from the top of each viewport.
  for (const [width, height, frontY] of [[851, 503, 123], [311, 352, 73]]) {
    cameras.resize(width / height);
    const follow = cameras.follow(new Vector3(0.2, 0.5, 1));
    const front = cameras.overview([], 10);
    for (const camera of [front, cameras.top, follow]) {
      const depth = 3;
      const ortho = camera instanceof OrthographicCamera;
      const halfHeight = ortho ? (camera.top - camera.bottom) / 2 : depth * Math.tan(camera.fov * Math.PI / 360);
      const halfWidth = ortho ? (camera.right - camera.left) / 2 : halfHeight * camera.aspect;
      const world = (factor: number) => new Vector3(halfWidth * factor, halfHeight * factor, -depth)
        .applyQuaternion(camera.quaternion).add(camera.position);
      const axisY = camera === front ? frontY : height / 2;
      for (const [factor, x, y] of [[0, 0.5, axisY], [-0.5, 0.25, axisY + height / 4]]) {
        const anchor = impactAnchor(world(factor), camera, width, height);
        assert.ok(anchor);
        assert.ok(Math.abs(anchor.x - width * x) <= 2 && Math.abs(anchor.y - y) <= 2);
      }
      assert.equal(impactAnchor(world(2), camera, width, height), null);
    }
  }
});

const occupied = Array.from({ length: 69 }, (_, i) => ({
  key: "seat-" + String(i + 1).padStart(2, "0"), order: i + 1, avatar: "default", title: null,
}));
const live = { status: "RACING", sample: racing.sample, reduced: false, remaining: -2000, occupied, impacts: [] } as const;
const still = { pixels: 0, lean: 0, lift: 0, burst: 0 };

test("69석의 첫 200구간마다 8Hz 행동을 관찰하면 선택 비중은 40·25·15·20% ±3%p다", t => {
  const counts = { bob: 0, lean: 0, hop: 0, rest: 0 };
  const phases = new Set<string>();
  for (const { key } of occupied) {
    const kinds = new Set<string>();
    const phase = [];
    let last = -1;
    for (let at = 0; at < 800000 && last < 199; at += 125) {
      const pose = idleMotion(key, at);
      if (at < 1000) {
        assert.deepEqual(idleMotion(key, at + 124), pose);
        phase.push([pose.pixels, pose.lean, pose.lift]);
      }
      if (pose.kind === "bob") assert.ok([1, 2, 3].includes(pose.pixels));
      if (pose.kind === "hop") assert.ok(pose.lift <= 0.16);
      if (pose.kind === "rest") assert.equal(Math.abs(pose.lean) + pose.lift + pose.pixels, 0);
      if (pose.window === last) continue;
      assert.equal(pose.window, last + 1);
      last = pose.window;
      counts[pose.kind]++;
      kinds.add(pose.kind);
    }
    assert.equal(last, 199);
    assert.equal(kinds.size, 4);
    phases.add(JSON.stringify(phase));
  }
  assert.ok(phases.size > 10);
  t.diagnostic(JSON.stringify(counts));
  for (const [kind, target] of Object.entries({ bob: 40, lean: 25, hop: 15, rest: 20 })) {
    assert.ok(Math.abs(counts[kind as keyof typeof counts] / (occupied.length * 2) - target) <= 3);
  }
});

test("출발 3초 전부터 빠르게 들썩이고 전체가 차례로 한 번 뛰며 복귀와 되감기에는 반복하지 않는다", () => {
  const crowd = new SpectatorMotion();
  const draw = (at: number) => {
    crowd.update({ ...live, at, remaining: 4000 - at, status: at < 4000 ? "LOCKED" : "RACING" });
    return occupied.map(m => crowd.pose(m.key));
  };
  assert.ok(draw(999).some(p => !p.pixels));
  const beats = [1000, 1125, 1250, 1375, 1500].map(at => draw(at).map(p => p.pixels));
  assert.deepEqual(beats[0], beats[4]);
  for (const i of occupied.keys()) assert.deepEqual([...new Set(beats.map(b => b[i]))].sort(), [1, 2, 3]);
  assert.ok(draw(3999).every(p => p.pixels > 0));
  assert.ok(draw(4000).every(p => !p.pixels && !p.lift));
  const peaks = [4250, 4375, 4500].map(at => draw(at).flatMap((p, i) => p.lift === 0.32 ? [i] : []));
  assert.ok(peaks.every(group => group.length > 0));
  assert.equal(peaks.flat().length, 69);
  assert.equal(new Set(peaks.flat()).size, 69);
  assert.ok(draw(4750).every(p => p.lift <= 0.16));
  draw(3999);
  assert.ok(draw(4250).every(p => p.lift <= 0.16));
  const joined = new SpectatorMotion();
  joined.update({ ...live, at: 4250, remaining: -250 });
  assert.ok(occupied.every(m => joined.pose(m.key).lift <= 0.16));
});

test("같은 위치의 약한 충격은 무반응이고 강한 충격은 가까운 왼쪽 좌석 일부만 반응한다", () => {
  for (const strength of [149, 349, 350, 600]) {
    const timeline = new ImpactTimeline();
    const crowd = new SpectatorMotion();
    const rows = [hit(120, strength, 2.4)];
    for (const [at, tick] of [[0, 119], [100, 120], [475, 121]]) {
      crowd.update({ ...live, at, impacts: timeline.read(sample(tick, rows), false, false) });
    }
    const reacting = occupied.flatMap(({ key }, i) => crowd.pose(key).lift > 0.16 ? [i] : []);
    if (strength < 350) assert.deepEqual(reacting, []);
    else {
      // World +X is screen left. In the inner bank, indices 35 and 37 flank Z=1.
      assert.ok(reacting.includes(35) && reacting.includes(37));
      assert.ok(reacting.length <= 6 && reacting.every(i => i >= 33 && i % 2 === 1));
    }
    crowd.update({ ...live, at: 900, impacts: timeline.read(sample(120, rows), false, false) });
    assert.ok(occupied.every(m => crowd.pose(m.key).lift <= 0.16));
  }
});

test("탈락은 매번 다른 일부가 반응하고 결과와 마지막 착지가 모두 확인되면 전체가 세 번 뛴다", () => {
  const crowd = new SpectatorMotion();
  crowd.update({ ...live, at: 0 });
  const out = (at: number, count: number) => {
    const sample = { complete: false, eliminations: pair.slice(0, count).map((e, i) => ({ ...e, tick: 5200 + i * 200 })) };
    crowd.update({ ...live, at, sample });
    crowd.update({ ...live, at: at + 375, sample });
    return occupied.filter(m => crowd.pose(m.key).lift > 0.16);
  };
  const first = out(100, 1);
  const second = out(1100, 2);
  assert.ok(first.length && first.length < 69 && second.length && second.length < 69);
  assert.notDeepEqual(first, second);
  assert.deepEqual(out(2100, 1), []);
  assert.deepEqual(out(3100, 2), []);
  const won = { ...live, status: "RESULT", sample: result.sample } as const;
  crowd.update({ ...won, at: 4000, sample: falling.sample });
  crowd.update({ ...won, at: 4375, sample: falling.sample });
  assert.ok(occupied.every(m => crowd.pose(m.key).lift <= 0.16));
  const peaks = occupied.map(() => 0);
  for (let at = 5000; at <= 7000; at += 125) {
    crowd.update({ ...won, at });
    occupied.forEach(({ key }, i) => {
      if (crowd.pose(key).lift === 0.38) peaks[i]++;
    });
  }
  assert.deepEqual(peaks, Array(69).fill(3));
  assert.ok(occupied.every(m => crowd.pose(m.key).lift <= 0.16));
  const resumed = new SpectatorMotion();
  resumed.update({ ...won, at: 5200 });
  resumed.update({ ...won, at: 5575 });
  assert.ok(occupied.every(m => resumed.pose(m.key).lift <= 0.16));
});

test("취소와 동작 줄이기는 진행 중인 반응까지 정지하고 지나간 탈락과 우승을 소비한다", () => {
  const crowd = new SpectatorMotion();
  crowd.update({ ...live, at: 0, remaining: 10 });
  crowd.update({ ...live, at: 10, remaining: 0 });
  crowd.update({ ...live, at: 385 });
  assert.ok(occupied.every(m => crowd.pose(m.key).lift > 0.16));
  crowd.update({ ...live, at: 386, reduced: true, sample: falling.sample });
  for (const m of occupied) assert.deepEqual(crowd.pose(m.key), still);
  crowd.update({ ...live, at: 400, sample: falling.sample });
  assert.ok(occupied.every(m => crowd.pose(m.key).lift <= 0.16));
  const won = { ...live, status: "RESULT", sample: result.sample } as const;
  crowd.update({ ...won, at: 500, reduced: true });
  crowd.update({ ...won, at: 875 });
  assert.ok(occupied.every(m => crowd.pose(m.key).lift <= 0.16));
  const cancelled = new SpectatorMotion();
  cancelled.update({ ...live, at: 0 });
  for (const at of [500, 875, 1500]) {
    cancelled.update({ ...won, at, status: "CANCELLED" });
    for (const m of occupied) assert.deepEqual(cancelled.pose(m.key), still);
  }
});

test("전원 착지 후 KO를 지우고 반환을 확인한 같은 계정만 동전음을 한 번 듣는다", () => {
  const out = { ...falling, now: 74_000, sample: { ...falling.sample, complete: true,
    allOut: { kind: "allOut", at: 74_000 } as const } };
  const refund = { ...out, now: 76_400, sample: { ...out.sample, allOut: { kind: "refund", at: 76_400 } as const } };
  const pending = { scope: "owner", amount: null };
  const confirmed = { scope: "owner", amount: 15 };
  const events = new ArenaEvents();
  events.read(racing);
  assert.equal(events.read(falling)?.frame.kind, "knockout");
  assert.equal(events.resultSound(falling.sample, falling.now, pending), undefined);
  assert.equal(events.read(out), null);
  assert.equal(events.resultSound(out.sample, out.now, pending), "all-out");
  assert.equal(events.resultSound(out.sample, out.now + 1, confirmed), undefined);
  events.read(refund);
  assert.equal(events.resultSound(refund.sample, refund.now), undefined);
  assert.equal(events.resultSound(refund.sample, refund.now, pending), undefined);
  assert.equal(events.resultSound(refund.sample, refund.now, { ...confirmed, scope: "other" }), undefined);
  assert.equal(events.resultSound(refund.sample, refund.now + 2000, confirmed), "refund-coin");
  assert.equal(events.resultSound(refund.sample, refund.now + 2010, confirmed), undefined);
  const join = new ArenaEvents();
  join.read(out);
  assert.equal(join.resultSound(out.sample, out.now, confirmed), undefined);
  join.read(refund);
  assert.equal(join.resultSound(refund.sample, refund.now, confirmed), undefined);
  const reconnect = new ArenaEvents();
  reconnect.read(out);
  reconnect.resultSound(out.sample, out.now, pending);
  reconnect.read({ ...refund, first: true });
  assert.equal(reconnect.resultSound(refund.sample, refund.now, confirmed), undefined);
});

test("시계가 건너뛴 숫자는 되감아도 재생하지 않고 첫 탈락은 GO 뒤에 표시한다", () => {
  const events = new ArenaEvents();
  assert.equal(events.read({ ...racing, now: -500 }), null);
  assert.equal(events.read({ ...racing, now: 0 })?.sound, 3);
  assert.equal(events.read({ ...racing, now: 2001 })?.sound, 1);
  for (const now of [10, 1000, 2000]) assert.equal(events.read({ ...racing, now })?.sound, undefined);
  assert.equal(events.read({ ...falling, now: 3020 })?.sound, "GO!");
  assert.equal(events.read({ ...falling, now: 3100 }), undefined);
  assert.equal(events.read({ ...falling, now: 3850 })?.sound, "eliminated");
  assert.equal(events.read({ ...falling, now: 3900 }), undefined);
});

test("출발 경계를 넘긴 리플레이 복구와 실제 복귀를 구분한다", () => {
  for (const replayOnly of [true, false]) {
    const events = new ArenaEvents();
    const previous = { ...start, startsAt: 3500, now: 3488 };
    assert.equal(events.read(previous)?.sound, 1);
    const next = { ...previous, sample: racing.sample, now: 3505, first: true, replayOnly };
    assert.equal(events.read(next)?.sound, replayOnly ? "GO!" : undefined);
    assert.equal(events.read({ ...next, now: 3522, first: false })?.sound, undefined);
    assert.equal(new ArenaEvents().read(next)?.sound, undefined);
  }
});

test("게시 전에는 3만 표시하고 늦게 확인한 숫자는 건너뛴다", () => {
  for (const receivedAt of [1000, 1001]) {
    const events = new ArenaEvents();
    const pending = { ...start, startsAt: null, pendingThreeAt: 0, receivedAt: -1000 };
    assert.equal(events.read({ ...pending, now: -1 }), null);
    assert.equal(events.read({ ...pending, now: 0 })?.sound, 3);
    assert.equal(events.read({ ...pending, now: 500 }), undefined);
    assert.equal(events.read({ ...pending, now: 1000 }), null);
    const confirmed = { ...start, receivedAt };
    assert.equal(events.read({ ...confirmed, now: receivedAt })?.sound, receivedAt === 1000 ? 2 : undefined);
    assert.equal(events.read({ ...confirmed, now: 2000 })?.sound, 1);
    assert.equal(events.read({ ...confirmed, now: 3000 })?.sound, "GO!");
  }
});

test("3을 이미 받은 창은 다음 프레임 직전 공개가 확정돼도 구호를 놓치지 않는다", () => {
  const events = new ArenaEvents();
  events.read({ ...start, startsAt: null, pendingThreeAt: 0, receivedAt: -1000, now: -5 });
  assert.equal(events.read({ ...start, receivedAt: 1, now: 5 })?.sound, 3);
  assert.equal(events.read({ ...start, receivedAt: 1001, now: 1005 })?.sound, 2);
});
