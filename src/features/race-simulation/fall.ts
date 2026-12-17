import RAPIER, { type Collider, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { GRAVITY_METERS_PER_SECOND_SQUARED, TRACK_THICKNESS_METERS } from "./belt.js";
import { prepareEntrant } from "./entrants.js";
import { dot, isFinitePosition, readPose, trackAxes } from "./geometry.js";
import {
  FALL_TICK_CAP, FLOOR_Y_METERS, FRAME_INTERVAL_TICKS, PHYSICS_TICKS_PER_SECOND,
  RAIL_HEIGHT_METERS, type TrackSettings,
} from "./track.js";
import type { Position, RacerFall, RaceEntrant } from "./types.js";

const DT = 1 / PHYSICS_TICKS_PER_SECOND;

export function readMotion(body: RigidBody, position = body.translation()) {
  const linear = body.linvel();
  const angular = body.angvel();
  if (!isFinitePosition(linear) || !isFinitePosition(angular)) throw new Error("Non-finite fall velocity.");
  return { pose: readPose(body, position), linear: { ...linear }, angular: { ...angular } };
}

type Motion = ReturnType<typeof readMotion>;
export type ExitState = Motion & { entrant: RaceEntrant; startTick: number; unsupported?: boolean };

function exitPlanes(position: Position, track: TrackSettings, forward: Position) {
  const planes = [];
  for (const [axis, limit] of [
    [{ x: 1, y: 0, z: 0 }, track.widthMeters / 2],
    [forward, track.lengthMeters / 2],
  ] as const) {
    const distance = dot(position, axis);
    if (Math.abs(distance) <= limit) continue;
    const sign = Math.sign(distance);
    const normal = { x: sign * axis.x, y: sign * axis.y, z: sign * axis.z };
    planes.push({ normal, clearance: (point: Position) => dot(point, normal) - limit });
  }
  return planes;
}

// 잘못된 접촉을 버린 뒤 같은 출발 상태로 재계산한다. 재생 표본에는 물리 스텝의 결과만 쓴다.
function retryStep(world: World, body: RigidBody, from: Motion, dt = DT) {
  body.setTranslation(from.pose.position, true);
  body.setRotation(from.pose.rotation, true);
  body.setLinvel(from.linear, true);
  body.setAngvel(from.angular, true);
  world.timestep = dt;
  world.step();
  return readMotion(body);
}

function stepWithoutSupport(world: World, body: RigidBody, from: Motion, planes: ReturnType<typeof exitPlanes>) {
  const linear = { ...from.linear };
  let trial = from;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const { normal, clearance } of planes) {
      // 원점과 질량 중심이 다른 형상은 회전만으로도 이탈면을 넘을 수 있다.
      // 재시도에서도 침범한 경우에만 그 거리만큼 법선 속도를 더 보정한다.
      const inward = Math.max(0, -dot(linear, normal),
        attempt === 0 ? 0 : (0.00001 - clearance(trial.pose.position)) / DT);
      linear.x += inward * normal.x;
      linear.y += inward * normal.y;
      linear.z += inward * normal.z;
    }
    trial = retryStep(world, body, { ...from, linear });
    if (planes.every(({ clearance }) => clearance(trial.pose.position) > 0)) return trial;
  }
  throw new Error("Fall crossed back onto the track.");
}

// 마지막 한 틱 안에서 처음 바닥을 누른 순간을 찾는다. 빠른 물체가 바닥에 파묻히지 않게 한다.
function firstContact(world: World, body: RigidBody, floor: Collider, hull: Collider, from: Motion, hit: Motion) {
  let low = 0;
  let high = DT;
  for (let i = 0; i < 8; i++) {
    const dt = (low + high) / 2;
    const trial = retryStep(world, body, from, dt);
    if (floor.contactCollider(hull, 0)) {
      high = dt;
      hit = trial;
    } else {
      low = dt;
    }
  }
  return hit.pose;
}

// 이탈자마다 별도 세계를 사용한다. 움직이는 벨트나 반동판의 추진력은 더 이상 없다.
export function simulateFall(exit: ExitState, track: TrackSettings): RacerFall {
  const { entrant, startTick, pose, linear, angular } = exit;
  const { position, rotation } = pose;
  const axes = trackAxes(track.startInclineDegrees);
  const planes = exitPlanes(position, track, axes.forward);
  const world = new RAPIER.World({ x: 0, y: -GRAVITY_METERS_PER_SECOND_SQUARED, z: 0 });
  try {
    world.timestep = DT;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z).setRotation(rotation)
      .setLinvel(linear.x, linear.y, linear.z).setAngvel(angular)
      .setCanSleep(false).setCcdEnabled(true));
    const hull = world.createCollider(prepareEntrant(entrant).collider, body);
    const floor = world.createCollider(new RAPIER.ColliderDesc(new RAPIER.HalfSpace({ x: 0, y: 1, z: 0 }))
      .setTranslation(0, FLOOR_Y_METERS, 0).setSensor(true));

    // 둥근 가장자리를 돌아 나가는 동안에만 지지를 받는다. 측면은 난간 높이에서 시작한다.
    const radius = 0.12;
    const top = Math.abs(position.x) > track.widthMeters / 2 ? RAIL_HEIGHT_METERS : 0;
    const center = top - TRACK_THICKNESS_METERS / 2;
    const edge = world.createCollider(RAPIER.ColliderDesc.roundCuboid(
      track.widthMeters / 2 - radius, TRACK_THICKNESS_METERS / 2 - radius,
      track.lengthMeters / 2 - radius, radius,
    ).setRotation(axes.rotation).setTranslation(0, center * axes.up.y, center * axes.up.z)
      .setFriction(track.beltFriction));
    let supported = !exit.unsupported;
    if (!supported) world.removeCollider(edge, false);
    let previous = { pose, linear, angular };
    const samples = [{ tick: 0, ...pose }];
    for (let tick = 1; tick <= FALL_TICK_CAP; tick++) {
      world.step();
      let next = readMotion(body);
      // 접촉으로 되밀리거나 모서리에서 멎으면 직전 상태부터 지지 없이 한 틱을 다시 푼다.
      const stalled = supported && planes.some(({ normal, clearance }) =>
        dot(next.linear, normal) < 0 ||
        clearance(next.pose.position) - clearance(previous.pose.position) < 0.02 * DT)
        && edge.contactCollider(hull, 0.003) !== null;
      if (stalled || planes.some(({ clearance }) => clearance(next.pose.position) <= 0)) {
        if (supported) {
          world.removeCollider(edge, false);
          supported = false;
        }
        next = stepWithoutSupport(world, body, previous, planes);
      }
      if (floor.contactCollider(hull, 0)) {
        samples.push({ tick, ...firstContact(world, body, floor, hull, previous, next) });
        return { racerId: entrant.id, startTick, samples };
      }
      if (tick % FRAME_INTERVAL_TICKS === 0) samples.push({ tick, ...next.pose });
      previous = next;
    }
    throw new Error(`Fall did not reach the floor within ${FALL_TICK_CAP} ticks.`);
  } finally {
    world.free();
  }
}
