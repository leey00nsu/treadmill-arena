import * as THREE from "three";
import { springStrengthAtTick } from "@/shared/replay/track";
import {
  FLOOR_Y_METERS,
  LIP_DEPTH_METERS,
  LIP_HEIGHT_METERS,
  RACE_TICK_CAP,
  RAIL_HEIGHT_METERS,
  RAIL_WIDTH_METERS,
  trackHudAtTick,
  type TrackSettings,
} from "@/features/race-simulation/track";
import { TRACK_THICKNESS_METERS } from "@/features/race-simulation/belt";

const tileMeters = 2;

function beltTexture(width: number, length: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * 256);
  canvas.height = tileMeters * 256;
  const ctx = canvas.getContext("2d")!;
  const w = canvas.width;
  const h = canvas.height;
  const rubber = ctx.createLinearGradient(0, 0, w, 0);
  rubber.addColorStop(0, "#172436");
  rubber.addColorStop(0.09, "#263854");
  rubber.addColorStop(0.5, "#303e54");
  rubber.addColorStop(0.91, "#263854");
  rubber.addColorStop(1, "#172436");
  ctx.fillStyle = rubber;
  ctx.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 5) {
    ctx.fillStyle = "#0c142449";
    ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = "#b2d9ff1a";
    ctx.fillRect(0, y + 2, w, 1);
  }
  for (let y = 0; y < h; y += h / 2) {
    ctx.fillStyle = "#101b2c";
    ctx.fillRect(0, y, w, 4);
    ctx.fillStyle = "#59718d";
    ctx.fillRect(0, y + 4, w, 2);
  }
  // 같은 타일에 이음매와 진행 방향 표시를 그려 함께 이동시킨다.
  for (const side of [-1, 1]) {
    const x = w / 2 + side * (w / 2 - 35);
    ctx.strokeStyle = "#aee9ff";
    ctx.lineWidth = 7;
    for (const y of [42, 67, 298, 323]) {
      ctx.beginPath();
      ctx.moveTo(x - 16, y + 12);
      ctx.lineTo(x, y);
      ctx.lineTo(x + 16, y + 12);
      ctx.stroke();
    }
    // 서로 다른 길이의 눈금과 넓은 사선을 둬 고속에서도 벨트의 진행 방향을 구분한다.
    ctx.fillStyle = "#9db5d4";
    for (let y = 0; y < h; y += 128) ctx.fillRect(x - side * 55, y + 25, 6, y === 0 ? 80 : 32);
    ctx.strokeStyle = "#7395ba66";
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(x - side * 80, 162);
    ctx.lineTo(w / 2, 76);
    ctx.stroke();
    ctx.fillStyle = "#73c3eb";
    ctx.fillRect(x + side * 25 - 2, 0, 4, h);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.y = length / tileMeters;
  texture.anisotropy = 8;
  return texture;
}

export function createTrack(track: TrackSettings) {
  const { widthMeters: width, lengthMeters: length } = track;
  const peakSpeed = trackHudAtTick(track, RACE_TICK_CAP).beltSpeedMetersPerSecond;
  const group = new THREE.Group();
  const texture = beltTexture(width, length);
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(width, length),
    new THREE.MeshStandardMaterial({ map: texture, roughness: 0.78 }));
  surface.rotation.x = -Math.PI / 2;
  surface.receiveShadow = true;
  group.add(surface);

  function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, lit = false) {
    const material = lit ? new THREE.MeshBasicMaterial({ color })
      : new THREE.MeshStandardMaterial({ color, metalness: 0.28, roughness: 0.44 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return material;
  }

  const thickness = TRACK_THICKNESS_METERS;
  box(width, thickness, length, 0, -thickness / 2 - 0.002, 0, 0x112237);
  // 난간과 반동판은 워커의 충돌체와 같은 위치·크기다. 끝선을 지나면 탈락한다.
  const rails = [-1, 1].map((sign) => {
    const edge = sign * (width + RAIL_WIDTH_METERS) / 2;
    const base = new THREE.Color(sign < 0 ? 0xff389d : 0x18eaff);
    const peak = new THREE.Color(sign < 0 ? 0xff762e : 0x92ff45);
    box(RAIL_WIDTH_METERS, RAIL_HEIGHT_METERS, length, edge, RAIL_HEIGHT_METERS / 2, 0, 0x203354);
    box(0.22, 0.26, length, edge, -0.13, 0, 0x375072);
    const lamp = box(0.11, 0.01, length, edge, RAIL_HEIGHT_METERS, 0, 0xffffff, true);
    const trim = box(0.018, 0.055, length, edge + sign * 0.11, -0.09, 0, 0xffffff, true);
    // 난간 안쪽에 빛이 번지는 띠를 겹쳐 접촉 지점을 밝힌다.
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, 0);
    gradient.addColorStop(0, "transparent");
    gradient.addColorStop(0.5, "white");
    gradient.addColorStop(1, "transparent");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, 1);
    const glow = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const band = new THREE.Mesh(new THREE.PlaneGeometry(0.86, length), glow);
    band.rotation.x = -Math.PI / 2;
    band.position.set(edge, RAIL_HEIGHT_METERS + 0.006, 0);
    group.add(band);
    return { lamp, trim, glow, base, peak };
  });
  const lip = -(length + LIP_DEPTH_METERS) / 2;
  box(width, LIP_HEIGHT_METERS, LIP_DEPTH_METERS, 0, LIP_HEIGHT_METERS / 2, lip, 0x516078);
  const activeLip = new THREE.Color(0xffba52);
  const idleLip = new THREE.Color(0x516078);
  const strip = box(width, 0.012, LIP_DEPTH_METERS / 2, 0, LIP_HEIGHT_METERS, lip, 0xffba52, true);
  box(width, 0.055, 0.02, 0, -0.03, length / 2, 0xffba52, true);
  for (const sign of [-1, 1]) {
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, width, 32),
      new THREE.MeshStandardMaterial({ color: 0x6d87a6, metalness: 0.4, roughness: 0.38 }));
    roller.rotation.z = Math.PI / 2;
    roller.position.set(0, -0.14, sign * length / 2);
    group.add(roller);
  }

  const floor = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180),
    new THREE.MeshStandardMaterial({ color: 0x0d1d33, roughness: 0.76 }));
  ground.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y_METERS;
  const grid = new THREE.GridHelper(120, 80, 0x335780, 0x213957);
  grid.position.y = 0.005;
  floor.add(ground, grid);
  return {
    group,
    floor,
    update(incline: number, distance: number, speed: number, tick: number) {
      strip.color.lerpColors(idleLip, activeLip, springStrengthAtTick(track, tick));
      const power = Math.min(1, speed / peakSpeed);
      for (const { lamp, trim, glow, base, peak } of rails) {
        lamp.color.lerpColors(base, peak, power);
        trim.color.copy(lamp.color);
        glow.color.copy(lamp.color);
        glow.opacity = 0.25 + 0.42 * power;
      }
      group.rotation.x = -THREE.MathUtils.degToRad(incline);
      // 평면의 +V가 트랙의 -Z이므로 무늬는 오프셋을 줄일 때 뒤로 흐른다.
      texture.offset.y = -distance / tileMeters;
    },
  };
}
