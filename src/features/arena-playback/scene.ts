import { reportPlayback } from "../../shared/local-dev/telemetry";
import * as THREE from "three";
import { disposeMeshes, type loadRacer } from "../../entities/racer/model";
import type { PixelSound } from "../../shared/ui/pixel/effect-audio";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import { createCameras, nextView, type ArenaView } from "./camera";
import type { MarqueeBoard } from "./marquee-board";
import type { CheerBoard } from "./cheer-board";
import { createEntrance } from "./entrance";
import { ImpactTimeline } from "./events";
import { SpectatorMotion } from "./spectator-motion";
import { serverTimeAt, type ArenaSync } from "./sync";
import { createImpactLayer } from "./impacts";
import type { ArenaFrame, ArenaPlayback } from "./playback";
import { RacerCache } from "./racer-cache";
import type { RacerCacheRef } from "./use-racer-cache";
import { createRenderer, type landingBounds } from "./renderer";
import type { SeatedAudience } from "./seating";
import { createSpectators, type SeatProjection } from "./spectators";
import { labelBox, type Rect } from "./labels";
import { createStadium, signBounds } from "./stadium";

export type ArenaRace = Exclude<RaceSnapshot, { status: "WAITING" | "CANCELLED" }>;

export type RenderedFrame = {
  width: number;
  height: number;
  beltHalfWidth?: number;
  seatBounds?: Rect;
  marqueeBounds?: Rect;
  projectSeat: (key: string) => SeatProjection | undefined;
  at: number;
  sample: ArenaFrame | null;
  delayed: boolean;
  recovered: boolean;
  replayOnly?: boolean;
  rear: { bounds: ReturnType<typeof landingBounds>; labels: RenderedFrame["labels"] } | null;
  view: ArenaView;
  /** 장면과 같은 시점의 이름표 앵커. 왼쪽 위 기준 백분율, 화면 밖은 null. */
  labels: ({ x: number; y: number; left: number; right: number; bottom: number } | null)[];
};

type Racer = Awaited<ReturnType<typeof loadRacer>>;

function projectLabels(racers: Racer[], camera: THREE.Camera, lanes?: boolean[]) {
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const transform = new THREE.Matrix4();
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  return racers.map(({ model, bounds }, i) => {
    if (!model.visible || (lanes && !lanes[i])) return null;
    // Project the whole box to reserve the silhouette, including on a
    // rotated close-up. Keep the top midpoint as the effect anchor.
    box.copy(bounds).applyMatrix4(transform.multiplyMatrices(projection, model.matrixWorld));
    box.getCenter(point);
    if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) return null;
    return {
      x: (1 + point.x) * 50, y: (1 - box.max.y) * 50,
      left: (1 + box.min.x) * 50, right: (1 + box.max.x) * 50, bottom: (1 - box.min.y) * 50,
    };
  });
}

export type SceneInput = {
  frozen?: boolean;
  sync: ArenaSync;
  cheers?: CheerBoard;
  marquee?: MarqueeBoard;
  audience: SeatedAudience;
  race: ArenaRace | null;
  playback: ArenaPlayback;
  view: ArenaView;
  reduced: boolean;
  sound: (cue: PixelSound) => void;
};

// Only commit a prepared lineup from the render loop. A late promise can fill
// its own slot, but can never attach a model or release the displayed deck.
export function createSceneRounds(scene: THREE.Scene, cache: Pick<RacerCache, "prepare">,
  failed: (raceId: string) => void) {
  let stadium: ReturnType<typeof createStadium> | undefined;
  let pending: { id: string; abort: AbortController; racers?: Racer[] } | undefined;
  let active: {
    id: string; racers: Racer[]; entrance: ReturnType<typeof createEntrance>;
    cameras: ReturnType<typeof createCameras>; updateStadium: ReturnType<typeof createStadium>;
  } | undefined;

  // WebGLRenderer registers its own dispose listener on each material.
  // Do not let a cached asset keep an old renderer alive after a remount.
  const materials = new Map<THREE.Material, THREE.Material>();
  function materialForScene(source: THREE.Material) {
    let copy = materials.get(source);
    if (!copy) {
      copy = source.clone();
      materials.set(source, copy);
    }
    return copy;
  }

  function attach({ model }: Racer) {
    model.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      child.material = Array.isArray(child.material)
        ? child.material.map(materialForScene) : materialForScene(child.material);
    });
    scene.add(model);
  }

  function prepare(race: ArenaRace | null, retry = false) {
    if (pending && pending.id === race?.raceId && !retry) return;
    pending?.abort.abort();
    pending = undefined;
    if (!race || active?.id === race.raceId) return;

    const abort = new AbortController();
    const request = { id: race.raceId, abort };
    pending = request;
    function fail() {
      if (pending !== request || abort.signal.aborted) return;
      abort.abort();
      failed(request.id);
    }
    const timer = setTimeout(fail, 15_000);
    abort.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    void cache.prepare(race.entries, abort.signal).then(racers => {
      clearTimeout(timer);
      if (pending === request && !abort.signal.aborted) pending.racers = racers;
    }, fail);
  }

  function detach() {
    active?.racers.forEach(({ model }) => model.removeFromParent());
    active = undefined;
  }

  function commit(race: ArenaRace) {
    if (active?.id === race.raceId) return active;
    if (pending?.id !== race.raceId || !pending.racers) return;
    const { racers } = pending;
    const entrance = createEntrance(racers, race);
    const cameras = createCameras(race.track);
    if (stadium) stadium.replace(race.track);
    else stadium = createStadium(scene, race.track);
    detach();
    active = { id: race.raceId, racers, entrance, cameras, updateStadium: stadium };
    pending = undefined;
    racers.forEach(attach);
    return active;
  }

  function dispose() {
    pending?.abort.abort();
    pending = undefined;
    detach();
    for (const material of materials.values()) material.dispose();
    materials.clear();
  }

  return { prepare, commit, dispose };
}

export function mountScene(host: HTMLElement, cacheRef: RacerCacheRef, read: () => SceneInput,
  onFrame: (frame: RenderedFrame, first: boolean) => void, onError: (raceId?: string) => void) {
  const cache = (cacheRef.current ??= new RacerCache());
  const canvas = document.createElement("canvas");
  const scene = new THREE.Scene();
  const renderer = createRenderer(canvas, scene);
  const impacts = createImpactLayer(host.closest<HTMLElement>("[data-race-motion]") ?? host);
  const rounds = createSceneRounds(scene, cache, onError);
  const abort = new AbortController();
  const key = new THREE.DirectionalLight(0xfff3dd, 3.8);
  let width = 0;
  let height = 0;
  let raf = 0;
  let currentCameras: ReturnType<typeof createCameras> | undefined;
  const observer = new ResizeObserver(() => {
    width = host.clientWidth;
    height = host.clientHeight;
    if (width && height) currentCameras?.resize(width / height, height);
  });

  function dispose() {
    if (abort.signal.aborted) return;
    abort.abort();
    cancelAnimationFrame(raf);
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost", fail);
    rounds.dispose();
    disposeMeshes(scene);
    key.shadow.dispose();
    renderer.dispose();
    impacts.dispose();
    canvas.remove();
  }

  function fail() {
    if (abort.signal.aborted) return;
    dispose();
    onError();
  }

  function prepare(race: ArenaRace | null, retry = false) {
    if (!abort.signal.aborted) rounds.prepare(race, retry);
  }

  function start() {
    host.append(canvas, impacts.canvas);
    canvas.addEventListener("webglcontextlost", fail);
    observer.observe(host);
    scene.background = new THREE.Color(0x171518);
    key.position.set(4, 10, -3);
    key.castShadow = true;
    key.shadow.mapSize.set(1536, 1536);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 0.2, far: 26 });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.00015;
    key.shadow.normalBias = 0.009;
    key.shadow.radius = 2;
    const rim = new THREE.DirectionalLight(0xffead6, 2.3);
    rim.position.set(-3, 3, 5);
    const fill = new THREE.DirectionalLight(0xe4f6ff, 2.75);
    fill.position.set(-4, 2, -6);
    scene.add(key, key.target, rim, fill, new THREE.HemisphereLight(0xfffaff, 0xded8ef, 3.35));
    const spectators = createSpectators(scene, host, abort.signal);
    let announced = false;
    let timeline = new ImpactTimeline();
    let crowd = new SpectatorMotion();
    let last: {
      id: string; camera: THREE.Camera; close: boolean; mode: ArenaView["mode"];
      update: ReturnType<typeof createStadium>; incline: number; distance: number; speed: number; tick: number;
    } | undefined;
    let interrupted = false;
    let held = false;
    let delayed = false;

    // A background tab may not receive any RAF between disconnect and
    // resumption. Reset cursors before sampling the clock again.
    function interrupt() {
      if (interrupted) return;
      impacts.clear();
      crowd = new SpectatorMotion();
      timeline = new ImpactTimeline();
      interrupted = true;
    }
    document.addEventListener("visibilitychange", interrupt, { signal: abort.signal });
    window.addEventListener("pagehide", interrupt, { signal: abort.signal });

    function draw() {
      const { frozen, playback, race, audience, cheers, marquee, view: selected, reduced, sound, sync } = read();
      if (!width || !height || (frozen && held)) return;
      held = !!frozen;
      const at = performance.now();
      const now = serverTimeAt(sync, at);
      const ad = held ? null : marquee?.current(now, at, sync.snapshot.clock) ?? null;
      // Only a displayed lineup needs the handoff from waiting to replay.
      // A direct join during a race keeps the last public picture until ready.
      const waitForReplay = playback.status === "loading" &&
        (race?.status === "RESULT" || last?.id !== race?.raceId);
      const round = race && !held && !waitForReplay && playback.status !== "error"
        ? rounds.commit(race) : undefined;
      if (!race || !round) {
        // Keep rendering the public picture, with the current seats and ad
        // clock. Never sample the previous race against a new server clock.
        interrupt();
        if (!last) return;
        const { update, incline, distance, speed, tick } = last;
        // A cancellation can retain the seated shot of the same lineup.
        // Never reuse an old seat camera across a lost key or disconnect.
        const seat = !held && selected.mode === "seat" && sync.snapshot.status === "CANCELLED" &&
          last.id === sync.snapshot.raceId ? audience.getSelfSeat() : undefined;
        const standby = last.mode === "seat" || (!held && (!race || last.id !== race.raceId));
        const camera = seat && currentCameras ? currentCameras.seat(seat, audience.getPlacement()!.seats)
          : standby && currentCameras ? currentCameras.overview([], at) : last.camera;
        const sign = update(incline, distance, speed, tick, ad, camera);
        crowd.update({ at, remaining: null, status: sync.snapshot.status, sample: null, impacts: [],
          occupied: audience.getPlacement()?.seats ?? [], reduced });
        const front = !seat && (standby || last.mode === "front");
        const bounds = front ? signBounds(camera, sign.scale.x, width, height) : undefined;
        spectators.update(camera, height, crowd, audience, undefined, seat, bounds);
        renderer.render(camera, width, height, !standby && last.close, front ? sign : undefined);
        if (process.env.NODE_ENV === "development") reportPlayback("frame", performance.now());
        if (ad && marquee?.consumeStart(ad, !document.hidden)) sound("marquee-c2");
        return;
      }
      const { racers, entrance, updateStadium, cameras } = round;
      const changed = cameras !== currentCameras;
      if (changed) {
        currentCameras = cameras;
        cameras.resize(width / height, height);
        announced = false;
        interrupt();
      }
      const remaining = "raceStartsAt" in race ? Date.parse(race.raceStartsAt) - now : null;
      const replay = playback.status === "ready" ? playback.sample(at) : null;
      const { poses, approach, hide, recovered } = entrance(now, remaining, replay?.poses, reduced, interrupted || race.status === "RESULT");
      // A replay buffer becoming available is not a new spectator session.
      const replayOnly = hide !== delayed && !interrupted &&
        (hide || (playback.status === "ready" && playback.readyBeforeStart));
      if (hide !== delayed) interrupt();
      delayed = hide;
      const first = interrupted;
      interrupted = false;
      const sample = hide ? null : replay;
      const winner = !announced && race.status === "RESULT" && "winnerRacerId" in race && sample?.complete
        ? race.entries.findIndex(entry => entry.racerId === race.winnerRacerId) : null;
      const requested = nextView(selected, poses, winner);
      const seat = requested.mode === "seat" ? audience.getSelfSeat() : undefined;
      const view: ArenaView = requested.mode === "seat" && !seat ? { mode: "front" } : requested;
      const podium = view.mode === "winner";
      if (podium) announced = true;

      const incline = sample?.incline ?? race.track.startInclineDegrees;
      racers.forEach(({ model, bottom }, i) => {
        const pose = poses[i];
        model.visible = !hide && (podium ? view.lane === i : pose.visible);
        if (!model.visible) return;
        if (podium) {
          // 동시 탈락 우승자도 마지막 낙하 포즈와 별개로 원래 크기와 축으로 세운다.
          model.rotation.set(-THREE.MathUtils.degToRad(incline), 0, 0);
          model.position.set(0, -bottom, 0).applyQuaternion(model.quaternion);
        } else {
          model.position.copy(pose.position);
          model.quaternion.copy(pose.rotation);
        }
      });
      const close = view.mode === "follow" || podium;
      const camera = close ? cameras.follow(racers[view.lane].model.position, podium)
        : view.mode === "top" ? cameras.top
        : seat ? cameras.seat(seat, audience.getPlacement()!.seats) : cameras.overview(poses, at, approach);
      const sign = updateStadium(incline, sample?.distance ?? 0, sample?.speed ?? 0, sample?.tick ?? 0, ad, camera);
      last = { id: race.raceId, camera, close, mode: view.mode, update: updateStadium,
        incline, distance: sample?.distance ?? 0, speed: sample?.speed ?? 0, tick: sample?.tick ?? 0 };
      const batches = sample ? timeline.read(sample, reduced, podium) : [];
      crowd.update({ at, remaining, status: race.status, allOut: "resultReason" in race, sample, impacts: batches,
        occupied: audience.getPlacement()?.seats ?? [], reduced });
      const marqueeBounds = view.mode === "front" ? signBounds(camera, sign.scale.x, width, height) : undefined;
      spectators.update(camera, height, crowd, audience, cheers, seat, marqueeBounds);
      renderer.render(camera, width, height, close, view.mode === "front" ? sign : undefined);
      if (process.env.NODE_ENV === "development") reportPlayback("frame", performance.now());
      if (ad && marquee?.consumeStart(ad, !document.hidden)) sound("marquee-c2");
      let rear: RenderedFrame["rear"] = null;
      if (view.mode === "front" && sample?.eliminations.length) {
        const lanes = poses.map((pose, i) => cameras.isRearLanding(pose) &&
          sample.eliminations.some(event => event.racerId === race.entries[i].racerId));
        const landing = cameras.rearLanding(poses.filter((_, i) => lanes[i]));
        const bounds = landing && renderer.showLanding(landing);
        if (landing && bounds) rear = { bounds, labels: projectLabels(racers, landing, lanes) };
      }
      if (sample) impacts.draw({ sample, batches, camera, width, height, at, rear, podium, reduced, sound });
      const labels = projectLabels(racers, camera);
      const screen = { left: 0, top: 0, right: width, bottom: height };
      const blocked = labels.flatMap(point => point ? [labelBox(point, screen)] : []);
      if (rear) blocked.push(rear.bounds);
      const projectSeat = spectators.project(camera, width, height, blocked);
      const beltHalfWidth = view.mode === "top" ? width * race.track.widthMeters / (4 * cameras.top.right) : undefined;
      onFrame({ at, sample, delayed, recovered, replayOnly, view, labels, rear, projectSeat, width, height, beltHalfWidth,
        marqueeBounds,
        seatBounds: view.mode === "seat" ? cameras.seatBounds : undefined }, first);
      if (changed) cache.warm();
    }

    function animate() {
      if (abort.signal.aborted) return;
      try {
        draw();
        raf = requestAnimationFrame(animate);
      } catch {
        fail();
      }
    }
    rounds.prepare(read().race);
    raf = requestAnimationFrame(animate);
  }

  try {
    start();
  } catch {
    fail();
  }
  return { dispose, prepare };
}
