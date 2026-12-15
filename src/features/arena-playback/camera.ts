import { MathUtils, OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import { FLOOR_Y_METERS } from "../race-simulation/track";
import type { TrackSettings } from "../../shared/replay/track";

export type ArenaView =
  | { mode: "front" | "top" }
  | { mode: "follow" | "winner"; lane: number };

export function nextView(view: ArenaView, poses: readonly { visible: boolean }[], winner: number | null): ArenaView {
  // 추적 중 착지가 끝난 프레임은 반드시 정면으로 그린 다음 우승자를 비춘다.
  if (view.mode === "follow" && !poses[view.lane]?.visible) return { mode: "front" };
  if (winner !== null && view.mode !== "winner") return { mode: "winner", lane: winner };
  return view;
}

export function createCameras({ widthMeters: width, lengthMeters: length, startInclineDegrees }: TrackSettings) {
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

  let upper = 0;
  let lower = 0;
  let bottom = 0;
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

    // 앞쪽 낙하 공간과 뒤쪽 전광판 여백을 먼저 잡고, 좁은 세로 화면에서는 더 높이 올라간다.
    const narrow = MathUtils.clamp((1.65 - aspect) / 0.85, 0, 1);
    const setback = 6;
    const height = 3.9 + narrow * 2.4;
    const far = Math.atan2(height - rise, setback + 2 * edge);
    const floor = Math.atan2(height - FLOOR_Y_METERS, setback - 0.35);
    // Keep both seat rows legible under the taller sign. Falling racers expand the lower bound in overview.
    const pitch = far + (floor - far) * 0.26;
    const nearDepth = setback * Math.cos(pitch) + (height + rise - 0.8) * Math.sin(pitch);
    const vertical = Math.tan((floor - far) * (0.472 + narrow * 0.14));
    const horizontal = (width / 2 + 0.47) / (nearDepth * aspect);
    const halfFov = Math.atan(Math.max(vertical, horizontal));
    // Leave headroom above the second tier and the overhead scoreboard.
    upper = Math.min(pitch - halfFov, Math.atan2(height - 7.65, edge + setback + 9));
    lower = bottom = pitch + halfFov;
    front.aspect = close.aspect = aspect;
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
        position.z - front.position.z - 0.35));
    }
    const dt = Math.max(0, at - lastTime) / 1000;
    bottom = Math.max(target, MathUtils.damp(bottom, target, 6, dt));
    lastTime = at;
    const pitch = (bottom + upper) / 2;
    const sin = Math.sin(pitch);
    const cos = Math.cos(pitch);
    // 기본 레이서의 회전 반경(최대 0.514m)에 여백을 둔 상자의 가장 가까운 깊이를 쓴다.
    const margin = 0.55;
    let required = 0;
    for (const pose of poses) {
      const { x, y, z } = pose.position;
      if (!pose.visible || Math.abs(x) <= width / 2 || isRearLanding(pose)) continue;
      const depth = (front.position.y - y - margin) * sin + (z - front.position.z - margin) * cos;
      const halfWidth = (Math.abs(x) + margin) / Math.max(front.near, depth);
      required = Math.max(required, halfWidth / front.aspect);
    }
    sideSpan = Math.max(required, MathUtils.damp(sideSpan, required, 6, dt));
    front.fov = MathUtils.radToDeg(Math.max(bottom - upper, 2 * Math.atan(sideSpan)));
    // Ease in from a wider shot so the overhead sign stays inside the frame.
    front.zoom = 1 - approach * 0.1;
    front.rotation.set(-pitch, Math.PI, 0, "YXZ");
    front.updateProjectionMatrix();
    front.updateMatrixWorld();
    return front;
  }

  function follow(position: Vector3, winner = false) {
    // 뒷끝과 옆 난간을 넘어갈 때도 카메라가 벨트 안에 갇히지 않도록 바깥쪽에서 본다.
    const side = MathUtils.smoothstep(Math.abs(position.x), width / 2 - 0.65, width / 2);
    const rear = MathUtils.smoothstep(position.z, edge - 2.6, edge - 0.3);
    const angle = (position.x < 0 ? -1 : 1) * side * 0.98 * (1 - 2 * rear) + rear * Math.PI;
    // Keep the winner centered at close range with the cheering front row behind it.
    if (winner) close.position.set(0.24, 0.1, -1.84);
    else close.position.set(2.15 * Math.sin(angle), 1.48, -2.15 * Math.cos(angle));
    close.position.add(position);
    if (Math.abs(close.position.x) < 6.3 && close.position.z < 8.2) close.layers.enable(1);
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
  return { overview, top, resize, follow, isRearLanding, rearLanding };
}
