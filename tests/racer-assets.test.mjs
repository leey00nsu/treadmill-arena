import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import RAPIER from "@dimforge/rapier3d-compat";
import { PNG } from "pngjs";
import { Box3, Vector3 } from "three";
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
  const rows = getBaseRacerSeedRows();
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

  for (const { id, glbUrl, colliderData: { version, points }, mass } of getBaseRacerSeedRows()) {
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
