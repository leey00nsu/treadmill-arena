import * as THREE from "three";
import { ANONYMOUS_AVATAR } from "../../shared/audience";
import { anonymousAvatar } from "./audience-avatar";
import { seats, type SeatedAudience } from "./seating";
import { fallbackHelmet } from "./fallback-helmet";
import type { SpectatorMotion, SpectatorPose } from "./spectator-motion";
import type { CheerBoard } from "./cheer-board";
import type { Rect } from "./labels";

const tile = 24;
const columns = 8;

// Rasterize each public symbol once. Canvas paths cannot resolve the helmet's
// CSS variables on their own, so resolve them against the mounted theme.
function avatarAtlas(host: HTMLElement, signal: AbortSignal) {
  const canvas = document.createElement("canvas");
  canvas.width = columns * tile;
  canvas.height = columns * tile;
  const ctx = canvas.getContext("2d")!;
  const style = getComputedStyle(host);
  const color = (token: string) => style.getPropertyValue(token).trim();
  const indices = new Map<string, number>();
  for (const [token, path] of fallbackHelmet) {
    ctx.fillStyle = color(token);
    ctx.fill(new Path2D(path));
  }
  ctx.save();
  ctx.translate(tile, 0);
  ctx.fillStyle = anonymousAvatar.fill;
  ctx.fill(new Path2D(anonymousAvatar.path));
  ctx.restore();
  indices.set(ANONYMOUS_AVATAR, 1);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = map.magFilter = THREE.NearestFilter;
  map.generateMipmaps = false;
  void fetch("/pixel/collection.svg", { signal }).then(async response => {
    if (!response.ok) return;
    const xml = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
    if (signal.aborted) return;
    for (const symbol of xml.querySelectorAll('symbol[viewBox="0 0 24 24"]')) {
      const index = indices.size + 1;
      if (index >= columns * columns) break;
      ctx.save();
      ctx.translate(index % columns * tile, Math.floor(index / columns) * tile);
      ctx.beginPath();
      ctx.rect(0, 0, tile, tile);
      ctx.clip();
      for (const path of symbol.querySelectorAll("path")) {
        const fill = path.getAttribute("fill")!;
        ctx.fillStyle = fill.startsWith("var(") ? color(fill.slice(4, -1)) : fill;
        ctx.fill(new Path2D(path.getAttribute("d")!));
      }
      ctx.restore();
      indices.set(symbol.id, index);
    }
    map.needsUpdate = true;
  }).catch(() => { /* Keep the local helmet. */ });
  return { map, indices };
}

export type SeatProjection = {
  /** Head anchor or boundary point, in canvas-local CSS pixels. Angle is clockwise from right. */
  x: number; y: number; size: number; angle: number;
  burst?: number;
  restingY?: number;
  edge: "outside" | "behind" | "occluded" | "waiting" | null;
};

export function projectSeat(camera: THREE.Camera, center: THREE.Vector3, size: number,
  width: number, height: number, blocked: readonly Rect[] = [], waiting = false): SeatProjection {
  const point = new THREE.Vector4(center.x, center.y, center.z, 1)
    .applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  // Do not divide by negative W: that would send a rear-left spectator to the right.
  const dx = point.x * width / 2;
  const dy = -point.y * height / 2;
  const behind = point.w <= 0;
  const divisor = behind ? 1 : point.w;
  const radius = size * camera.projectionMatrix.elements[5] * height / (4 * divisor);
  const x = width / 2 + dx / divisor;
  const y = height / 2 + dy / divisor;
  const outside = Math.abs(point.z) > point.w || x < radius || x > width - radius || y < radius || y > height - radius;
  const occluded = blocked.some(b => x + radius > b.left && x - radius < b.right &&
    y + radius > b.top && y - radius < b.bottom);
  const angle = dx || dy ? Math.atan2(dy, dx) : Math.PI / 2;
  const edge = waiting ? "waiting" : behind ? "behind" : outside ? "outside" : occluded ? "occluded" : null;
  if (!edge) return { x, y: y - radius, size: 2 * radius, angle, edge };
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const distance = Math.min(width / 2 / Math.abs(cos), height / 2 / Math.abs(sin));
  return { x: width / 2 + cos * distance, y: height / 2 + sin * distance, angle, size: 0, edge };
}

// Offset in the billboard plane so a hop is visible from overhead too.
// Use the same center for the mesh, title, click target and bubble tail.
export function spectatorCenter(camera: THREE.Camera, height: number, seat: typeof seats[number],
  pose: SpectatorPose, center = new THREE.Vector3(), foreground = false, marquee?: Rect) {
  center.set(seat.x, seat.y + seat.size / 2, seat.z);
  if (!pose.lift && !pose.pixels && !pose.lean) return center;
  center.applyMatrix4(camera.matrixWorldInverse);
  const projection = camera.projectionMatrix.elements;
  const w = projection[11] * center.z + projection[15];
  // Keep the same footprint used by the sightline test. A tilted corner can
  // otherwise graze the centre even when the jump height is limited.
  if (!foreground) center.x += seat.size * Math.sin(pose.lean) / 2;
  const pixel = 2 * w / (projection[5] * height);
  const lift = pose.lift * seat.size + pose.pixels * pixel;
  // A visible top-row seat must not turn into an offscreen indicator mid-jump.
  // A neighbour's jump must not cross the seated viewer's sightline.
  let ceiling = foreground ? 0 : camera instanceof THREE.OrthographicCamera ? camera.top : Infinity;
  if (marquee && seat.section === "front") {
    // Convert the lower edge of the sign to this billboard's camera-space depth.
    ceiling = ((1 + projection[9]) * height / 2 - marquee.bottom) * pixel;
  }
  const room = ceiling - center.y - seat.size / 2;
  center.y += foreground || room >= 0 ? Math.min(lift, Math.max(0, room - pixel)) : lift;
  return center.applyMatrix4(camera.matrixWorld);
}

export function createSpectators(scene: THREE.Scene, host: HTMLElement, signal: AbortSignal) {
  const { map, indices } = avatarAtlas(host, signal);
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(seats.length * 12), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(seats.length * 8), 2);
  const colors = new THREE.BufferAttribute(new Uint8Array(seats.length * 16).fill(255), 4, true);
  geometry.setAttribute("color", colors);
  geometry.setAttribute("position", positions);
  geometry.setAttribute("uv", uv);
  geometry.setIndex(seats.flatMap((_, i) => [0, 1, 2, 2, 1, 3].map(v => 4 * i + v)));
  const mesh = new THREE.Mesh(geometry, [
    new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 }),
    new THREE.MeshBasicMaterial({ map, transparent: true, vertexColors: true, depthWrite: false }),
  ]);
  mesh.frustumCulled = false;
  mesh.layers.set(1);
  scene.add(mesh);
  // Light the actual cushion too, including in the blurred home broadcast.
  const marker = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.12, 0.92),
    new THREE.MeshBasicMaterial({ color: getComputedStyle(host).getPropertyValue("--pixel-action").trim() }));
  marker.layers.set(1);
  scene.add(marker);
  const centers = seats.map(s => new THREE.Vector3(s.x, s.y + s.size / 2, s.z));
  const vertex = new THREE.Vector3();
  const bursts = new Uint8Array(seats.length);
  const tilt = new THREE.Quaternion();
  const normal = new THREE.Vector3(0, 0, 1);
  let previous: ReturnType<SeatedAudience["getPlacement"]>;
  let loaded = -1;
  let hiddenSeat: typeof seats[number] | undefined;

  // Pack opaque and translucent sprites from opposite ends of the same buffer.
  function update(camera: THREE.Camera, height: number, crowd: SpectatorMotion, audience: SeatedAudience,
    cheers?: CheerBoard, seatView?: typeof seats[number], marquee?: Rect) {
    const placement = audience.getPlacement();
    const changed = previous !== placement || loaded !== indices.size || hiddenSeat !== seatView;
    hiddenSeat = seatView;
    previous = placement;
    loaded = indices.size;
    marker.visible = false;
    const self = audience.getSnapshot()?.selfKey;
    let accounts = 0, guestStart = seats.length;
    placement?.seats.forEach((member, i) => {
      if (!member) return;
      if (seats[i] === hiddenSeat) return;
      if (member.key === self) {
        const { x, y, z, side } = seats[i];
        marker.visible = true;
        marker.position.set(x, y - 0.05, z);
        marker.rotation.y = side * Math.PI / 2;
      }
      const seat = seats[i];
      const pose = crowd.pose(member.key, cheers);
      bursts[i] = pose.burst;
      const foreground = seatView?.section === seat.section && seat.row < seatView.row;
      spectatorCenter(camera, height, seat, pose, centers[i], foreground, marquee);
      tilt.setFromAxisAngle(normal, foreground ? 0 : -pose.lean).premultiply(camera.quaternion);
      // A nearby head can cover the near lanes even when the centre ray is clear.
      // Keep both lower tiers visible through the same translucent pass as guests.
      const slot = foreground || member.avatar === ANONYMOUS_AVATAR ? --guestStart : accounts++;
      const index = indices.get(member.avatar) ?? indices.get("default") ?? 0;
      for (let corner = 0; corner < 4; corner++) {
        const u = corner % 2, v = corner >> 1;
        vertex.set(u - 0.5, v - 0.5, 0).multiplyScalar(seat.size).applyQuaternion(tilt).add(centers[i]);
        positions.setXYZ(4 * slot + corner, vertex.x, vertex.y, vertex.z);
        if (changed) {
          colors.setW(4 * slot + corner, foreground ? 0.18 : 1);
          uv.setXY(4 * slot + corner, (index % columns + u) / columns, 1 - (Math.floor(index / columns) + 1 - v) / columns);
        }
      }
    });
    positions.needsUpdate = true;
    if (changed) {
      colors.needsUpdate = uv.needsUpdate = true;
      geometry.clearGroups();
      if (accounts) geometry.addGroup(0, accounts * 6, 0);
      if (guestStart < seats.length) geometry.addGroup(guestStart * 6, (seats.length - guestStart) * 6, 1);
    }
  }

  const rest = new THREE.Vector3();
  const leftQueue = new THREE.Vector3(9.6, 0, -5);
  const rightQueue = new THREE.Vector3(-9.6, 0, -5);
  function project(camera: THREE.Camera, width: number, height: number, blocked: Rect[]) {
    const placement = previous;
    const projected = new Map<string, SeatProjection>();
    if (!camera.layers.test(mesh.layers)) blocked.push({ left: 0, top: 0, right: width, bottom: height });
    placement?.seats.forEach((member, i) => {
      if (!member) return;
      if (seats[i] === hiddenSeat) {
        // The sender is at the camera itself. Keep its cheer on a stable
        // lower edge instead of projecting a zero-depth, animated billboard.
        projected.set(member.key, { x: width / 2, y: height, size: 0, angle: Math.PI / 2, edge: "behind" });
        return;
      }
      const point = projectSeat(camera, centers[i], seats[i].size, width, height, blocked);
      if (!point.edge) {
        // Choose the label side from the unanimated head in every camera.
        const seat = seats[i];
        rest.set(seat.x, seat.y + seat.size / 2, seat.z).project(camera);
        point.restingY = height / 2 * (1 - rest.y) - point.size / 2;
      }
      if (!point.edge && bursts[i]) point.burst = bursts[i];
      projected.set(member.key, point);
    });
    const left = projectSeat(camera, leftQueue, 0, width, height, [], true);
    const right = projectSeat(camera, rightQueue, 0, width, height, [], true);
    return (key: string) => {
      const side = placement?.waiting.get(key);
      return side === "left" ? left : side === "right" ? right : projected.get(key);
    };
  }
  return { update, project };
}
