import RAPIER, { type World } from "@dimforge/rapier3d-compat";
import { reboundAtLip, driveBelt, GRAVITY_METERS_PER_SECOND_SQUARED, TRACK_THICKNESS_METERS } from "./belt.js";
import { overtimeRate, resolveTrackSettings, springStrengthAtTick } from "../../shared/replay/track";
import { BUMPER, LEFT_RAIL, RIGHT_RAIL } from "../../shared/replay/collisions.js";
import { CollisionRecorder, recordContacts } from "./collisions.js";
import { createEntrants, validateRaceInput } from "./entrants.js";
import { readMotion, simulateFall, type ExitState } from "./fall.js";
import { dot, readPose, isFinitePosition, trackAxes } from "./geometry.js";
import { RaceStandings } from "./standings.js";
import {
  DROP_BELOW_TRACK_METERS,
  FRAME_INTERVAL_TICKS,
  getTrackSettings,
  LIP_DEPTH_METERS,
  LIP_HEIGHT_METERS,
  RAIL_HEIGHT_METERS,
  RAIL_WIDTH_METERS,
  PHYSICS_TICKS_PER_SECOND,
  raceTiming,
  tickCap,
  trackHudAtTick,
  type TrackSettings,
} from "./track.js";
import type { Position, RaceFrame, RaceInput, RaceSimulationResult } from "./types.js";

export type { RaceEntrant, RaceInput, RaceSimulationResult } from "./types.js";

const TIMESTEP = 1 / PHYSICS_TICKS_PER_SECOND;
let initPromise: Promise<void> | undefined;

export async function initializeRacePhysics(): Promise<void> {
  // 초기화 작업을 호출자끼리 공유하고 실패하면 재시도를 허용한다.
  initPromise ??= RAPIER.init().catch((error: unknown) => {
    initPromise = undefined;
    throw error;
  });
  await initPromise;
}

export async function simulateRace(input: RaceInput): Promise<RaceSimulationResult> {
  validateRaceInput(input);
  const track = input.trackConfig === undefined
    ? getTrackSettings(input.track)
    : resolveTrackSettings(input.track, input.trackConfig);
  await initializeRacePhysics();

  const world = new RAPIER.World({ x: 0, y: -GRAVITY_METERS_PER_SECOND_SQUARED, z: 0 });
  try {
    return runRace(world, input, track);
  } finally {
    world.free();
  }
}

function runRace(world: World, input: RaceInput, track: TrackSettings): RaceSimulationResult {
  world.timestep = TIMESTEP;

  let hud = trackHudAtTick(track, 0);
  const axes = trackAxes(hud.inclineDegrees);
  const platform = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
    .setRotation(axes.rotation));
  const surface = world.createCollider(
    RAPIER.ColliderDesc.cuboid(track.widthMeters / 2, TRACK_THICKNESS_METERS / 2, track.lengthMeters / 2)
      .setTranslation(0, -TRACK_THICKNESS_METERS / 2, 0)
      // 정지면 마찰을 끄고 움직이는 벨트의 접촉력을 따로 적용한다.
      .setFriction(0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min),
    platform,
  );
  const indices = new Map<number, number>();
  for (const side of [-1, 1]) {
    const rail = world.createCollider(
      RAPIER.ColliderDesc.cuboid(RAIL_WIDTH_METERS / 2, RAIL_HEIGHT_METERS / 2, track.lengthMeters / 2)
        .setTranslation(side * (track.widthMeters + RAIL_WIDTH_METERS) / 2, RAIL_HEIGHT_METERS / 2, 0)
        .setFriction(0.12).setRestitution(0.8),
      platform,
    );
    indices.set(rail.handle, side < 0 ? LEFT_RAIL : RIGHT_RAIL);
  }
  const lip = world.createCollider(
    RAPIER.ColliderDesc.cuboid(track.widthMeters / 2, LIP_HEIGHT_METERS / 2, LIP_DEPTH_METERS / 2)
      .setTranslation(0, LIP_HEIGHT_METERS / 2, -(track.lengthMeters + LIP_DEPTH_METERS) / 2)
      .setSensor(true),
    platform,
  );
  const racerIds = input.entrants.map(({ id }) => id);
  const entrants = createEntrants(world, input, track, axes);
  entrants.forEach(({ collider }, i) => indices.set(collider.handle, i));
  const recorder = new CollisionRecorder(entrants.map(({ mass }) => mass));
  const initialProgress = entrants.map(({ body }) => dot(body.translation(), axes.forward));
  const rate = overtimeRate(track);
  const cap = tickCap(rate);
  const standings = new RaceStandings(racerIds, initialProgress, input.seed, cap);

  const exits: ExitState[] = [];
  const frames: RaceFrame[] = [];
  const saveFrame = (tick: number) => {
    frames.push({ tick, ...hud, poses: entrants.map(({ body, exitPose }) => exitPose ?? readPose(body)) });
  };
  saveFrame(0);

  let endTick = 0;
  for (let tick = 1; tick <= cap; tick += 1) {
    hud = trackHudAtTick(track, tick);
    const strength = springStrengthAtTick(track, tick);
    for (const [index, entrant] of entrants.entries()) {
      if (!entrant.exitPose) {
        const rebound = reboundAtLip(entrant, lip, axes, strength);
        if (rebound) recorder.record(tick, index, BUMPER, rebound);
        driveBelt(entrant, surface, axes, hud.beltSpeedMetersPerSecond, track.beltFriction, TIMESTEP);
      }
    }
    world.step();
    recordContacts(world, tick, entrants, indices, recorder);

    const progress = entrants.map(entrant => {
      if (entrant.exitPose) return null;

      const position: Position = entrant.body.translation();
      if (!isFinitePosition(position)) throw new Error("Rapier produced a non-finite position.");

      const distance = dot(position, axes.forward);
      if (Math.abs(position.x) <= track.widthMeters / 2
        && Math.abs(distance) <= track.lengthMeters / 2
        && dot(position, axes.up) >= -DROP_BELOW_TRACK_METERS) {
        return distance;
      }

      return null;
    });

    // Drop all remaining entrants together. The normal standings, fall samples,
    // replay checks and settlement still use the resulting elimination events.
    const forced = input.localScenario === "allOut" &&
      (tick === 2 * PHYSICS_TICKS_PER_SECOND || progress.filter(value => value !== null).length <= 1);
    if (forced) progress.fill(null);
    entrants.forEach((entrant, index) => {
      if (entrant.exitPose || progress[index] !== null) return;
      const motion = readMotion(entrant.body);
      entrant.exitPose = motion.pose;
      exits.push({ entrant: input.entrants[index], startTick: tick, ...motion, unsupported: forced });
      world.removeRigidBody(entrant.body);
    });

    recorder.endTick(tick, progress);
    const finished = standings.recordTick(tick, progress);
    if (tick % FRAME_INTERVAL_TICKS === 0 || finished) saveFrame(tick);
    endTick = tick;
    if (finished) break;
  }

  const result = standings.result();
  const falls = exits.map((exit) => simulateFall(exit, track));
  return { track, racerIds, frames, ...raceTiming(endTick, rate), ...result, falls, collisions: recorder.finish() };
}
