import { MathUtils, Quaternion, Vector3 } from "three";
import { BETTING_MS } from "../race-lifecycle/transition";
import type { ArenaFrame } from "./playback";
import type { ArenaRace } from "./scene";

const GRAVITY = 9.81;
const HEIGHT = 1.6;
const CONTACT = Math.sqrt(2 * HEIGHT / GRAVITY);
const MIN_BOUNCE = 0.01;
const LATE_MS = 150;
// The most elastic catalog racer (0.78) settles by 4.3 s.
const MAX_SECONDS = 5;

// Solve each flight from its contact time. A slow frame can cross several
// contacts without accumulating integration error or sinking into the deck.
export function dropHeight(seconds: number, restitution: number) {
  if (seconds >= MAX_SECONDS) return 0;
  if (seconds < CONTACT) return HEIGHT - GRAVITY * Math.max(0, seconds) ** 2 / 2;
  if (!(restitution > 0 && restitution <= 1)) return 0;
  let elapsed = seconds - CONTACT;
  let speed = GRAVITY * CONTACT * restitution;
  while (speed * speed >= 2 * GRAVITY * MIN_BOUNCE) {
    const flight = 2 * speed / GRAVITY;
    if (elapsed < flight) return Math.max(0, elapsed * (speed - GRAVITY * elapsed / 2));
    elapsed -= flight;
    speed *= restitution;
  }
  return 0;
}

type Poses = ArenaFrame["poses"];

export function createEntrance(racers: readonly { bottom: number }[], race: ArenaRace) {
  const opened = Date.parse(race.bettingEndsAt) - BETTING_MS;
  const columns = Math.floor(race.track.widthMeters / 0.9);
  const angle = -MathUtils.degToRad(race.track.startInclineDegrees);
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
  const waiting = racers.map(({ bottom }, i) => {
    const lane = race.entries[i].laneIndex;
    const row = Math.floor(lane / columns);
    const count = Math.min(columns, racers.length - row * columns);
    const x = (lane % columns - (count - 1) / 2) * (race.track.widthMeters / columns);
    // Rotate the local support point and model together. Only the world
    // vertical changes in flight, so clearance along the normal is h*cos(θ).
    const position = new Vector3(x, -bottom, 2.5 - 1.35 * row).applyQuaternion(rotation);
    return { position, rotation, visible: true };
  });

  let elapsed = 0;
  let settled = false;
  let showedWaiting = false;
  let delayed = false;
  let blendMs: number | undefined;
  let aligned = false;

  return function sample(now: number, remaining: number | null, replay: Poses | undefined, reduced: boolean, resumed = false) {
    let poses: Poses = waiting;
    let approach = 0;
    let hide = false;
    if (!replay) {
      showedWaiting = true;
      if (remaining !== null && remaining <= LATE_MS) delayed = hide = true;
      if (remaining !== null || reduced) settled = true;
      if (!settled) {
        elapsed = Math.max(elapsed, (now - opened) / 1000);
        approach = 1 - MathUtils.smoothstep(elapsed, 0, 0.75);
        settled = elapsed >= MAX_SECONDS;
        poses = waiting.map((pose, i) => {
          const height = dropHeight(elapsed, race.entries[i].restitution);
          if (!height) return pose;
          const position = pose.position.clone();
          position.y += height;
          return { ...pose, position };
        });
      }
    } else {
      poses = replay;
      // If a slow RAF skipped the entire delay window, separate the two
      // positions by one hidden frame. A direct mid-race join has no old pose.
      if (resumed) aligned = true;
      if (!aligned && !delayed && showedWaiting && blendMs === undefined &&
        remaining !== null && remaining < LATE_MS) delayed = hide = true;
      if (reduced || delayed || !showedWaiting || remaining === null || remaining <= 0) aligned = true;
      if (!aligned && remaining !== null) {
        blendMs ??= Math.min(remaining, 1000);
        const t = 1 - MathUtils.smoothstep(remaining, 0, blendMs);
        poses = waiting.map(({ position, rotation }, i) => ({
          position: position.clone().lerp(replay[i].position, t),
          rotation: rotation.clone().slerp(replay[i].rotation, t),
          visible: true,
        }));
      }
    }
    return { poses, approach, hide, recovered: delayed && !hide };
  };
}
