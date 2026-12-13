import * as THREE from "three";
import type { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

export function disposeMeshes(root: THREE.Object3D) {
  const materials = new Set<THREE.Material>();
  root.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    if (child instanceof THREE.InstancedMesh) child.dispose();
    child.geometry.dispose();
    if (Array.isArray(child.material)) child.material.forEach(m => materials.add(m));
    else materials.add(child.material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
    material.dispose();
  }
}

export async function loadRacer(entry: { name: string; glbUrl: string }, loader: GLTFLoader, scene: THREE.Scene, signal: AbortSignal) {
  const response = await fetch(entry.glbUrl, { signal });
  if (!response.ok) throw new Error(entry.name);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const { scene: model } = await loader.parseAsync(bytes, "");
  if (signal.aborted) {
    disposeMeshes(model);
    signal.throwIfAborted();
  }
  scene.add(model);
  const color = new THREE.Color();
  model.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = child.receiveShadow = true;
    // /dev/race와 동일하게 원본 GLB의 꼭짓점 색을 선형 공간으로 변환한다.
    const colors = child.geometry.getAttribute("color");
    if (!colors) return;
    for (let i = 0; i < colors.count; i++) {
      color.fromBufferAttribute(colors, i).convertSRGBToLinear();
      colors.setXYZ(i, color.r, color.g, color.b);
    }
  });
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) throw new Error(entry.name);
  return { model, bottom: bounds.min.y, bounds };
}
