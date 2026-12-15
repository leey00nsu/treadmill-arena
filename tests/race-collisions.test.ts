import assert from "node:assert/strict";
import { test } from "node:test";
import RAPIER, { type Collider, type TempContactManifold } from "@dimforge/rapier3d-compat";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { CollisionRecorder, readContact } from "../src/features/race-simulation/collisions";
import { initializeRacePhysics, simulateRace } from "../src/features/race-simulation/simulate-race";
import { getTrackSettings } from "../src/shared/replay/track";
import { decodeCollisions } from "../src/shared/replay/collisions";

const point = { x: 1.0049, y: 2.4951, z: -3.0049 };
const context = { racerIds: ["a", "b"], endTick: 130, falls: [] };

test("물리 121틱의 법선 충격량 합계와 가장 강한 점을 매니폴드 양쪽 순서에서 월드 좌표로 읽는다", async t => {
  await initializeRacePhysics();
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  t.after(() => world.free());
  const a = world.createCollider(RAPIER.ColliderDesc.ball(0.5).setTranslation(1, 2, 3)
    .setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }));
  const b = world.createCollider(RAPIER.ColliderDesc.ball(0.5).setTranslation(1, 3, 3));
  const localA = (i: number) => ({ x: i === 1 ? 0.5 : 0, y: 0, z: 0 });
  const localB = () => ({ x: 0, y: -0.5, z: 0 });
  type Points = Pick<TempContactManifold, "numContacts" | "contactDist" | "contactImpulse"
    | "localContactPoint1" | "localContactPoint2">;
  let reversed = false;
  t.mock.method(world, "contactPair", (first: Collider, second: Collider,
    visit: (m: Points, flipped: boolean) => void) => {
    const manifold = {
      numContacts: () => 3, contactDist: () => 0,
      contactImpulse: (i: number) => [0.5, 1, -2][i],
      localContactPoint1: reversed ? localB : localA,
      localContactPoint2: reversed ? localA : localB,
    };
    visit(manifold, reversed !== (first === b));
  });
  for (reversed of [false, true]) {
    for (const [first, second] of [[a, b], [b, a]]) {
      const hit = readContact(world, first, second);
      assert.ok(hit?.point);
      assert.equal(hit.impulse, 1.5);
      for (const axis of ["x", "y", "z"] as const) {
        assert.ok(Math.abs(hit.point[axis] - { x: 1, y: 2.5, z: 3 }[axis]) <= 0.0001);
      }
      const recorder = new CollisionRecorder([2, 2]);
      recorder.record(121, 0, 1, hit);
      assert.deepEqual(recorder.finish(), [[121, 0, 1, 100, 250, 300, 150]]);
    }
  }
});

test("첫 세 틱의 이른 최대값, 무충격 지속 접촉, 1틱 분리 후 재충돌, 동시 충돌과 종료를 구분한다", () => {
  const recorder = new CollisionRecorder([2, 2]);
  for (let tick = 120; tick <= 126; tick++) {
    const impulse = [0.2, 1.5, 1.5, 0, 7, null, 0.3][tick - 120];
    if (impulse !== null) recorder.record(tick, 0, 1, { point: impulse ? point : null, impulse });
    if (tick === 121) {
      recorder.record(tick, 1, -2, { impulse: 7, point });
      recorder.record(tick, 0, -1, { impulse: 3, point });
      recorder.record(tick, 0, -2, { impulse: 0.58, point });
    }
    if (tick === 126) recorder.record(tick, 0, -3, { impulse: 12, point });
    recorder.endTick(tick, [1, tick === 126 ? null : 2]);
  }
  const rows = recorder.finish();
  assert.deepEqual(rows, [
    [121, 0, -1, 100, 250, -300, 150],
    [121, 0, 1, 100, 250, -300, 150],
    [121, 1, -2, 100, 250, -300, 350],
    [126, 0, -3, 100, 250, -300, 600],
    [126, 0, 1, 100, 250, -300, 30],
  ]);
  const decoded = decodeCollisions(rows, context);
  assert.deepEqual(decoded.map(c => c.target.kind), ["leftRail", "racer", "rightRail", "bumper", "racer"]);
  for (const axis of ["x", "y", "z"] as const) {
    assert.ok(Math.abs(decoded[0].point[axis] - point[axis]) <= 0.005);
  }
});

test("실제 경주의 레이서·양쪽 레일·범퍼 충격을 표본 사이에도 남기며 벨트는 제외한다", async () => {
  // 조정 전에 기록한 충격량을 이전 스탯과 신형 충돌체 조합으로 대조한다.
  const old = getBaseRacerSeedRows("base");
  const entrants = getBaseRacerSeedRows().slice(0, 8).map(({ colliderData }, i) => ({ ...old[i], colliderData }));
  const input = { track: "STANDARD", trackConfig: getTrackSettings("STANDARD", "legacy"), seed: 42, entrants } as const;
  const result = await simulateRace(input);
  const rows = result.collisions!;
  assert.deepEqual(rows, (await simulateRace(input)).collisions);
  assert.deepEqual(rows[0], [18, 3, 4, 80, 32, 201, 164]);
  assert.deepEqual(rows.find(([tick, , target]) => target >= 0 && tick % 3 !== 0), [20, 2, 3, 18, 51, 199, 62]);
  assert.deepEqual(rows.find(row => row[2] === -1), [636, 0, -1, -249, 9, -218, 170]);
  assert.deepEqual(rows.find(row => row[2] === -2), [677, 5, -2, 250, 16, 103, 108]);
  assert.deepEqual(rows.find(row => row[2] === -3), [220, 4, -3, 209, 2, -452, 559]);
  assert.equal(decodeCollisions(rows, result).length, rows.length);
});
