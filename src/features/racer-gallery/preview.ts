import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { GalleryRacer } from "@/entities/racer/gallery";
import { disposeMeshes, loadRacer } from "@/entities/racer/model";

export async function showModel(host: HTMLElement, racer: Pick<GalleryRacer, "name" | "glbUrl">, signal: AbortSignal, fail: () => void) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: false });
  if (!context) throw new Error("WebGL 2 unavailable");
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 30);
  let frame = 0;
  let reduced = true;
  const observer = new ResizeObserver(resize);
  canvas.addEventListener("webglcontextlost", fail);
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost", fail);
    canvas.remove();
    disposeMeshes(scene);
    renderer.dispose();
    renderer.forceContextLoss();
  }, { once: true });

  const { model, bounds } = await loadRacer(racer, new GLTFLoader(), scene, signal);
  signal.throwIfAborted();
  // 회전축은 모델 중심에 고정하고, 어느 각도에서도 화면 안에 들어오도록 맞춘다.
  const pivot = new THREE.Group();
  model.position.sub(bounds.getCenter(new THREE.Vector3()));
  pivot.add(model);
  scene.add(pivot);
  const size = bounds.getSize(new THREE.Vector3());
  const span = Math.hypot(size.x, size.z);
  const elevation = 0.26;
  const height = size.y * Math.cos(elevation) + span * Math.sin(elevation);
  camera.position.set(0, Math.sin(elevation), Math.cos(elevation)).multiplyScalar(8);
  camera.lookAt(0, 0, 0);
  const key = new THREE.DirectionalLight(0xfff8ed, 4.4);
  key.position.set(-4, 6, 4);
  const rim = new THREE.DirectionalLight(0xdcecff, 3.2);
  rim.position.set(4, 3, -4);
  const fill = new THREE.DirectionalLight(0xfff4e2, 2.6);
  fill.position.set(3, 1, 5);
  scene.add(key, fill, rim, new THREE.HemisphereLight(0xffffff, 0xdacbd1, 3.5));

  const start = performance.now();
  function draw() {
    if (signal.aborted) return;
    try {
      pivot.rotation.y = -0.52 + (reduced ? 0 : (performance.now() - start) * 0.0007);
      renderer.render(scene, camera);
      if (!reduced) frame = requestAnimationFrame(draw);
    } catch {
      fail();
    }
  }

  function resize() {
    if (signal.aborted) return;
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    const aspect = w / h;
    const top = 0.56 * Math.max(height, span / aspect);
    Object.assign(camera, { left: -top * aspect, right: top * aspect, top, bottom: -top });
    camera.updateProjectionMatrix();
    renderer.setSize(Math.ceil(w / 2), Math.ceil(h / 2), false);
    cancelAnimationFrame(frame);
    draw();
  }

  host.append(canvas);
  observer.observe(host);
  return (stop: boolean) => {
    reduced = stop;
    resize();
  };
}
