import type { Collider } from "@dimforge/rapier3d-compat";
import type { RacingBody } from "./entrants.js";
import { cross, dot, type TrackAxes } from "./geometry";

export const GRAVITY_METERS_PER_SECOND_SQUARED = 9.81;
export const TRACK_THICKNESS_METERS = 0.25;

export function driveBelt(
  { body, collider, mass, friction }: RacingBody,
  surface: Collider,
  axes: TrackAxes,
  beltSpeed: number,
  beltFriction: number,
  dt: number,
) {
  if (friction === 0 || beltFriction === 0) return;
  const contact = surface.contactCollider(collider, 0);
  // 옆면·바닥면 접촉과 Rapier가 예측한 미래 접촉에는 구동력을 주지 않는다.
  if (!contact || contact.distance > 0 || dot(contact.normal1, axes.up) < 0.9) return;

  const velocity = body.velocityAtPoint(contact.point2);
  const alongBelt = -beltSpeed - dot(velocity, axes.forward);
  const acrossBelt = -velocity.x;
  const slipSpeed = Math.hypot(alongBelt, acrossBelt);
  if (slipSpeed < 1e-6) return;

  const direction = {
    x: acrossBelt / slipSpeed,
    y: alongBelt / slipSpeed * axes.forward.y,
    z: alongBelt / slipSpeed * axes.forward.z,
  };

  // 토크를 고려해 접촉점의 미끄러짐을 보정할 충격량을 계산한다.
  const center = body.worldCom();
  const arm = {
    x: contact.point2.x - center.x,
    y: contact.point2.y - center.y,
    z: contact.point2.z - center.z,
  };
  const torque = cross(arm, direction);
  const inertia = body.effectiveWorldInvInertia();
  const angularResponse = {
    x: inertia.m11 * torque.x + inertia.m12 * torque.y + inertia.m13 * torque.z,
    y: inertia.m21 * torque.x + inertia.m22 * torque.y + inertia.m23 * torque.z,
    z: inertia.m31 * torque.x + inertia.m32 * torque.y + inertia.m33 * torque.z,
  };
  const inverseContactMass = body.invMass() + dot(torque, angularResponse);
  const maxImpulse = Math.min(friction, beltFriction) * mass
    * GRAVITY_METERS_PER_SECOND_SQUARED * axes.up.y * dt;
  const impulse = Math.min(slipSpeed / inverseContactMass, maxImpulse);
  body.applyImpulseAtPoint({
    x: impulse * direction.x,
    y: impulse * direction.y,
    z: impulse * direction.z,
  }, contact.point2, true);
}

// 벨트 끝의 스프링은 실제로 눌리는 순간에만 한 번 튕긴다. 윗면을 스치거나
// 빠르게 밀려오는 레이서는 그대로 경계를 넘을 수 있다. 정면 반동의 목표 속도는
// 4.5m/s이고 한 번에 바꿀 수 있는 진행축 속도는 최대 7m/s다.
export function reboundAtLip(entrant: RacingBody, lip: Collider, axes: TrackAxes, strength: number) {
  if (strength === 0) return;
  const { body, collider, mass, touchingLip } = entrant;
  const contact = lip.contactCollider(collider, 0);
  entrant.touchingLip = contact !== null;
  if (!contact || touchingLip) return;
  const impact = -dot(body.linvel(), axes.forward);
  const alignment = dot(contact.normal1, axes.forward);
  if (impact <= 0 || alignment < 0.5) return;
  const impulse = mass * Math.min(impact + 4.5, 7) * alignment * strength;
  const lift = 0.34;
  const applied = {
    x: 0,
    y: impulse * (axes.forward.y + axes.up.y * lift),
    z: impulse * (axes.forward.z + axes.up.z * lift),
  };
  body.applyImpulse(applied, true);
  return { impulse: Math.hypot(applied.x, applied.y, applied.z), point: contact.point2 };
}
