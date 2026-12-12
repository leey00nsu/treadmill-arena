import RAPIER, { type Collider, type ColliderDesc, type RigidBody, type World } from "@dimforge/rapier3d-compat";
import { isColliderData } from "../../entities/racer/collider.js";
import { dot, isFinitePosition, rotate, type TrackAxes } from "./geometry.js";
import { DROP_BELOW_TRACK_METERS, type TrackSettings } from "./track.js";
import type { Position, RacerPose, RaceEntrant, RaceInput, Rotation } from "./types.js";

const START_CLEARANCE_METERS = 0.002;
const START_GAP_METERS = 0.12;
const PLACEMENT_TOLERANCE_METERS = 0.00001;

type PreparedEntrant = {
  entrant: RaceEntrant;
  collider: ColliderDesc;
  points: Float32Array;
};

export type RacingBody = {
  body: RigidBody;
  collider: Collider;
  mass: number;
  friction: number;
  touchingLip: boolean;
  exitPose: RacerPose | null;
};

export function validateRaceInput(input: RaceInput) {
  if (!input || !Array.isArray(input.entrants) || input.entrants.length < 8 || input.entrants.length > 10) {
    throw new Error("A race requires 8–10 entrants.");
  }
  if (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > 0xffffffff) {
    throw new Error("Race seed must be an unsigned 32-bit integer.");
  }

  const ids = new Set<string>();
  for (const entrant of input.entrants as readonly RaceEntrant[]) {
    if (!entrant || typeof entrant.id !== "string" || !entrant.id.trim() || ids.has(entrant.id)) {
      throw new Error("Race entrant IDs must be nonempty and unique.");
    }
    ids.add(entrant.id);

    const { mass, friction, restitution } = entrant;
    if (!Number.isFinite(mass) || !Number.isFinite(Math.fround(mass)) || Math.fround(mass) <= 0
      || !Number.isFinite(friction) || !Number.isFinite(Math.fround(friction)) || friction < 0
      || !Number.isFinite(restitution) || restitution < 0 || restitution > 1) {
      throw new Error(`Invalid physics stats for "${entrant.id}".`);
    }
  }
}

export function prepareEntrant(entrant: RaceEntrant): PreparedEntrant {
  if (!isColliderData(entrant.colliderData)) {
    throw new Error(`Invalid collider for "${entrant.id}".`);
  }
  const points = Float32Array.from(entrant.colliderData.points);
  if (!points.every(Number.isFinite)) {
    throw new Error(`Collider for "${entrant.id}" exceeds Rapier coordinate range.`);
  }
  const collider = RAPIER.ColliderDesc.convexHull(points);
  if (!collider) {
    throw new Error(`Rapier could not build a convex hull for "${entrant.id}".`);
  }
  collider.setMass(entrant.mass).setFriction(entrant.friction).setRestitution(entrant.restitution);
  collider.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
  return { entrant, collider, points };
}

function startRotation(entrant: RaceEntrant, axes: TrackAxes): Rotation {
  const rotation = entrant.start?.rotation;
  if (rotation === undefined) return axes.rotation;

  const components = rotation && [rotation.x, rotation.y, rotation.z, rotation.w];
  if (!components || !components.every(Number.isFinite)) {
    throw new Error(`Invalid start rotation for "${entrant.id}".`);
  }
  const scale = Math.max(...components.map(Math.abs));
  if (scale === 0) {
    throw new Error(`Invalid start rotation for "${entrant.id}".`);
  }

  // 오버플로와 작은 성분의 반올림 손실을 막기 위해 길이를 구하기 전에 크기를 조정한다.
  const [x, y, z, w] = components.map((component) => component / scale);
  const length = Math.hypot(x, y, z, w);
  return { x: x / length, y: y / length, z: z / length, w: w / length };
}

function trackBounds(points: Float32Array, rotation: Rotation, axes: TrackAxes) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minHeight = Infinity;
  let minProgress = Infinity;
  let maxProgress = -Infinity;

  for (let index = 0; index < points.length; index += 3) {
    const point = rotate({ x: points[index], y: points[index + 1], z: points[index + 2] }, rotation);
    const progress = dot(point, axes.forward);
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
    minHeight = Math.min(minHeight, dot(point, axes.up));
    minProgress = Math.min(minProgress, progress);
    maxProgress = Math.max(maxProgress, progress);
  }
  return { minX, maxX, minHeight, minProgress, maxProgress };
}

function defaultPositions(bounds: ReturnType<typeof trackBounds>[], track: TrackSettings, axes: TrackAxes) {
  // 트랙 폭 가운데에 배치하고 축마다 가장 큰 콜라이더를 기준으로 간격을 정한다.
  const cellWidth = Math.max(...bounds.map(({ minX, maxX }) => maxX - minX)) + START_GAP_METERS;
  const cellLength = Math.max(...bounds.map(({ minProgress, maxProgress }) => maxProgress - minProgress))
    + START_GAP_METERS;
  const columns = Math.min(bounds.length, Math.max(1, Math.floor(track.widthMeters / cellWidth)));
  const frontRow = Math.min(track.lengthMeters * 0.28, track.lengthMeters / 2 - cellLength / 2);
  return bounds.map(({ minX, maxX, minHeight, minProgress, maxProgress }, index): Position => {
    const row = Math.floor(index / columns);
    const countInRow = Math.min(bounds.length - row * columns, columns);
    const x = (index % columns - (countInRow - 1) / 2) * cellWidth - (minX + maxX) / 2;
    const progress = frontRow - row * cellLength - (minProgress + maxProgress) / 2;
    const height = -minHeight + START_CLEARANCE_METERS;
    return {
      x,
      y: height * axes.up.y + progress * axes.forward.y,
      z: height * axes.up.z + progress * axes.forward.z,
    };
  });
}

export function createEntrants(
  world: World,
  { entrants, seed }: RaceInput,
  track: TrackSettings,
  axes: TrackAxes,
): RacingBody[] {
  const prepared = entrants.map(prepareEntrant);
  const rotations = entrants.map((entrant) => startRotation(entrant, axes));
  const bounds = prepared.map(({ points }, index) => trackBounds(points, rotations[index], axes));
  const defaults = defaultPositions(bounds, track, axes);
  // 기본 출발은 비스듬히 굴려 넣는다. 직접 지정한 자세는 정지 상태에서 놓는다.
  let state = seed;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  }

  const bodies = prepared.map(({ entrant, collider: desc }, index): RacingBody => {
    const position = entrant.start === undefined ? defaults[index] : entrant.start?.position;
    if (!isFinitePosition(position)) {
      throw new Error(`Invalid start position for "${entrant.id}".`);
    }

    const hull = bounds[index];
    const height = dot(position, axes.up);
    const progress = dot(position, axes.forward);
    const halfWidth = track.widthMeters / 2;
    const halfLength = track.lengthMeters / 2;
    if (Math.abs(position.x) > halfWidth || Math.abs(progress) > halfLength || height < -DROP_BELOW_TRACK_METERS
      || position.x + hull.minX < -halfWidth || position.x + hull.maxX > halfWidth
      || progress + hull.minProgress < -halfLength || progress + hull.maxProgress > halfLength
      || height + hull.minHeight < -PLACEMENT_TOLERANCE_METERS) {
      throw new Error(`Start pose for "${entrant.id}" is outside or penetrates the track.`);
    }

    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setRotation(rotations[index])
      .setCanSleep(false)
      .setCcdEnabled(true));
    if (!entrant.start) {
      const lateral = (random() - 0.5) * 1.8;
      const forward = -0.4 - random() * 1.4;
      body.setLinvel({ x: lateral, y: forward * axes.forward.y, z: forward * axes.forward.z }, true);
      body.setAngvel({ x: 3 + random() * 5, y: random() - 0.5, z: -lateral * 3 }, true);
    }
    const collider = world.createCollider(desc, body);
    const volume = collider.volume();
    if (!Number.isFinite(volume) || volume <= 0 || !Number.isFinite(body.invMass()) || body.invMass() <= 0) {
      throw new Error(`Invalid dynamic hull for "${entrant.id}".`);
    }
    return { body, collider, mass: entrant.mass, friction: entrant.friction, touchingLip: false, exitPose: null };
  });

  for (let index = 0; index < bodies.length; index += 1) {
    for (let other = 0; other < index; other += 1) {
      const contact = bodies[index].collider.contactCollider(bodies[other].collider, 0);
      if (contact && contact.distance < -PLACEMENT_TOLERANCE_METERS) {
        throw new Error(`Start hulls for "${entrants[index].id}" and "${entrants[other].id}" overlap.`);
      }
    }
  }
  return bodies;
}
