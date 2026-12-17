import * as THREE from "three";
import { disposeMeshes } from "../../entities/racer/model";
import type { MarqueeDisplay } from "../../shared/marquee";
import { DEFAULT_MARQUEE } from "./marquee-board";
import { railLights, railStrip, specialSurfaces } from "./track-surfaces";
import { marqueePanel, seats, tierRise } from "./seating";
import { FLOOR_Y_METERS, LIP_DEPTH_METERS, LIP_HEIGHT_METERS, RAIL_HEIGHT_METERS, RAIL_WIDTH_METERS } from "../race-simulation/track";
import { springStrengthAtTick, type TrackSettings } from "../../shared/replay/track";

type Paint = CanvasRenderingContext2D;

function texture(width: number, height: number, draw: (ctx: Paint, width: number, height: number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("경기장 텍스처를 만들 수 없습니다.");
  draw(ctx, width, height);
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

// The wall contains only a lighting rig and track markings. All seats are solid geometry.
function wall(ctx: Paint) {
  ctx.fillStyle = "#19171e";
  ctx.fillRect(0, 0, 1024, 320);
  for (let x = 0; x < 1024; x += 128) {
    ctx.fillStyle = "#28252c";
    ctx.fillRect(x + 1, 0, 124, 320);
    ctx.fillStyle = "#423d42";
    ctx.fillRect(x + 1, 0, 5, 320);
    ctx.fillRect(x + 12, 35, 104, 30);
    ctx.fillStyle = "#100f14";
    ctx.fillRect(x + 14, 37, 100, 26);
    ctx.fillStyle = "#ffe8ba";
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(x + 17 + i * 12, 40, 9, 8);
      ctx.fillRect(x + 17 + i * 12, 51, 9, 8);
    }
    const beam = ctx.createLinearGradient(0, 59, 0, 175);
    beam.addColorStop(0, "#ffdd9740");
    beam.addColorStop(1, "#ffdd9700");
    ctx.fillStyle = beam;
    ctx.fillRect(x + 16, 59, 96, 116);
    ctx.fillStyle = "#ae3c32";
    ctx.fillRect(x, 105, 128, 23);
    ctx.fillStyle = "#ffdcb0";
    checks(ctx, x + 4, 109, 7, 17);
  }
}

function drawMarquee(ctx: Paint, ad: MarqueeDisplay | null) {
  ctx.fillStyle = "#07090d";
  ctx.fillRect(0, 0, 1280, 240);
  ctx.fillStyle = "#17191c";
  for (let y = 12; y < 240; y += 12) {
    for (let x = 12; x < 1280; x += 12) ctx.fillRect(x, y, 3, 3);
  }
  ctx.strokeStyle = "#686464";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 1272, 232);
  for (const x of [12, 1252]) {
    for (let y = 20; y < 220; y += 28) {
      ctx.fillStyle = y < 104 ? "#62e4ec" : "#ffd43b";
      ctx.fillRect(x, y, 16, 16);
    }
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  function line(value: string, y: number, size: number, color: string) {
    ctx.fillStyle = ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.font = `700 ${size}px "Arena Galmuri", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
    // Canvas centers the advance width and em box, which can leave the ink off-center.
    const maxWidth = 1192;
    const metrics = ctx.measureText?.(value);
    const scale = metrics && metrics.width > maxWidth ? maxWidth / metrics.width : 1;
    const dx = metrics ? (metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) * scale / 2 : 0;
    const dy = metrics ? (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 : 0;
    ctx.fillText(value, 640 + dx, y + dy, maxWidth);
  }
  if (ad) {
    line(ad.title ? `[${ad.title}] ${ad.nickname}` : ad.nickname, 62, 74, "#85faff");
    line(ad.message, 164, 94, "#ffe269");
  } else {
    line(DEFAULT_MARQUEE, 120, 128, "#ffe269");
  }
  ctx.shadowBlur = 0;
}

// The nearer edge can switch from top to bottom as the front camera pitches.
function projectSign(camera: THREE.Camera, panelWidth: number) {
  const { y, z, height } = marqueePanel;
  const top = new THREE.Vector3(panelWidth / 2, y + height / 2, z).project(camera);
  const bottom = new THREE.Vector3(panelWidth / 2, y - height / 2, z).project(camera);
  return { top, bottom, span: Math.max(Math.abs(top.x), Math.abs(bottom.x)) };
}

// Fit the physical sign between the side walls and inside the front frustum.
export function signWidth(camera: THREE.Camera) {
  const { width } = marqueePanel;
  if (!(camera instanceof THREE.PerspectiveCamera)) return width;
  return width * Math.min(1, 0.97 / projectSign(camera, width).span);
}

export function signBounds(camera: THREE.Camera, panelWidth: number, width: number, height: number) {
  const { top, bottom, span } = projectSign(camera, panelWidth);
  return { left: (1 - span) * width / 2, right: (1 + span) * width / 2,
    top: (1 - top.y) * height / 2, bottom: (1 - bottom.y) * height / 2 };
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

function blockBatch(parent: THREE.Group) {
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
    parent.add(mesh);
    return mesh;
  }
  return { box, batch };
}

function createDeck(track: TrackSettings) {
  const { widthMeters: width, lengthMeters: length } = track;
  const deck = new THREE.Group();
  const half = length / 2;
  const { box, batch } = blockBatch(deck);
  const lights = railLights[track.preset];
  const belt = track.preset === "STANDARD" ? beltMap(width)
    : texture(Math.round(width * 128), 256, specialSurfaces[track.preset]);
  belt.wrapT = THREE.RepeatWrapping;
  belt.repeat.y = length / 2;
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(width, length), new THREE.MeshLambertMaterial({ map: belt }));
  surface.rotation.x = -Math.PI / 2;
  surface.receiveShadow = true;
  deck.add(surface);

  box(width, 0.25, length, 0, -0.13, 0, 0x29272c);
  const lip = box(width, LIP_HEIGHT_METERS, LIP_DEPTH_METERS, 0, LIP_HEIGHT_METERS / 2, -half - LIP_DEPTH_METERS / 2, 0xffae38);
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
  const frame = batch(new THREE.MeshLambertMaterial());
  frame.castShadow = true;
  const activeLip = new THREE.Color(0xffae38);
  const idleLip = new THREE.Color(0x514c52);
  let lastStrength = 1;

  const lamps: number[] = [];
  box(width - 0.24, 0.032, 0.03, 0, -0.78, -half - 0.04, 0xf37f45);
  for (const side of [-1, 1]) {
    const x = side * (width / 2 + railStrip.offset);
    box(0.07, 1.4, 0.04, x * 0.77, -1.96, -half + 0.3, 0xff5035);
    box(railStrip.width, railStrip.height, length, x, railStrip.y, 0, lights.strip);
    box(0.04, 0.12, length, x + side * 0.26, -0.18, 0, lights.side);
    box(0.15, 0.05, 0.02, x + side * 0.08, -0.16, -half - 0.215, lights.strip);
    box(0.23, 0.16, 0.02, x + side * 0.08, -0.18, -half - 0.2, lights.cap);
    for (let i = 0; i < 12; i++) {
      lamps.push(box(0.11, 0.025, length / 12 - 0.14, x + side * 0.17, 0.11,
        ((i + 0.5) / 12 - 0.5) * length, 0xffffff));
    }
  }
  const leds = batch(new THREE.MeshBasicMaterial());
  const slow = new THREE.Color(lights.slow);
  const fast = new THREE.Color(lights.fast);
  const pulse = new THREE.Color(lights.pulse);
  const base = new THREE.Color();
  let previous = -1;
  function update(incline: number, distance: number, speed: number, tick: number) {
    const strength = springStrengthAtTick(track, tick);
    if (lastStrength !== strength) {
      frame.setColorAt(lip, base.lerpColors(idleLip, activeLip, strength));
      frame.instanceColor!.needsUpdate = true;
      lastStrength = strength;
    }
    deck.rotation.x = -THREE.MathUtils.degToRad(incline);
    belt.offset.y = -distance / 2;
    const step = Math.floor(distance * 12 / length);
    if (previous === step) return;
    previous = step;
    base.lerpColors(slow, fast, Math.min(1, speed / track.regulationMaxSpeedMetersPerSecond));
    lamps.forEach((index, i) => leds.setColorAt(index, (i + step) % 6 === 0 ? pulse : base));
    leds.instanceColor!.needsUpdate = true;
  }
  return { deck, update };
}

export function createStadium(scene: THREE.Scene, track: TrackSettings) {
  let current = createDeck(track);
  scene.add(current.deck);
  function replace(next: TrackSettings) {
    const previous = current.deck;
    current = createDeck(next);
    scene.add(current.deck);
    previous.removeFromParent();
    disposeMeshes(previous);
  }
  const stands = new THREE.Group();
  scene.add(stands);
  const backdrop = new THREE.MeshBasicMaterial({ map: texture(1024, 320, wall) });
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(24, 14), backdrop);
    wing.position.set(11 * side, 4, 0);
    wing.rotation.y = -side * Math.PI / 2;
    stands.add(wing);
  }
  const end = new THREE.Mesh(new THREE.PlaneGeometry(22, 14), backdrop);
  end.position.set(0, 4, 12);
  end.rotation.y = Math.PI;
  stands.add(end);
  // Only the seats look back towards the open end behind the front camera.
  const opposite = new THREE.Mesh(end.geometry, backdrop);
  opposite.position.set(0, 4, -12);
  opposite.layers.set(2);
  scene.add(opposite);
  const boardMap = texture(1280, 240, ctx => drawMarquee(ctx, null));
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1, marqueePanel.height), new THREE.MeshBasicMaterial({ map: boardMap }));
  board.position.set(0, marqueePanel.y, marqueePanel.z);
  board.rotation.y = Math.PI;
  stands.add(board);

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

  const { box, batch } = blockBatch(stands);
  // Local axes run across the bank and away from the track. The cushion top
  // is the exact foot of the billboard, with a stepped riser down to the floor.
  for (const { x, y, z, side, row, pitch, depth } of seats) {
    function block(w: number, h: number, d: number, u: number, v: number, back: number, color: number) {
      if (side) box(d, h, w, x + side * back, y + v, z + u, color);
      else box(w, h, d, x + u, y + v, z + back, color);
    }
    const rise = y - FLOOR_Y_METERS - 0.36;
    block(pitch, rise, depth, 0, -0.36 - rise / 2, 0.32, 0x14131a);
    block(pitch, 0.13, depth, 0, -0.295, 0.32, 0x37343e);
    block(1.02, 0.11, 0.82, 0, -0.175, 0, 0x451c23);
    block(1.02, 0.12, 0.82, 0, -0.06, 0, 0x983133);
    block(0.94, 0.43, 0.16, 0, 0.125, 0.46, 0x702630);
    block(0.94, 0.09, 0.16, 0, 0.475, 0.46, 0xbf493a);
    for (const sign of [-1, 1]) block(0.1, 0.26, 0.66, sign * 0.51, -0.06, 0, 0x312f38);
    const face = 0.31 - depth / 2;
    block(pitch - 0.05, 0.38, 0.05, 0, -0.59, face, 0x37313a);
    block(pitch - 0.08, 0.065, 0.07, 0, -0.43, face, row ? 0xd86445 : 0xffb75a);
    if (!row) {
      block(pitch - 0.12, 0.1, 0.07, 0, -0.72, face, 0x1b1920);
      for (let i = -1; i <= 1; i++) block(0.13, 0.1, 0.08, i * 0.21, -0.59, face, 0xe6cfa6);
    }
  }
  for (const sign of [-1, 1]) {
    // The stairs meet the platform below each central tier.
    const first = seats[0];
    const aisle = sign * ((first.column + 0.5) * first.pitch + 0.75);
    const tread = first.depth / 5;
    for (let i = -10; i <= 10; i++) {
      const h = first.y - FLOOR_Y_METERS - 0.23 + i * tierRise / 5;
      const z = first.z + i * tread;
      box(1.4, h, tread, aisle, FLOOR_Y_METERS + h / 2, z, 0x36303a);
      box(1.24, 0.085, 0.1, aisle, FLOOR_Y_METERS + h - 0.04, z - 0.12, 0xe09e58);
    }
    // Suspend the board from the side walls, clear of the rear tier.
    box(22, 0.2, 0.2, 0, marqueePanel.y + sign * (marqueePanel.height / 2 - 0.1), marqueePanel.z + 0.12, 0x52454b);
    box(0.08, 0.14, 10.8, sign * 5.82, -2.4, -0.75, 0xd64c33);
  }
  box(13.6, 0.14, 0.08, 0, -2.4, 7.44, 0xd64c33);
  batch(new THREE.MeshLambertMaterial());
  // Omit the banks in the rear inset and when a follow camera crosses a stand.
  stands.traverse(object => object.layers.set(1));

  let shown: MarqueeDisplay | null = null;
  function update(incline: number, distance: number, speed: number, tick: number, ad: MarqueeDisplay | null, camera: THREE.Camera) {
    // The belt can be stationary for the entire advertising interval.
    if (ad?.message !== shown?.message || ad?.nickname !== shown?.nickname || ad?.title !== shown?.title) {
      drawMarquee(boardMap.image.getContext("2d")!, ad);
      boardMap.needsUpdate = true;
      shown = ad;
    }
    board.scale.x = signWidth(camera);
    current.update(incline, distance, speed, tick);
    return board;
  }
  return Object.assign(update, { replace });
}
