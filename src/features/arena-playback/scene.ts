import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { disposeMeshes, loadRacer } from "../../entities/racer/model";
import type { PixelSound } from "../../shared/ui/pixel/effect-audio";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import { createCameras, nextView, type ArenaView } from "./camera";
import type { MarqueeBoard } from "./marquee-board";
import type { CheerBoard } from "./cheer-board";
import { ImpactTimeline } from "./events";
import { SpectatorMotion } from "./spectator-motion";
import { serverTimeAt, type ArenaSync } from "./sync";
import { createImpactLayer } from "./impacts";
import type { ArenaFrame, ArenaPlayback } from "./playback";
import { createRenderer, type landingBounds } from "./renderer";
import type { SeatedAudience } from "./seating";
import { createSpectators, type SeatProjection } from "./spectators";
import { labelBox } from "./labels";
import { createStadium } from "./stadium";

export type ArenaRace = Exclude<RaceSnapshot, { status: "WAITING" | "CANCELLED" }>;

export type RenderedFrame = {
  width: number;
  height: number;
  beltHalfWidth?: number;
  projectSeat: (key: string) => SeatProjection | undefined;
  at: number;
  sample: ArenaFrame | null;
  rear: { bounds: ReturnType<typeof landingBounds>; labels: RenderedFrame["labels"] } | null;
  view: ArenaView;
  /** 장면과 같은 시점의 이름표 앵커. 왼쪽 위 기준 백분율, 화면 밖은 null. */
  labels: ({ x: number; y: number; left: number; right: number; bottom: number } | null)[];
};

type Racer = Awaited<ReturnType<typeof loadRacer>>;

function lineup(racers: Racer[], race: ArenaRace) {
  const columns = Math.floor(race.track.widthMeters / 0.9);
  const angle = -THREE.MathUtils.degToRad(race.track.startInclineDegrees);
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);
  return racers.map(({ bottom }, i) => {
    const lane = race.entries[i].laneIndex;
    const row = Math.floor(lane / columns);
    const count = Math.min(columns, racers.length - row * columns);
    const x = (lane % columns - (count - 1) / 2) * (race.track.widthMeters / columns);
    const position = new THREE.Vector3(x, -bottom, 2.5 - 1.35 * row).applyQuaternion(rotation);
    return { position, rotation, visible: true };
  });
}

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

type SceneInput = {
  frozen?: boolean;
  sync: ArenaSync;
  cheers?: CheerBoard;
  marquee?: MarqueeBoard;
  audience: SeatedAudience;
  race: ArenaRace;
  playback: ArenaPlayback;
  view: ArenaView;
  reduced: boolean;
  sound: (cue: PixelSound) => void;
};

export function mountScene(host: HTMLElement, read: () => SceneInput,
  onFrame: (frame: RenderedFrame) => void, onError: () => void) {
  const canvas = document.createElement("canvas");
  const scene = new THREE.Scene();
  const renderer = createRenderer(canvas, scene);
  // Arena labels and hit targets share the canvas displacement. The landing has no seat overlay.
  const impacts = createImpactLayer(host.closest<HTMLElement>("[data-race-motion]") ?? host);
  let timeline = new ImpactTimeline();
  const crowd = new SpectatorMotion();
  const abort = new AbortController();
  const key = new THREE.DirectionalLight(0xfff3dd, 3.8);
  const { race, audience } = read();
  const cameras = createCameras(race.track);
  let width = 0;
  let height = 0;
  let raf = 0;
  const loadTimeout = window.setTimeout(fail, 15_000);
  const observer = new ResizeObserver(() => {
    width = host.clientWidth;
    height = host.clientHeight;
    if (width && height) cameras.resize(width / height, height);
  });

  function dispose() {
    if (abort.signal.aborted) return;
    window.clearTimeout(loadTimeout);
    abort.abort();
    cancelAnimationFrame(raf);
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost", fail);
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

  async function load() {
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
    const updateStadium = createStadium(scene, race.track);
    const spectators = createSpectators(scene, host, abort.signal, audience);
    const loader = new GLTFLoader();
    const racers = await Promise.all(race.entries.map(entry => loadRacer(entry, loader, scene, abort.signal)));
    if (abort.signal.aborted) return;
    window.clearTimeout(loadTimeout);
    const waiting = lineup(racers, race);
    let announced = false;
    let lastFrame: number | undefined;
    let held = false;

    function draw() {
      const { frozen, playback, race, cheers, marquee, view: selected, reduced, sound, sync } = read();
      if (!width || !height || playback.status === "loading" || playback.status === "error") return;
      // Redraw once without the private seats, ad or transient effects, then
      // keep the rendered canvas until a verified subscription takes over.
      if (frozen && held) return;
      if (held) timeline = new ImpactTimeline();
      held = !!frozen;
      const at = held && lastFrame !== undefined ? lastFrame : performance.now();
      lastFrame = at;
      const sample = playback.status === "ready" ? playback.sample(at) : null;
      const poses = sample?.poses ?? waiting;
      const winner = !announced && race.status === "RESULT" && sample?.complete
        ? race.entries.findIndex(entry => entry.racerId === race.winnerRacerId) : null;
      const view = nextView(selected, poses, winner);
      const podium = view.mode === "winner";
      if (podium) announced = true;

      const incline = sample?.incline ?? race.track.startInclineDegrees;
      const ad = held ? null : marquee?.current(serverTimeAt(sync, at), at) ?? null;
      racers.forEach(({ model, bottom }, i) => {
        const pose = poses[i];
        model.visible = podium ? view.lane === i : pose.visible;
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
        : view.mode === "top" ? cameras.top : cameras.overview(poses, at);
      const sign = updateStadium(incline, sample?.distance ?? 0, sample?.speed ?? 0, ad, camera);
      const batches = sample && !held ? timeline.read(sample, reduced, podium) : [];
      const remaining = "raceStartsAt" in race ? Date.parse(race.raceStartsAt) - serverTimeAt(sync, at) : null;
      crowd.update({ at, remaining, status: race.status, sample, impacts: batches,
        occupied: audience.getPlacement()?.seats ?? [], reduced });
      spectators.update(camera, height, crowd, cheers);
      renderer.render(camera, width, height, close, view.mode === "front" ? sign : undefined);
      if (ad && marquee?.consumeStart(ad, !document.hidden)) sound("marquee-c2");
      let rear: RenderedFrame["rear"] = null;
      if (view.mode === "front" && sample?.eliminations.length) {
        const lanes = poses.map((pose, i) => cameras.isRearLanding(pose) &&
          sample.eliminations.some(event => event.racerId === race.entries[i].racerId));
        const landing = cameras.rearLanding(poses.filter((_, i) => lanes[i]));
        const bounds = landing && renderer.showLanding(landing);
        if (landing && bounds) rear = { bounds, labels: projectLabels(racers, landing, lanes) };
      }
      if (held) impacts.clear();
      else if (sample) impacts.draw({ sample, batches, camera, width, height, at, rear, podium, reduced, sound });
      const labels = projectLabels(racers, camera);
      const screen = { left: 0, top: 0, right: width, bottom: height };
      const blocked = labels.flatMap(point => point ? [labelBox(point, screen)] : []);
      if (rear) blocked.push(rear.bounds);
      const projectSeat = spectators.project(camera, width, height, blocked);
      const beltHalfWidth = view.mode === "top" ? width * race.track.widthMeters / (4 * cameras.top.right) : undefined;
      onFrame({ at, sample, view, labels, rear, projectSeat, width, height, beltHalfWidth });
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
    animate();
  }

  void load().catch(fail);
  return dispose;
}
