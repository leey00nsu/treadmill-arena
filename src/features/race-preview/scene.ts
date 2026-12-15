import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { ConvexGeometry } from "three/addons/geometries/ConvexGeometry.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { PreviewModel } from "./contract";
import type { RaceSample, Recording } from "./playback";
import { createTrack } from "./track";

function disposeObjects(root: THREE.Object3D) {
  root.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        material.dispose();
      }
    }
  });
}

async function loadRacer(model: PreviewModel, loader: GLTFLoader, signal: AbortSignal) {
  const response = await fetch(model.glbUrl, { signal });
  if (!response.ok) throw new Error(model.name);
  const { scene: racer } = await loader.parseAsync(await response.arrayBuffer(), "");
  try {
    signal.throwIfAborted();
    racer.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = child.receiveShadow = true;
      // 기본 모델은 재질 맵 대신 꼭짓점에 색이 들어 있다.
      const colors = child.geometry.getAttribute("color");
      if (!colors) return;
      const color = new THREE.Color();
      for (let i = 0; i < colors.count; i++) {
        color.fromBufferAttribute(colors, i).convertSRGBToLinear();
        colors.setXYZ(i, color.r, color.g, color.b);
      }
    });

    const points = model.colliderData.points;
    const vertices = [];
    for (let i = 0; i < points.length; i += 3) vertices.push(new THREE.Vector3().fromArray(points, i));
    const hull = new THREE.Mesh(new ConvexGeometry(vertices), new THREE.MeshBasicMaterial({
      color: 0xb9fb69, wireframe: true, transparent: true, opacity: 0.92, depthTest: false, depthWrite: false,
    }));
    hull.renderOrder = 1;
    racer.add(hull);
    return { racer, hull };
  } catch (error) {
    disposeObjects(racer);
    throw error;
  }
}

// 벨트 끝에 카메라를 고정한다. 경주 중 레이서가 튀거나 탈락해도 기준점은 바뀌지 않는다.
function frameTrack(camera: THREE.PerspectiveCamera, controls: OrbitControls, recording: Recording) {
  const { lengthMeters, widthMeters } = recording.result.track;
  const halfLength = lengthMeters / 2;
  const narrow = THREE.MathUtils.clamp((1.65 - camera.aspect) * 1.4, 0, 1);
  const setback = 2 + widthMeters * 0.16 + narrow * 0.35;
  const height = 0.65 + widthMeters * 0.34 + narrow * (widthMeters * 0.42 - 0.2);
  const slope = THREE.MathUtils.degToRad(recording.result.track.startInclineDegrees);
  const depth = halfLength * Math.cos(slope);
  const rise = halfLength * Math.sin(slope);
  const z = halfLength + setback;

  // 가까운 끝선을 화면 높이의 약 60%에 둔다. 아래로 구르는 궤적과 양옆 난간에
  // 여백을 남기되 먼 쪽 레이서까지 보이는 범위에서 벨트를 크게 잡는다.
  const near = Math.atan2(height + rise, z - depth);
  const far = Math.atan2(height - rise - 0.85, z + depth);
  const pitch = near - (near - far) * (0.23 + narrow * 0.1);
  const nearDepth = setback * Math.cos(pitch) + (height + rise - 0.75) * Math.sin(pitch);
  const vertical = Math.tan(pitch - far) / (0.75 - narrow * 0.16);
  const horizontal = (widthMeters / 2 + 0.48) / (nearDepth * camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(vertical, horizontal)));
  camera.position.set(0, height, -z);
  // 확대할 때 카메라가 벨트 아래로 파고들지 않도록 회전 중심을 표면 가까이에 둔다.
  controls.target.set(0, 0.15, (height - 0.15) / Math.tan(pitch) - z);
  controls.update();
}

export function createScene(host: HTMLElement, recording: Recording, onContextLost: () => void) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
  if (!context) throw new Error("WebGL 2를 사용할 수 없습니다.");
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.shadowMap.enabled = true;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x142943);
  scene.fog = new THREE.Fog(0x142943, 16, 48);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.035, 130);
  camera.position.set(0, 3, -7);
  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.minDistance = 0.8;
  controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * 0.47;
  const track = createTrack(recording.result.track);
  const key = new THREE.DirectionalLight(0xfff2d8, 3.15);
  key.castShadow = true;
  key.position.set(5, 9, -4);
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 35 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.009;
  key.shadow.bias = -0.00025;
  key.shadow.radius = 2;
  const rim = new THREE.DirectionalLight(0x8bcaff, 2.6);
  rim.position.set(-2, 2, 4);
  scene.add(track.group, track.floor, key, key.target, rim, new THREE.HemisphereLight(0xf0f6ff, 0x859dc1, 1.45));

  const loader = new GLTFLoader();
  const abort = new AbortController();
  const racers: Awaited<ReturnType<typeof loadRacer>>[] = [];
  let manual = false;
  let framing = false;

  function reset() {
    manual = false;
    framing = true;
    frameTrack(camera, controls, recording);
    camera.updateProjectionMatrix();
    framing = false;
    renderer.render(scene, camera);
  }

  function onCameraChange() {
    if (framing) return;
    manual = true;
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    if (!manual) return reset();
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  canvas.addEventListener("webglcontextlost", onContextLost);
  controls.addEventListener("change", onCameraChange);
  host.appendChild(canvas);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  return {
    async load() {
      await Promise.all(recording.models.map(async (model, i) => {
        const object = await loadRacer(model, loader, abort.signal);
        if (abort.signal.aborted) return disposeObjects(object.racer);
        racers[i] = object;
        scene.add(object.racer);
      }));
    },
    show(frame: RaceSample, colliders: boolean) {
      track.update(frame.incline, frame.distance, frame.speed, frame.tick);
      racers.forEach(({ racer, hull }, i) => {
        const pose = frame.poses[i];
        racer.visible = pose.visible;
        racer.position.copy(pose.position);
        racer.quaternion.copy(pose.rotation);
        hull.visible = colliders;
      });
      renderer.render(scene, camera);
    },
    reset,
    dispose() {
      if (abort.signal.aborted) return;
      abort.abort();
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      controls.removeEventListener("change", onCameraChange);
      controls.dispose();
      disposeObjects(scene);
      key.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
