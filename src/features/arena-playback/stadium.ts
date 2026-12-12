import * as THREE from "three";
import { FLOOR_Y_METERS, LIP_DEPTH_METERS, LIP_HEIGHT_METERS, RAIL_HEIGHT_METERS, RAIL_WIDTH_METERS } from "../race-simulation/track";
import type { TrackSettings } from "../../shared/replay/track";

type Paint = CanvasRenderingContext2D;

function texture(width: number, height: number, draw: (ctx: Paint) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("경기장 텍스처를 만들 수 없습니다.");
  draw(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  map.anisotropy = 4;
  return map;
}

function checks(ctx: Paint, x: number, y: number, size: number, count: number) {
  for (let i = 0; i < count; i++) {
    ctx.fillRect(x + i * size, y + (i % 2) * size, size, size);
  }
}

function hazard(ctx: Paint, x: number, y: number, width: number, height: number) {
  ctx.fillStyle = "#171416";
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = "#ffc232";
  for (let i = 0; i < width - height; i += height * 2) {
    for (let j = 0; j < height; j++) ctx.fillRect(x + i + j, y + j, height, 1);
  }
}

// 같은 경기와 시점에서는 관중과 전광판도 같은 위치에 보인다.
function stands(ctx: Paint) {
  ctx.fillStyle = "#19171a";
  ctx.fillRect(0, 0, 1024, 320);
  let seed = 37;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const shirts = ["#52454a", "#715047", "#356063", "#88523e", "#383137", "#35343b"];
  for (let row = 0; row < 5; row++) {
    const y = 49 + row * 24;
    ctx.fillStyle = "#403939";
    ctx.fillRect(0, y + 15, 1024, 3);
    for (let x = row % 2 * 6; x < 1024; x += 14) {
      const top = y - Math.floor(random() * 5);
      ctx.fillStyle = random() < 0.3 ? "#ad7352" : "#624d48";
      ctx.fillRect(x + 3, top, 7, 7);
      ctx.fillStyle = shirts[Math.floor(random() * shirts.length)];
      ctx.fillRect(x + 1, top + 7, 11, 8);
      if (random() < 0.4) ctx.fillRect(x + 1, top - 2, 10, 3);
      if (random() < 0.13) {
        ctx.fillStyle = random() < 0.5 ? "#ffd76e" : "#75d1bc";
        ctx.fillRect(x, top + 1, 2, 9);
      }
    }
  }
  ctx.fillStyle = "#b23e31";
  ctx.fillRect(0, 170, 1024, 22);
  ctx.fillStyle = "#ff8864";
  ctx.fillRect(0, 170, 1024, 3);
  ctx.fillStyle = "#ffdeb3";
  for (let i = 0; i < 1024; i += 128) checks(ctx, i, 175, 7, 12);
  hazard(ctx, 0, 248, 1024, 12);
  for (let x = 64; x < 1024; x += 128) {
    ctx.save();
    ctx.translate(0, 64);
    ctx.fillStyle = "#776b5c";
    ctx.fillRect(x - 33, 12, 66, 32);
    ctx.fillStyle = "#141214";
    ctx.fillRect(x - 31, 14, 62, 28);
    ctx.fillStyle = "#fff5cb";
    for (let i = -28; i < 28; i += 12) {
      ctx.fillRect(x + i, 17, 9, 9);
      ctx.fillRect(x + i, 29, 9, 9);
    }
    const beam = ctx.createLinearGradient(0, 39, 0, 165);
    beam.addColorStop(0, "#fff1b645");
    beam.addColorStop(1, "#fff1b600");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(x - 29, 39);
    ctx.lineTo(x + 29, 39);
    ctx.lineTo(x + 75, 165);
    ctx.lineTo(x - 75, 165);
    ctx.fill();
    ctx.restore();
  }
}

function marquee(ctx: Paint) {
  ctx.fillStyle = "#0e0d0e";
  ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = "#9b8c7f";
  ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, 250, 58);
  hazard(ctx, 8, 51, 240, 6);
  ctx.fillStyle = "#ffe9c0";
  checks(ctx, 11, 17, 10, 5);
  checks(ctx, 195, 17, 10, 5);
  // 5×7 도트 글자. 폰트 로드와 독립적으로 작은 전광판을 선명하게 유지한다.
  const letters = [[14,17,17,31,17,17,17], [30,17,17,30,20,18,17], [31,16,16,30,16,16,31],
    [17,25,25,21,19,19,17], [14,17,17,31,17,17,17]];
  letters.forEach((rows, i) => rows.forEach((bits, row) => {
    ctx.fillStyle = row < 3 ? "#fff3c4" : "#ffc536";
    for (let col = 0; col < 5; col++) {
      if (bits & (16 >> col)) ctx.fillRect(70 + 24 * i + 4 * col, 13 + row * 4, 4, 4);
    }
  }));
}

function beltMap(width: number) {
  const w = Math.round(width * 128);
  return texture(w, 256, ctx => {
    const rubber = ctx.createLinearGradient(0, 0, w, 0);
    rubber.addColorStop(0, "#100f15");
    rubber.addColorStop(0.12, "#2a292f");
    rubber.addColorStop(0.5, "#212025");
    rubber.addColorStop(0.88, "#2a292f");
    rubber.addColorStop(1, "#18171b");
    ctx.fillStyle = rubber;
    ctx.fillRect(0, 0, w, 256);
    for (let y = 0; y < 256; y += 8) {
      ctx.fillStyle = "#0000004d";
      ctx.fillRect(0, y, w, 2);
      ctx.fillStyle = "#eedde317";
      ctx.fillRect(0, y + 2, w, 1);
    }
    ctx.fillStyle = "#141419";
    ctx.fillRect(0, 0, w, 4);
    ctx.fillStyle = "#777175";
    ctx.fillRect(0, 4, w, 1);
    const lanes = width > 4 ? 4 : 2;
    for (let lane = 1; lane < lanes; lane++) {
      for (let y = 0; y < 256; y += 64) ctx.fillRect(lane * w / lanes - 1, y + 16, 3, 30);
    }
    for (const x of [20, w - 20]) {
      ctx.fillStyle = "#d7b579";
      ctx.fillRect(x - 1, 13, 3, 106);
      for (let y = 0; y < 40; y += 15) {
        for (let i = -11; i <= 11; i++) ctx.fillRect(x + i, 187 + y - Math.abs(i), 1, 7);
      }
    }
  });
}

export function createStadium(scene: THREE.Scene, track: TrackSettings) {
  const { widthMeters: width, lengthMeters: length } = track;
  const deck = new THREE.Group();
  const half = length / 2;
  scene.add(deck);
  const crowd = new THREE.MeshBasicMaterial({ map: texture(1024, 320, stands) });
  crowd.map!.minFilter = THREE.NearestMipmapNearestFilter;
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(24, 6.2), crowd);
    wall.position.set(6.25 * side, 0.1, 0);
    wall.rotation.y = -side * Math.PI / 2;
    scene.add(wall);
    const end = new THREE.Mesh(new THREE.PlaneGeometry(24, 5), crowd);
    end.position.set(0, -0.5, side * 12);
    end.rotation.y = side < 0 ? 0 : Math.PI;
    scene.add(end);
  }
  const board = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3),
    new THREE.MeshBasicMaterial({ map: texture(256, 64, marquee) }));
  board.position.set(0, 0.94, 8.4);
  board.rotation.y = Math.PI;
  scene.add(board);

  const tiles = texture(128, 128, ctx => {
    ctx.fillStyle = "#100e10";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#19181d";
    ctx.fillRect(1, 1, 126, 126);
    ctx.fillStyle = "#383438";
    for (const x of [5, 120]) for (const y of [5, 120]) ctx.fillRect(x, y, 3, 3);
  });
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  tiles.repeat.set(24, 24);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshLambertMaterial({ map: tiles }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y_METERS;
  floor.receiveShadow = true;
  scene.add(floor);

  const belt = beltMap(width);
  belt.wrapT = THREE.RepeatWrapping;
  belt.repeat.y = length / 2;
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(width, length), new THREE.MeshLambertMaterial({ map: belt }));
  surface.rotation.x = -Math.PI / 2;
  surface.receiveShadow = true;
  deck.add(surface);

  // 수백 개의 프레임, 볼트와 발광부를 재질별로 한 번에 그린다.
  const blocks: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
  function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number) {
    const matrix = new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z);
    blocks.push({ matrix, color: new THREE.Color(color) });
    return blocks.length - 1;
  }
  function batch(material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), material, blocks.length);
    blocks.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color);
    });
    blocks.length = 0;
    deck.add(mesh);
    return mesh;
  }
  box(width, 0.25, length, 0, -0.13, 0, 0x29272c);
  box(width, LIP_HEIGHT_METERS, LIP_DEPTH_METERS, 0, LIP_HEIGHT_METERS / 2, -half - LIP_DEPTH_METERS / 2, 0xffae38);
  box(width, 0.58, length - 0.4, 0, -0.56, 0, 0x4c494a);
  box(width, 0.4, 0.27, 0, -0.62, -half + 0.1, 0x29262a);
  box(width - 0.24, 0.25, length - 0.55, 0, -0.94, 0, 0x221f22);
  const warning = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.25, 0.24),
    new THREE.MeshBasicMaterial({ map: texture(320, 16, ctx => hazard(ctx, 0, 0, 320, 16)) }));
  warning.position.set(0, -0.62, -half - 0.045);
  warning.rotation.y = Math.PI;
  deck.add(warning);
  for (const side of [-1, 1]) {
    const x = (width / 2 + RAIL_WIDTH_METERS / 2) * side;
    box(RAIL_WIDTH_METERS, RAIL_HEIGHT_METERS, length, x, RAIL_HEIGHT_METERS / 2, 0, 0x8d8380);
    box(0.36, 0.46, length + 0.38, x + side * 0.08, -0.22, 0, 0x514c52);
    box(0.26, 0.05, 0.03, x + side * 0.08, -0.06, -half - 0.2, 0xbcb09c);
    box(0.32, 0.28, length + 0.26, x + side * 0.08, -0.57, 0, 0x282630);
    box(0.18, 0.1, length, x + side * 0.17, 0.048, 0, 0x211f23);
    for (let i = 0; i <= 12; i++) {
      const z = (i / 12 - 0.5) * length;
      box(0.15, 0.04, 0.12, x + side * 0.17, 0.12, z, 0x645e62);
      box(0.065, 0.05, 0.065, x + side * 0.17, 0.13, z, 0xbcb6a6);
    }
    for (const z of [half - 0.69, -half + 0.69]) {
      box(0.56, 3.3, 0.72, x * 0.77, -1.95, z, 0x252328);
      box(0.62, 0.48, 0.98, x * 0.77, -1.14, z, 0x433f43);
      box(0.84, 0.55, 1.2, x * 0.77, -2.92, z, 0x18171c);
      box(0.24, 2.8, 0.75, x * 0.77, -1.95, z, 0x544f50);
    }
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, width, 24),
      new THREE.MeshStandardMaterial({ color: 0x827b78, roughness: 0.42 }));
    roller.rotation.z = Math.PI / 2;
    roller.position.set(0, -0.22, half * side);
    deck.add(roller);
  }
  batch(new THREE.MeshLambertMaterial()).castShadow = true;

  const lamps: number[] = [];
  box(width - 0.24, 0.032, 0.03, 0, -0.78, -half - 0.04, 0xf37f45);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + 0.075);
    box(0.07, 1.4, 0.04, x * 0.77, -1.96, -half + 0.3, 0xff5035);
    box(0.07, 0.01, length, x, 0.148, 0, 0xffe7ad);
    box(0.04, 0.12, length, x + side * 0.26, -0.18, 0, 0xfd4e32);
    box(0.15, 0.05, 0.02, x + side * 0.08, -0.16, -half - 0.215, 0xffe7ad);
    box(0.23, 0.16, 0.02, x + side * 0.08, -0.18, -half - 0.2, 0xff553e);
    for (let i = 0; i < 12; i++) {
      lamps.push(box(0.11, 0.025, length / 12 - 0.14, x + side * 0.17, 0.11,
        ((i + 0.5) / 12 - 0.5) * length, 0xffffff));
    }
  }
  const leds = batch(new THREE.MeshBasicMaterial());
  const orange = new THREE.Color(0xfd4529);
  const gold = new THREE.Color(0xffcb39);
  const white = new THREE.Color(0xfffee2);
  const base = new THREE.Color();
  let previous = -1;
  return (incline: number, distance: number, speed: number) => {
    deck.rotation.x = -THREE.MathUtils.degToRad(incline);
    belt.offset.y = -distance / 2;
    const step = Math.floor(distance * 12 / length);
    if (previous === step) return;
    previous = step;
    base.lerpColors(orange, gold, Math.min(1, speed / track.regulationMaxSpeedMetersPerSecond));
    lamps.forEach((index, i) => leds.setColorAt(index, (i + step) % 6 === 0 ? white : base));
    leds.instanceColor!.needsUpdate = true;
  };
}
