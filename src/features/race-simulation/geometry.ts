import type { RigidBody } from "@dimforge/rapier3d-compat";
import type { Position, RacerPose, Rotation } from "./types.js";

export function isFinitePosition(value: Position | undefined): value is Position {
  return value != null && [value.x, value.y, value.z].every((component) =>
    Number.isFinite(component) && Number.isFinite(Math.fround(component)),
  );
}

export function dot(a: Position, b: Position) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Position, b: Position): Position {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function rotate(point: Position, rotation: Rotation): Position {
  const twiceCross = cross(rotation, point);
  twiceCross.x *= 2;
  twiceCross.y *= 2;
  twiceCross.z *= 2;
  const correction = cross(rotation, twiceCross);
  return {
    x: point.x + rotation.w * twiceCross.x + correction.x,
    y: point.y + rotation.w * twiceCross.y + correction.y,
    z: point.z + rotation.w * twiceCross.z + correction.z,
  };
}

export function trackAxes(inclineDegrees: number) {
  const angle = inclineDegrees * Math.PI / 180;
  const sine = Math.sin(angle);
  const cosine = Math.cos(angle);
  return {
    rotation: { x: -Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    up: { x: 0, y: cosine, z: -sine },
    forward: { x: 0, y: sine, z: cosine },
  };
}

export type TrackAxes = ReturnType<typeof trackAxes>;

export function readPose(body: RigidBody, position = body.translation()): RacerPose {
  const rotation = body.rotation();
  if (!isFinitePosition(position) || !isFinitePosition(rotation) || !Number.isFinite(rotation.w)) {
    throw new Error("Rapier produced a non-finite pose.");
  }
  return {
    position: { x: position.x, y: position.y, z: position.z },
    rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
  };
}
