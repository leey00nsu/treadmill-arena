import assert from "node:assert/strict";
import { test } from "node:test";
import { Vector3, type Camera } from "three";
import { createCameras, nextView, type ArenaView } from "../src/features/arena-playback/camera";
import { labelBox } from "../src/features/arena-playback/labels";
import { landingBounds } from "../src/features/arena-playback/renderer";
import { getTrackSettings } from "../src/shared/replay/track";

function inFrame(camera: Camera, point: Vector3) {
  const projected = point.clone().project(camera);
  for (const value of projected.toArray()) assert.ok(Math.abs(value) < 1, projected.toArray().join(", "));
  return projected;
}

for (const preset of ["STANDARD", "BRAWL", "STEEP_INCLINE"] as const) {
  test(`${preset} 정면과 수직 탑뷰가 회전 전후의 네 모서리와 낙하를 담는다`, () => {
    const track = getTrackSettings(preset);
    const cameras = createCameras(track);
    const angle = track.startInclineDegrees * Math.PI / 180;
    for (const aspect of [938 / 549, 310 / 354, 740 / 240, 0.65]) {
      cameras.resize(aspect);
      const { top } = cameras;
      assert.ok(top.getWorldDirection(new Vector3()).distanceTo(new Vector3(0, -1, 0)) < 1e-10);
      const front = cameras.overview([], 10);
      for (const x of [-track.widthMeters / 2, track.widthMeters / 2]) {
        for (const z of [-4.5, 4.5]) {
          const corner = new Vector3(x, z * Math.sin(angle), z * Math.cos(angle));
          inFrame(front, corner);
          const p = inFrame(top, corner);
          assert.ok(p.y * z > 0 && p.x * x < 0);
          const raised = inFrame(top, corner.clone().setY(1.4));
          assert.ok(Math.hypot(p.x - raised.x, p.y - raised.y) < 1e-9);
        }
      }
      const position = new Vector3(-0.5, -2.6, -7.2);
      const landing = cameras.overview([{ position, visible: true }], 810);
      inFrame(landing, new Vector3(-0.5, -3, -7.2));
      inFrame(landing, new Vector3(0, 4.5 * Math.sin(angle), 4.5 * Math.cos(angle)));
    }
  });
}

test("모바일 정면은 좌우로 멀리 떨어진 테니스공을 착지까지 담고 원래 화각으로 복귀한다", () => {
  for (const [track, x, y, z] of [
    ["STANDARD", 4.937, -2.534, -4.096], // seed 1, tick 330
    ["STEEP_INCLINE", -5.831, -2.632, -7.832], // seed 4, tick 1296
  ] as const) {
    const cameras = createCameras(getTrackSettings(track));
    cameras.resize(328 / 336);
    const initial = cameras.overview([], 0).fov;
    const position = new Vector3(x, y, z);
    const camera = cameras.overview([{ position, visible: true }], 16);
    for (const dx of [-0.52, 0.52]) {
      for (const dy of [-0.52, 0.52]) {
        for (const dz of [-0.52, 0.52]) {
          inFrame(camera, position.clone().add(new Vector3(dx, dy, dz)));
        }
      }
    }
    const expanded = camera.fov;
    const easing = cameras.overview([{ position, visible: false }], 32).fov;
    assert.ok(initial < easing && easing < expanded);
    assert.ok(Math.abs(cameras.overview([], 3032).fov - initial) < 0.001);
  }
});

test("추적은 회전과 무관하게 대상 중심을 따라가며 앞뒤 끝과 옆 낙하 바깥에서 착지를 본다", () => {
  const cameras = createCameras(getTrackSettings("BRAWL"));
  cameras.resize(0.8);
  for (const [x, y, z] of [[0, 0.4, -4.5], [0, -1, -5], [0, -2.6, -5.6],
    [0.5, -2.6, 6.3], [-2.4, -2.7, -4.3], [2.3, -2.6, -2.6]]) {
    const position = new Vector3(x, y, z);
    const camera = cameras.follow(position);
    const p = inFrame(camera, position);
    assert.ok(Math.hypot(p.x, p.y) < 1e-9);
    assert.ok(camera.position.y > y);
    if (Math.abs(z) >= 4.5) assert.ok((camera.position.z - z) * z > 0);
    else assert.ok((camera.position.x - x) * x > 0);
  }
});

test("마지막 착지 표시 후 정면 한 프레임을 거쳐 동시 탈락한 공식 우승자를 비춘다", () => {
  const follow: ArenaView = { mode: "follow", lane: 1 };
  const visible = { visible: true };
  const hidden = { visible: false };
  assert.equal(nextView(follow, [hidden, visible], null), follow);
  const front = nextView(follow, [hidden, hidden], 1);
  assert.deepEqual(front, { mode: "front" });
  assert.equal(nextView(front, [hidden, hidden], null), front);
  assert.deepEqual(nextView(front, [hidden, hidden], 1), { mode: "winner", lane: 1 });
  assert.deepEqual(nextView(follow, [visible, hidden], null), { mode: "front" });
  assert.deepEqual(nextView({ mode: "top" }, [visible, hidden], null), { mode: "top" });
});

test("정면에서 벨트 뒤로 떨어진 벽돌은 후방에서 바닥까지 보이고 착지 표시 후 보조 화면을 닫는다", () => {
  const cameras = createCameras(getTrackSettings("SLIPPERY"));
  const position = new Vector3(0.699, -2.75, 5.271);
  const rear = cameras.rearLanding([{ position, visible: true }]);
  assert.ok(rear);
  assert.ok(rear.position.z > position.z && position.z > 4.5);
  inFrame(rear, position);
  inFrame(rear, position.clone().setY(-3));
  assert.equal(cameras.rearLanding([{ position, visible: false }]), null);
  assert.equal(cameras.rearLanding([{ position: new Vector3(0, -2.7, -5), visible: true }]), null);
});

test("후방 이름표 앵커는 실제 버퍼의 아래쪽 원점을 CSS 화면 좌상단으로 바꾼다", () => {
  // Explicit CSS corners and centre. At 2x the rounded 223px inset spans 111.5 CSS pixels.
  for (const [clientWidth, clientHeight, width, height, margin, w, h, left, top, cx, cy, right, bottom] of [
    [360, 336, 360, 336, 6, 112, 92, 6, 238, 62, 284, 118, 330],
    [360, 336, 720, 672, 12, 223, 184, 6, 238, 61.75, 284, 117.5, 330],
    [1280, 540, 1280, 540, 6, 180, 148, 6, 386, 96, 460, 186, 534],
    [1280, 540, 2560, 1080, 12, 360, 296, 6, 386, 96, 460, 186, 534],
    [1280, 540, 640, 270, 3, 90, 74, 6, 386, 96, 460, 186, 534],
  ]) {
    const bounds = landingBounds({ clientWidth, clientHeight, width, height }, margin, margin, w, h);
    for (const [x, y, expectedX, expectedY] of [
      [0, 0, left, top], [100, 0, right, top], [50, 50, cx, cy],
      [0, 100, left, bottom], [100, 100, right, bottom],
    ]) {
      const box = labelBox({ x, y, left: x, right: x, bottom: y }, bounds);
      assert.ok(Math.abs(box.left - expectedX) < 1e-8 && Math.abs(box.top - expectedY) < 1e-8);
    }
  }
});
