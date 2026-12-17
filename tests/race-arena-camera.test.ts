import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera, Vector3, type Camera } from "three";
import { createCameras, nextView, type ArenaView } from "../src/features/arena-playback/camera";
import { seats } from "../src/features/arena-playback/seating";
import { bubblePosition } from "../src/features/arena-playback/cheer-board";
import { projectSeat, spectatorCenter } from "../src/features/arena-playback/spectators";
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
    for (const [w, h, expectedWidth, expectedLength] of [
      [942, 475, 327, 179], [328, 332, 216, 108], [938, 549], [310, 354], [740, 240], [260, 400],
    ]) {
      cameras.resize(w / h, h);
      const { top } = cameras;
      assert.ok(top.getWorldDirection(new Vector3()).distanceTo(new Vector3(0, -1, 0)) < 1e-10);
      const front = cameras.overview([], 10);
      if (preset === "STANDARD" && expectedWidth) {
        const near = new Vector3(2.5, -4.5 * Math.sin(angle), -4.5 * Math.cos(angle));
        const left = inFrame(front, near);
        const right = inFrame(front, near.clone().setX(-2.5));
        const far = inFrame(front, near.clone().negate());
        const width = Math.round((right.x - left.x) * w / 2);
        const length = Math.round((far.y - left.y) * h / 2);
        assert.ok(Math.abs(width - expectedWidth) <= 2 && Math.abs(length - expectedLength) <= 2,
          `${w}×${h} belt: ${width}×${length}`);
        assert.ok(left.unproject(front).distanceTo(near) < 1e-8);
      }
      for (const x of [-track.widthMeters / 2 - 0.35, track.widthMeters / 2 + 0.35]) {
        const roller = inFrame(front, new Vector3(x, -4.5 * Math.sin(angle) - 0.9, -4.5 * Math.cos(angle) - 0.22));
        assert.ok((1 + roller.y) * h / 2 > 2);
      }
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

test("관중 머리는 CSS 좌표로 투영하고 시야 뒤의 좌우와 가려진 방향도 보존한다", () => {
  const camera = new PerspectiveCamera(90, 2, 0.1, 100);
  camera.updateMatrixWorld();
  const project = (x: number, y: number, z: number) => projectSeat(camera, new Vector3(x, y, z), 2, 800, 400);
  const center = project(0, 0, -10);
  assert.equal(center.edge, null);
  assert.equal(center.x, 400);
  assert.equal(center.y, 180);
  assert.ok(Math.abs(center.size - 40) < 1e-8);
  assert.equal(project(-5, 2, -10).x, 300);
  assert.equal(project(-5, 2, -10).y, 140);
  for (const z of [-10, 0, 10]) {
    const left = project(-30, 0, z);
    const right = project(30, 0, z);
    assert.equal(left.x, 0);
    assert.equal(right.x, 800);
    assert.equal(left.edge, z < 0 ? "outside" : "behind");
    assert.equal(right.edge, left.edge);
    assert.ok([left.y, right.y].every(y => Math.abs(y - 200) < 1e-8));
  }
  const blocked = projectSeat(camera, new Vector3(0, 2, -10), 2, 800, 400,
    [{ left: 380, right: 420, top: 140, bottom: 180 }]);
  assert.equal(blocked.edge, "occluded");
  assert.equal(blocked.y, 0);
  assert.equal(projectSeat(camera, new Vector3(2, 0, -10), 0, 800, 400, [], true).x, 800);
});

test("실제 69석은 정면 3열 중앙부터 양쪽 3열로 이어지고 탑뷰의 내 자리 방향이 유지된다", () => {
  assert.equal(seats.length, 69);
  assert.deepEqual([0, 1, 11, 22, 33, 34, 67, 68].map(i => seats[i].section),
    ["front", "front", "front", "front", "left", "right", "left", "right"]);
  assert.equal(new Set(seats.map(s => [s.x, s.y, s.z].join())).size, 69);
  for (const section of ["front", "left", "right"]) {
    for (const row of [0, 1, 2]) {
      const bank = seats.filter(s => s.section === section && s.row === row);
      assert.equal(bank.length, section === "front" ? 11 : 6);
      for (const seat of bank) {
        assert.ok(Math.abs(seat.y + seat.size / 2 - (section === "front" ? 3.5 : 3) - row * 1.8) < 1e-8);
        if (!row) {
          const ratio = section === "front" ? seat.z / 8.95 : Math.abs(seat.x) / 7.1;
          assert.ok(ratio >= 0.85 && ratio <= 0.9);
        }
      }
    }
  }
  const cameras = createCameras(getTrackSettings("STANDARD"));
  for (const [w, h] of [[942, 475], [942, 415], [358, 338], [328, 332], [288, 304]]) {
    cameras.resize(w / h);
    const project = (i: number, camera: Camera) => {
      const s = seats[i];
      return projectSeat(camera, new Vector3(s.x, s.y + s.size / 2, s.z), s.size, w, h);
    };
    const front = cameras.overview([], 0);
    const first = project(0, front);
    assert.equal(first.edge, null);
    assert.ok(Math.abs(first.x - w / 2) < 1e-7 && first.size >= 18);
    assert.ok(project(1, front).x < first.x && project(2, front).x > first.x);
    assert.ok(project(22, front).y < project(11, front).y && project(11, front).y < first.y);
    for (const [outer, inner] of [[33, 9], [34, 10]]) {
      const side = project(outer, front), middle = project(inner, front);
      assert.equal(side.edge, null);
      assert.equal(middle.edge, null);
      assert.ok(Math.abs(side.x - middle.x) > (side.size + middle.size) / 2);
    }
    assert.equal(project(0, cameras.top).edge, "outside");
    assert.equal(project(0, cameras.top).y, 0);
    assert.ok(project(67, cameras.top).x < w / 2 && project(68, cameras.top).x > w / 2);
  }
});

test("탑뷰의 벨트 위아래에 방향 말풍선과 테두리가 들어간다", () => {
  const track = getTrackSettings("STANDARD");
  const cameras = createCameras(track);
  for (const [w, h] of [[942, 445], [358, 338], [288, 304]]) {
    cameras.resize(w / h, h);
    for (const side of [-1, 1]) {
      const projected = new Vector3(0, 0, side * track.lengthMeters / 2).project(cameras.top);
      assert.ok((1 - Math.abs(projected.y)) * h / 2 >= 47.99);
    }
  }
});

test("정면·탑뷰·추적의 좌석 중심과 머리, 말풍선 꼬리는 같은 CSS 변위를 따른다", () => {
  const cameras = createCameras(getTrackSettings("STANDARD"));
  const rest = { lift: 0, pixels: 0, lean: 0, burst: 0 };
  for (const [w, h] of [[942, 445], [358, 338], [288, 304]]) {
    cameras.resize(w / h, h);
    for (const camera of [cameras.overview([], 0), cameras.top, cameras.follow(new Vector3(0, 0.5, 1))]) {
      // Put the billboard at screen centre, six metres deep even for a shifted lens.
      const depth = new Vector3(0, 0, -6).applyMatrix4(camera.projectionMatrix).z;
      const center = new Vector3(0, 0, depth).unproject(camera);
      const seat = { ...seats[0], x: center.x, y: center.y - 0.64, z: center.z };
      const project = (pose: typeof rest) => projectSeat(camera, spectatorCenter(camera, h, seat, pose), 1.28, w, h);
      const base = project(rest);
      assert.equal(base.edge, null);
      assert.ok(Math.abs(base.y + base.size / 2 - h / 2) < 1e-7);
      for (const pixels of [1, 2, 3]) {
        const bob = project({ ...rest, pixels });
        assert.ok(Math.abs(base.y - bob.y - pixels) < 1e-7);
        assert.ok(Math.abs(bob.x - w / 2) < 1e-7);
      }
      for (const lean of [-0.15, 0.15]) {
        const point = project({ ...rest, lean });
        assert.equal(Math.sign(point.x - base.x), Math.sign(lean));
        const label = bubblePosition(point, w, h, 110, 28);
        assert.ok(Math.abs(label.left + label.tail - point.x) < 1e-7);
      }
      const peak = project({ ...rest, lift: 0.62, burst: 2 });
      assert.equal(peak.edge, null);
      assert.ok(Math.abs(base.y - peak.y - base.size * 0.62) < 1e-7);
      assert.deepEqual(project(rest), base);
    }
  }
});

test("우승 클로즈업은 레이서를 중앙에 두고 모바일에서도 첫 줄의 점프 정점을 담는다", () => {
  const cameras = createCameras(getTrackSettings("STANDARD"));
  for (const [w, h] of [[942, 445], [358, 338], [288, 304]]) {
    cameras.resize(w / h, h);
    const winner = new Vector3(0, 0.45, 0);
    const camera = cameras.follow(winner, true);
    const focus = inFrame(camera, winner);
    assert.ok(Math.hypot(focus.x, focus.y) < 1e-7);
    const peak = { lift: 0.38, pixels: 0, lean: 0, burst: 0 };
    const visible = seats.slice(0, 7).map(s => projectSeat(camera, spectatorCenter(camera, h, s, peak), s.size, w, h))
      .filter(point => !point.edge);
    assert.ok(visible.length >= 5);
    assert.ok(visible.some(p => p.x < w / 2) && visible.some(p => p.x > w / 2));
  }
});

test("288×227 탑뷰의 34·42번 좌석은 점프 도중에도 말풍선이 벨트와 발신자를 피한다", () => {
  const track = getTrackSettings("STANDARD");
  const cameras = createCameras(track);
  cameras.resize(288 / 227, 227);
  const half = 288 * track.widthMeters / (4 * cameras.top.right);
  for (const index of [33, 41]) {
    const seat = seats[index];
    const center = new Vector3(seat.x, seat.y + seat.size / 2, seat.z);
    const rest = projectSeat(cameras.top, center, seat.size, 288, 227);
    assert.equal(rest.edge, null);
    let last = 0;
    for (const lift of [0, 0.465, 0.62, 0.465, 0]) {
      const position = spectatorCenter(cameras.top, 227, seat, { lift, pixels: 0, lean: 0, burst: 0 });
      const point = projectSeat(cameras.top, position, seat.size, 288, 227);
      assert.equal(point.edge, null);
      point.restingY = rest.y;
      const width = bubblePosition(point, 288, 227, 145, 23, half).maxWidth!;
      const box = bubblePosition(point, 288, 227, width, 38, half);
      assert.ok(box.left + width < 144 - half);
      assert.ok(box.top + 38 < point.y || box.top > point.y + point.size);
      if (last) assert.ok(Math.abs(box.top - last) < 12);
      last = box.top;
    }
  }
});

test("내 시점은 모든 좌석의 눈과 트랙 중심을 잇고 난간·앞줄을 넘는 만큼만 올린다", () => {
  assert.equal(seats.length, 69);
  const occupied = seats.map((_, i) => ({ key: String(i), order: i + 1, avatar: "default", title: null }));
  for (const preset of ["STANDARD", "BRAWL", "STEEP_INCLINE"] as const) {
    const track = getTrackSettings(preset);
    const cameras = createCameras(track);
    const angle = track.startInclineDegrees * Math.PI / 180;
    const half = track.widthMeters / 2;
    let raised = 0;
    for (const place of seats) {
      const distance = Math.hypot(place.x, place.z);
      const eye = place.y + place.size / 2;
      // Independently intersect the ray with the inclined rail and lamp
      // tops in deck coordinates. Heights and offsets are in metres.
      const obstacles: { at: number; top: number; radius: number }[] = [];
      for (const [x, y] of [[half, 0.14], [half + 0.04, 0.153]]) {
        if (Math.abs(place.x) <= x) continue;
        const at = x * distance / Math.abs(place.x);
        const z = (place.z * at / distance + y * Math.sin(angle)) / Math.cos(angle);
        if (Math.abs(z) <= 4.5) obstacles.push({ at, top: z * Math.sin(angle) + y * Math.cos(angle), radius: 0 });
      }
      if (place.row) {
        const direction = new Vector3(place.x, 0, place.z).normalize();
        for (const other of seats) {
          if (other.row >= place.row || other.section !== place.section) continue;
          const point = new Vector3(other.x, 0, other.z);
          const at = direction.dot(point);
          if (point.distanceTo(direction.clone().multiplyScalar(at)) <= other.size / 2) {
            obstacles.push({ at, top: other.y + other.size / 2, radius: other.size / 2 });
          }
        }
      }
      // Signed perpendicular gap from each camera-facing sprite centre to the sightline.
      const clear = (height: number) => obstacles.every(({ at, top, radius }) =>
        (height * at - top * distance) / Math.hypot(height, distance) > radius + 1e-10);
      if (!clear(eye)) raised++;
      for (const aspect of [942 / 475, 328 / 328, 288 / 390, 740 / 240]) {
        cameras.resize(aspect);
        const camera = cameras.seat(place, occupied);
        assert.equal(camera.position.x, place.x);
        assert.equal(camera.position.z, place.z);
        if (clear(eye)) assert.equal(camera.position.y, eye);
        else {
          assert.ok(clear(camera.position.y));
          assert.ok(!clear(camera.position.y - 0.01));
        }
        const center = inFrame(camera, new Vector3());
        assert.ok(Math.hypot(center.x, center.y) < 1e-8);
        for (const other of seats) {
          if (other.section !== place.section || other.row >= place.row) continue;
          for (const [lean, lift] of [[-0.15, 0], [0.15, 0], [0, 0.62]]) {
            const point = spectatorCenter(camera, 328, other, { lean, lift, pixels: 0, burst: 0 }, new Vector3(), true);
            point.applyMatrix4(camera.matrixWorldInverse);
            assert.ok(Math.abs(point.x) > other.size / 2 || point.y + other.size / 2 < 0);
          }
        }
        for (const x of [-half, half]) for (const z of [-4.5, 4.5]) {
          for (const height of [0, 1.1]) inFrame(camera, new Vector3(x, z * Math.sin(angle) + height, z * Math.cos(angle)));
        }
      }
    }
    assert.ok(raised > 0 && raised < seats.length);
  }
});

test("앞줄이 비면 보정을 풀고 관중 점프가 시야선을 가리거나 눈높이를 바꾸지 않는다", () => {
  const cameras = createCameras(getTrackSettings("STANDARD"));
  cameras.resize(1);
  // Force an obstruction by each earlier row separately and both together.
  const back = { ...seats[22], y: 4.6 };
  const member = { key: "one", order: 1, avatar: "default", title: null };
  for (const indices of [[0], [11], [0, 11]]) {
    const occupied = seats.map((_, i) => indices.includes(i) ? { ...member, key: String(i) } : null);
    const camera = cameras.seat(back, occupied);
    const height = camera.position.y;
    const gap = (eye: number) => Math.min(...indices.map(i => {
      const front = seats[i];
      return (eye * front.z - back.z * (front.y + front.size / 2)) / Math.hypot(back.z, eye) - front.size / 2;
    }));
    assert.ok(gap(height) > 0 && Math.abs(gap(height - 0.01)) < 1e-8);
    for (const i of indices) {
      const center = spectatorCenter(camera, 328, seats[i], { lift: 0.62, lean: 0, pixels: 0, burst: 2 }, new Vector3(), true);
      assert.ok(center.applyMatrix4(camera.matrixWorldInverse).y + seats[i].size / 2 < 0);
    }
    assert.equal(camera.position.y, height);
  }
  assert.equal(cameras.seat(back, []).position.y, back.y + back.size / 2);
});

test("내 시점에서 옆 관중의 방향 말풍선은 벨트와 레이서 위아래로 피한다", () => {
  const cameras = createCameras(getTrackSettings("STANDARD"));
  cameras.resize(1, 328);
  cameras.seat(seats[5], []);
  const box = cameras.seatBounds;
  for (const x of [0, 328]) {
    const point = { x, y: 164, angle: 0, size: 0, edge: "outside" as const };
    const { top } = bubblePosition(point, 328, 328, 120, 31, undefined, undefined, "seat", box);
    assert.ok(top + 31 <= box.top * 328 || top >= box.bottom * 328);
    assert.ok(top >= 0 && top + 31 <= 328);
  }
});
