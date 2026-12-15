import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import RAPIER from "@dimforge/rapier3d-compat";
import { PNG } from "pngjs";
import { Box3, Euler, Raycaster, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import baseRacers from "../src/entities/racer/base-racers.ts";

const { getBaseRacerSeedRows } = baseRacers;
const publicRoot = new URL("../public/", import.meta.url);
const expectedRacers = {
  CYLINDER: { "cola-can": "콜라 캔", "blue-duct-tape": "청테이프", "instant-noodle-cup": "컵라면" },
  ROUND: { watermelon: "수박", "tennis-ball": "테니스공", egg: "달걀" },
  BOX: { brick: "벽돌", "milk-carton": "우유팩", smartphone: "스마트폰" },
  IRREGULAR: { banana: "바나나", "rubber-duck": "러버덕", "toy-car": "미니카" },
};
const sizeMetres = 0.75;
const boundsToleranceMetres = sizeMetres * 0.05;
const axes = ["x", "y", "z"];

function assertNear(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
}

function getWorldVertices(scene) {
  const vertices = [];
  scene.updateMatrixWorld(true);
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const { position, color } = object.geometry.attributes;
    assert.ok(position.count > 0);
    assert.equal(color.count, position.count);
    for (let i = 0; i < position.count; i += 1) {
      const point = new Vector3().fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld);
      assert.ok(point.toArray().every(Number.isFinite));
      vertices.push(point);
    }
  });
  assert.ok(vertices.length > 0);
  return vertices;
}

test("the approved racers map one-to-one to deployed models and thumbnails", async () => {
  const rows = getBaseRacerSeedRows("base");
  const expectedIds = Object.values(expectedRacers).flatMap(Object.keys).sort();
  assert.deepEqual(rows.map(({ id }) => id).sort(), expectedIds);
  const expectedFiles = expectedIds.flatMap((id) => [`${id}.glb`, `${id}.png`]).sort();
  assert.deepEqual((await readdir(new URL("../public/racers/base/", import.meta.url))).sort(), expectedFiles);

  for (const { id, name, archetype, glbUrl, thumbnailUrl, mass, friction, restitution,
    rollingScore, stabilityScore, tags } of rows) {
    assert.equal(name, expectedRacers[archetype][id]);
    assert.equal(glbUrl, `/racers/base/${id}.glb`);
    assert.equal(thumbnailUrl, `/racers/base/${id}.png`);
    const thumbnail = PNG.sync.read(await readFile(new URL(`.${thumbnailUrl}`, publicRoot)));
    assert.deepEqual([thumbnail.width, thumbnail.height], [384, 384], id);
    assert.ok(Number.isFinite(mass) && mass > 0, id);
    assert.ok(Number.isFinite(friction) && friction >= 0, id);
    assert.ok(restitution >= 0 && restitution <= 1, id);
    for (const score of [rollingScore, stabilityScore]) {
      assert.ok(Number.isInteger(score) && score >= 0 && score <= 100, id);
    }
    assert.ok(tags.length > 0 && tags.every((tag) => /^#\S+$/.test(tag)), id);
  }
  const masses = rows.map(({ mass }) => mass);
  const ratio = Math.max(...masses) / Math.min(...masses);
  assert.ok(ratio >= 3 && ratio <= 5);
});

test("the deployed GLBs and Rapier convex hulls share size, origin and axes", async (t) => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  t.after(() => world.free());
  const loader = new GLTFLoader();
  // Signed diagonal extents preserve the banana's bend and the car's asymmetrical shape.
  const orientation = {
    banana: { direction: [1, 1, 0], min: -0.363, max: 0.190 },
    "toy-car": { direction: [1, 1, -1], min: -0.218, max: 0.174 },
  };

  for (const { id, glbUrl, colliderData: { version, points }, mass } of getBaseRacerSeedRows("base")) {
    await t.test(id, async () => {
      const bytes = await readFile(new URL(`.${glbUrl}`, publicRoot));
      const model = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
      assert.equal(model.parser.json.asset.version, "2.0");
      assert.deepEqual(model.parser.json.extensionsRequired ?? [], []);
      assert.ok(model.parser.json.buffers.every((buffer) => !buffer.uri));
      const vertices = getWorldVertices(model.scene);
      const modelBounds = new Box3().setFromPoints(vertices);
      assertNear(Math.max(...modelBounds.getSize(new Vector3()).toArray()), sizeMetres, 1e-6, "model length");
      assertNear(modelBounds.getCenter(new Vector3()).length(), 0, 1e-6, "model center");

      assert.equal(version, 1);
      assert.ok(points.length >= 12 && points.length % 3 === 0 && points.every(Number.isFinite));
      const hull = [];
      for (let i = 0; i < points.length; i += 3) {
        const point = new Vector3().fromArray(points, i);
        assert.ok(vertices.some((vertex) => point.distanceToSquared(vertex) <= 1e-12), "hull vertex alignment");
        hull.push(point);
      }
      const hullBounds = new Box3().setFromPoints(hull);
      for (const axis of axes) {
        assertNear(hullBounds.min[axis], modelBounds.min[axis], boundsToleranceMetres, `min ${axis}`);
        assertNear(hullBounds.max[axis], modelBounds.max[axis], boundsToleranceMetres, `max ${axis}`);
      }
      if (orientation[id]) {
        const { direction, min, max } = orientation[id];
        const diagonal = new Vector3(...direction).normalize();
        for (const shape of [vertices, hull]) {
          const projections = shape.map((point) => point.dot(diagonal));
          assertNear(Math.min(...projections), min, 0.01, "min signed diagonal");
          assertNear(Math.max(...projections), max, 0.01, "max signed diagonal");
        }
      }

      const desc = RAPIER.ColliderDesc.convexHull(Float32Array.from(points));
      assert.ok(desc);
      const collider = world.createCollider(desc.setMass(mass));
      assert.ok(collider.isValid());
      assert.equal(collider.shapeType(), RAPIER.ShapeType.ConvexPolyhedron);
      assertNear(collider.mass(), mass, 1e-6, "collider mass");
    });
  }
});

// 제작 코드나 편성에서 값을 가져오지 않고 승인된 최장축과 대조한다.
const arcadeLengths = {
  watermelon: 0.75, "cola-can": 0.54, egg: 0.40, "tennis-ball": 0.44,
  "blue-duct-tape": 0.50, "instant-noodle-cup": 0.60, brick: 0.68, "milk-carton": 0.65,
  smartphone: 0.58, banana: 0.67, "rubber-duck": 0.56, "toy-car": 0.62,
};

function checkIcon(bytes) {
  const { data, width, height } = PNG.sync.read(bytes);
  assert.deepEqual([width, height], [384, 384]);
  let opaque = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[4 * (y * width + x) + 3];
      if (Math.min(x, y, width - x - 1, height - y - 1) < 6) assert.equal(alpha, 0);
      if (alpha === 255) opaque++;
    }
  }
  assert.ok(opaque > width * height * 0.1);
}

function checkOpenings(id, scene) {
  // 충돌용 볼록 껍질과 달리 표시 메쉬에는 실제로 뚫린 구멍과 그 사이의 벽이 있어야 한다.
  if (id === "brick") {
    for (const x of [-0.20, -0.10, 0, 0.10, 0.20]) {
      const ray = new Raycaster(new Vector3(x, 0, 1), new Vector3(0, 0, -1));
      assert.equal(ray.intersectObject(scene).length > 0, Math.abs(x) === 0.10);
    }
  }
  if (id === "blue-duct-tape") {
    for (const y of [0, 0.14]) {
      const ray = new Raycaster(new Vector3(1, y, 0), new Vector3(-1, 0, 0));
      assert.equal(ray.intersectObject(scene).length > 0, y !== 0);
    }
  }
}

function checkArcadeHull(world, vertices, { version, points }, length) {
  assert.equal(version, 1);
  assert.ok(points.length >= 12 && points.length % 3 === 0 && points.every(Number.isFinite));
  for (let i = 0; i < points.length; i += 3) {
    const point = new Vector3().fromArray(points, i);
    assert.ok(vertices.some((vertex) => point.distanceToSquared(vertex) <= 1e-12), "hull vertex alignment");
  }
  const desc = RAPIER.ColliderDesc.convexHull(Float32Array.from(points));
  assert.ok(desc);
  const collider = world.createCollider(desc);
  assert.ok(collider.isValid());
  assert.equal(collider.shapeType(), RAPIER.ShapeType.ConvexPolyhedron);
  const actual = collider.vertices();
  const hull = [];
  for (let i = 0; i < actual.length; i += 3) hull.push(new Vector3().fromArray(actual, i));
  const bounds = new Box3().setFromPoints(vertices);
  const hullBounds = new Box3().setFromPoints(hull);
  const center = bounds.getCenter(new Vector3());
  const hullCenter = hullBounds.getCenter(new Vector3());
  assertNear(Math.max(...bounds.getSize(new Vector3()).toArray()), length, 1e-5, "model length");
  assertNear(center.length(), 0, 1e-6, "origin");
  for (const axis of axes) {
    assertNear(hullCenter[axis], center[axis], 0.002, `center ${axis}`);
    for (const edge of ["min", "max"]) {
      assertNear(hullBounds[edge][axis], bounds[edge][axis], length * 0.05, `${edge} ${axis}`);
    }
  }

  // 임의 회전 후의 높이는 모델 좌표로 되돌린 수직축에 대한 투영이다.
  // 구면 전체에서 방향을 고르게 골라 대표 자세 사이의 얇은 돌출부도 확인한다.
  const lowestAlong = (shape, axis) => {
    let low = Infinity;
    for (const point of shape) low = Math.min(low, point.dot(axis));
    return low;
  };
  const count = 2048;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count;
    const radius = Math.sqrt(1 - y * y);
    const axis = new Vector3(radius * Math.cos(i * goldenAngle), y, radius * Math.sin(i * goldenAngle));
    assertNear(lowestAlong(hull, axis), lowestAlong(vertices, axis), 0.005, `contact axis=${axis.toArray()}`);
  }

  const half = Math.PI / 2;
  for (const [x, z] of [[0, 0], [half, 0], [-half, 0], [0, half], [0, -half], [Math.PI, 0], [half / 2, half / 2]]) {
    const rotation = new Euler(x, 0, z);
    const lowest = (shape) => Math.min(...shape.map((v) => v.clone().applyEuler(rotation).y));
    assertNear(lowest(hull), lowest(vertices), 0.005, `contact x=${x} z=${z}`);
  }
}

test("arcade-v2 geometry, transparent icons and Rapier hulls meet the catalog contract", async (t) => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  t.after(() => world.free());
  const loader = new GLTFLoader();
  const root = new URL("racers/arcade-v2/", publicRoot);
  const colliders = JSON.parse(await readFile(new URL("../src/entities/racer/arcade-colliders.json", import.meta.url), "utf8"));
  const rows = getBaseRacerSeedRows();
  const ids = Object.keys(arcadeLengths).sort();
  assert.deepEqual(rows.map(r => r.id).sort(), ids);
  const legacy = getBaseRacerSeedRows("base");
  const physics = {
    "cola-can": [0.52, 0.4, 0.41],
    "blue-duct-tape": [0.78, 0.65, 0.23],
    "instant-noodle-cup": [0.5, 0.49, 0.2],
    "watermelon": [1.04, 0.46, 0.32],
    "tennis-ball": [0.84, 0.31, 0.47],
    "egg": [0.57, 0.32, 0.31],
    "brick": [1.29, 0.85, 0.46],
    "milk-carton": [1.15, 0.5, 0.17],
    "smartphone": [1.24, 0.12, 0.2],
    "banana": [0.58, 0.41, 0.2],
    "rubber-duck": [0.85, 0.57, 0.37],
    "toy-car": [0.4, 0.24, 0.56],
  };
  for (const [i, { id, glbUrl, thumbnailUrl, colliderData }] of rows.entries()) {
    assert.equal(glbUrl, `/racers/arcade-v2/${id}.glb`);
    assert.equal(thumbnailUrl, `/racers/arcade-v2/${id}.png`);
    assert.deepEqual(colliderData, colliders[id]);
    const [mass, friction, restitution] = physics[id];
    assert.deepEqual(rows[i], { ...legacy[i], glbUrl, thumbnailUrl, colliderData, mass, friction, restitution });
  }
  assert.deepEqual(Object.keys(colliders).sort(), ids);
  assert.deepEqual((await readdir(root)).sort(), ids.flatMap((id) => [`${id}.glb`, `${id}.png`]).sort());
  let glbBytes = 0;
  let pngBytes = 0;
  let triangles = 0;
  for (const id of ids) {
    await t.test(id, async () => {
      const glb = await readFile(new URL(`${id}.glb`, root));
      const png = await readFile(new URL(`${id}.png`, root));
      glbBytes += glb.length;
      pngBytes += png.length;
      checkIcon(png);
      const { scene, parser } = await loader.parseAsync(Uint8Array.from(glb).buffer, "");
      assert.equal(parser.json.asset.version, "2.0");
      assert.deepEqual(parser.json.extensionsRequired ?? [], []);
      assert.ok(parser.json.buffers.every((buffer) => !buffer.uri));
      const vertices = getWorldVertices(scene);
      scene.traverse((obj) => {
        if (!obj.isMesh) return;
        const geometry = obj.geometry;
        triangles += (geometry.index?.count ?? geometry.attributes.position.count) / 3;
      });
      checkOpenings(id, scene);
      checkArcadeHull(world, vertices, colliders[id], arcadeLengths[id]);
    });
  }
  assert.ok(glbBytes < 2758280, `${glbBytes} GLB bytes`);
  assert.ok(pngBytes < 1523809, `${pngBytes} PNG bytes`);
  assert.ok(triangles > 0 && triangles <= 24000, `${triangles} triangles`);
});
