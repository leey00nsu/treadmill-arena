import { MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import type { AudiencePlacement } from "./audience";
import { railStrip } from "./track-surfaces";
import { marqueePanel, seats } from "./seating";
import { FLOOR_Y_METERS, RAIL_HEIGHT_METERS } from "../race-simulation/track";
import type { TrackSettings } from "../../shared/replay/track";

export type ArenaView =
  | { mode: "front" | "top" | "seat" }
  | { mode: "follow"; lane: number }
  | { mode: "winner"; lane: number; returnToSeat?: boolean };

export function nextView(view: ArenaView, poses: readonly { visible: boolean }[], winner: number | null): ArenaView {
  // 추적 중 착지가 끝난 프레임은 반드시 정면으로 그린 다음 우승자를 비춘다.
  if (view.mode === "follow" && !poses[view.lane]?.visible) return { mode: "front" };
  if (winner !== null && view.mode !== "winner") {
    return view.mode === "seat" ? { mode: "winner", lane: winner, returnToSeat: true }
      : { mode: "winner", lane: winner };
  }
  return view;
}

export function createCameras({ widthMeters: width, lengthMeters: length, startInclineDegrees }: TrackSettings) {
  const seatCamera = new PerspectiveCamera(35, 1, 0.08, 60);
  seatCamera.layers.enable(1);
  seatCamera.layers.enable(2);
  const front = new PerspectiveCamera(35, 1, 1, 80);
  const top = new OrthographicCamera(-1, 1, 1, -1, 1, 50);
  const close = new PerspectiveCamera(39, 1, 0.16, 60);
  // 정면에서 벨트에 가려지는 뒤쪽 바닥은 같은 장면의 후방 보조 화면으로 보여 준다.
  const rear = new OrthographicCamera(-width / 2 - 1, width / 2 + 1, 2.9, -2.9, 0.1, 18);
  const half = length / 2;
  const slope = MathUtils.degToRad(startInclineDegrees);
  const edge = half * Math.cos(slope);
  const rise = half * Math.sin(slope);
  front.layers.enable(1);
  top.layers.enable(1);
  top.up.set(0, 0, 1);
  top.position.set(0, 15, 0);
  top.lookAt(0, 0, 0);
  top.updateMatrixWorld();

  // Tilt the optical axis up while keeping the rays to the sign and roller fixed.
  const shift = -0.24;
  let upper = 0;
  let lower = 0;
  let bottom = 0;
  let minSpan = 0;
  let sideSpan = 0;
  let lastTime = 0;

  function resize(aspect: number, viewportHeight = Infinity) {
    // Allow for a one-line edge cheer with its pixel stroke above and below the belt.
    const visibleFraction = Math.max(0.5, 1 - 96 / viewportHeight);
    const span = Math.max(length + 0.95, length / visibleFraction, (width + 1.2) / aspect);
    top.top = span / 2;
    top.bottom = -top.top;
    top.right = top.top * aspect;
    top.left = -top.right;
    top.updateProjectionMatrix();

    // 세로 화면에서는 뒤로 물러나 전광판 아래 세 열이 작아지지 않게 한다.
    const narrow = MathUtils.clamp((1.65 - aspect) / 0.85, 0, 1);
    const setback = 5.35 + narrow * 2.65;
    const height = 4.2 + narrow * 0.1;
    const signTop = marqueePanel.y + marqueePanel.height / 2;
    upper = Math.atan2(height - signTop - 0.35, edge + setback + marqueePanel.z);
    lower = Math.atan2(height + rise + 0.98, setback - 0.22);
    bottom = lower;
    const axis = (upper + lower) / 2 + shift;
    const nearDepth = (setback - 0.22) * Math.cos(axis) + (height + rise + 0.98) * Math.sin(axis);
    minSpan = (width / 2 + 0.47) / (nearDepth * aspect);
    front.aspect = close.aspect = seatCamera.aspect = aspect;
    front.position.set(0, height, -edge - setback);
    sideSpan = 0;
    lastTime = 0;
    close.fov = MathUtils.radToDeg(2 * Math.atan(0.36 / Math.min(1, aspect)));
    close.updateProjectionMatrix();
  }

  // 앞쪽 낙하는 아래로, 난간을 넘는 낙하는 좌우로 필요한 만큼만 화각을 넓힌다.
  function overview(poses: readonly { position: Vector3; visible: boolean }[], at: number, approach = 0) {
    let target = lower;
    for (const { position, visible } of poses) {
      if (!visible || position.y > 0.5) continue;
      target = Math.max(target, Math.atan2(front.position.y - position.y + 0.6,
        position.z - front.position.z - 0.55));
    }
    const dt = Math.max(0, at - lastTime) / 1000;
    bottom = Math.max(target, MathUtils.damp(bottom, target, 6, dt));
    lastTime = at;
    const axis = (bottom + upper) / 2 + shift;
    const sin = Math.sin(axis);
    const cos = Math.cos(axis);
    // 기본 레이서의 회전 반경(최대 0.514m)에 여백을 둔 상자의 가장 가까운 깊이를 쓴다.
    const margin = 0.55;
    let required = 0;
    for (const pose of poses) {
      const { x, y, z } = pose.position;
      if (!pose.visible || Math.abs(x) <= width / 2 || isRearLanding(pose)) continue;
      const depth = (front.position.y - y) * sin + (z - front.position.z) * cos - margin * (Math.abs(sin) + cos);
      const halfWidth = (Math.abs(x) + margin) / Math.max(front.near, depth);
      required = Math.max(required, halfWidth / front.aspect);
    }
    sideSpan = Math.max(required, MathUtils.damp(sideSpan, required, 6, dt));
    // Use slopes at unit depth. Widening for a side exit scales both slopes
    // together, without moving the optical axis on screen.
    const halfFov = (bottom - upper) / 2;
    const lo = Math.tan(halfFov - shift);
    const hi = Math.tan(halfFov + shift);
    front.fov = MathUtils.radToDeg(2 * Math.atan(Math.max((lo + hi) / 2, minSpan, sideSpan)));
    // Ease in from a wider shot so the overhead sign stays inside the frame.
    front.zoom = 1 - approach * 0.1;
    front.rotation.set(-axis, Math.PI, 0, "YXZ");
    front.updateProjectionMatrix();
    front.projectionMatrix.elements[9] = (hi - lo) / (hi + lo);
    front.projectionMatrixInverse.copy(front.projectionMatrix).invert();
    front.updateMatrixWorld();
    return front;
  }

  const corner = new Vector3();
  const seatBounds = { left: 0, right: 0, top: 0, bottom: 0 };
  const seatCorners = [-1, 1].flatMap(side => [-1, 1].flatMap(end =>
    [0, 1.1].map(h => new Vector3(side * width / 2, end * rise + h, end * edge))));
  // Along the sightline from the belt centre to the fixed eye, height is
  // proportional to horizontal distance. Use resting silhouettes, never jumps.
  function seat(place: typeof seats[number], occupied: AudiencePlacement["seats"]) {
    const { x, z } = place;
    const distance = Math.hypot(x, z);
    const restingEye = place.y + place.size / 2;
    let eye = restingEye;
    function clear(fraction: number, obstacle: number) {
      if (fraction > 0 && fraction < 1 && restingEye * fraction <= obstacle) {
        eye = Math.max(eye, obstacle / fraction + 0.01);
      }
    }
    if (Math.abs(x) > width / 2) {
      // Inner top edges of the rail and its slightly raised light strip.
      const rail = (offset: number, height: number) => {
        const fraction = (width / 2 + offset) / Math.abs(x);
        const railZ = z * fraction;
        if (Math.abs(railZ + height * Math.sin(slope)) <= edge) {
          clear(fraction, railZ * Math.tan(slope) + height / Math.cos(slope));
        }
      };
      rail(0, RAIL_HEIGHT_METERS);
      rail(railStrip.offset - railStrip.width / 2, railStrip.y + railStrip.height / 2);
    }
    if (place.row) {
      occupied.forEach((member, index) => {
        const other = seats[index];
        if (!member || other.row >= place.row || other.section !== place.section) return;
        const offset = Math.abs(other.x * z - other.z * x) / distance;
        const radius = other.size / 2;
        if (offset > radius) return;
        // Billboards tilt with the camera. At grazing incidence the ray
        // passes one half-height above the centre in camera space.
        const along = (other.x * x + other.z * z) / distance;
        const center = other.y + radius;
        const pitch = Math.atan2(center, along) + Math.asin(radius / Math.hypot(along, center));
        clear(along / distance, along * Math.tan(pitch));
      });
    }
    seatCamera.position.set(x, eye, z);
    seatCamera.lookAt(0, 0, 0);
    seatCamera.updateMatrixWorld();
    // Fit the inclined belt and racer height to both axes without backing
    // away from the seat, even when the viewport is taller than it is wide.
    let tangent = 0.22;
    for (const point of seatCorners) {
      corner.copy(point).applyMatrix4(seatCamera.matrixWorldInverse);
      tangent = Math.max(tangent, Math.max(Math.abs(corner.x) / seatCamera.aspect, Math.abs(corner.y)) / -corner.z);
    }
    seatCamera.fov = MathUtils.radToDeg(2 * Math.atan(tangent * 1.08));
    seatCamera.updateProjectionMatrix();
    // Project the inclined deck and racer envelope into normalized screen space.
    seatBounds.left = seatBounds.top = 1;
    seatBounds.right = seatBounds.bottom = 0;
    for (const point of seatCorners) {
      corner.copy(point).project(seatCamera);
      const u = (1 + corner.x) / 2, v = (1 - corner.y) / 2;
      seatBounds.left = Math.min(seatBounds.left, u);
      seatBounds.right = Math.max(seatBounds.right, u);
      seatBounds.top = Math.min(seatBounds.top, v);
      seatBounds.bottom = Math.max(seatBounds.bottom, v);
    }
    return seatCamera;
  }

  function follow(position: Vector3, winner = false) {
    // 뒷끝과 옆 난간을 넘어갈 때도 카메라가 벨트 안에 갇히지 않도록 바깥쪽에서 본다.
    const side = MathUtils.smoothstep(Math.abs(position.x), width / 2 - 0.65, width / 2);
    const rear = MathUtils.smoothstep(position.z, edge - 2.6, edge - 0.3);
    const angle = (position.x < 0 ? -1 : 1) * side * 0.98 * (1 - 2 * rear) + rear * Math.PI;
    // Keep the winner centered at close range with the cheering front row behind it.
    if (winner) close.position.set(0.24, Math.max(-0.26, 0.1 - position.y), -1.84);
    else close.position.set(2.15 * Math.sin(angle), 1.48, -2.15 * Math.cos(angle));
    close.position.add(position);
    if (Math.abs(close.position.x) < 5.5 && close.position.z < 7.2) close.layers.enable(1);
    else close.layers.disable(1);
    close.lookAt(position);
    close.updateMatrixWorld();
    return close;
  }
  function isRearLanding({ position, visible }: { position: Vector3; visible: boolean }) {
    return visible && position.z > edge - 0.1 && position.y <= rise + 0.5;
  }

  function rearLanding(poses: readonly { position: Vector3; visible: boolean }[]) {
    let farthest = edge;
    let span = width / 2 + 0.9;
    for (const pose of poses) {
      if (!isRearLanding(pose)) continue;
      const { position } = pose;
      farthest = Math.max(farthest, position.z + 0.8);
      span = Math.max(span, Math.abs(position.x) + 0.6);
    }
    if (farthest === edge) return null;
    // 약간 내려다보되 전광판과 뒷벽은 근평면 뒤에 둔다.
    const z = Math.max(edge + 3, farthest);
    const y = FLOOR_Y_METERS / 2 + 0.38;
    rear.position.set(0, y + (z - edge) * 0.15, z);
    rear.lookAt(0, y, edge);
    rear.left = -span;
    rear.right = span;
    rear.top = Math.max(2.8, (farthest - edge) * 0.15 + 2.1, span * 0.8);
    rear.bottom = -rear.top;
    rear.updateProjectionMatrix();
    rear.updateMatrixWorld();
    return rear;
  }
  return { overview, top, resize, seatBounds, seat, follow, isRearLanding, rearLanding };
}
