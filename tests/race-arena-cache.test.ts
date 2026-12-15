import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import * as THREE from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { RacerCache } from "../src/features/arena-playback/racer-cache";

const entries = getBaseRacerSeedRows().map(({ id, name, glbUrl }) => ({ racerId: id, name, glbUrl }));
const signal = () => new AbortController().signal;
const aborted = { name: "AbortError" };

function fixture(t: TestContext) {
  const requests: string[] = [];
  const signals: AbortSignal[] = [];
  const parses: string[] = [];
  const releases = { geometry: 0, material: 0, texture: 0 };
  const idle = new Set<() => void>();
  const controls: { fetch: (url: string) => Promise<Response>; parse: (url: string) => Promise<void> } = {
    fetch: async (url: string) => new Response(url),
    parse: async () => {},
  };
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    requests.push(url);
    signals.push(init.signal!);
    return controls.fetch(url);
  });
  const cache = new RacerCache({
    async parseAsync(data) {
      const url = new TextDecoder().decode(data as ArrayBuffer);
      parses.push(url);
      await controls.parse(url);
      const texture = new THREE.Texture();
      const geometry = new THREE.BoxGeometry();
      const material = new THREE.MeshBasicMaterial({ map: texture, alphaMap: texture });
      geometry.addEventListener("dispose", () => releases.geometry++);
      material.addEventListener("dispose", () => releases.material++);
      texture.addEventListener("dispose", () => releases.texture++);
      const scene = new THREE.Group();
      scene.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
      return { scene } as GLTF;
    },
  }, run => {
    idle.add(run);
    return () => idle.delete(run);
  });
  t.after(() => cache.dispose());
  async function warmOne() {
    assert.equal(idle.size, 1);
    const [run] = idle;
    idle.delete(run);
    run();
    await setImmediate();
  }
  return { cache, controls, requests, signals, parses, releases, idle, warmOne };
}

test("출전자 8명부터 병렬 준비한 뒤 유휴 시간마다 한 종씩만 준비하고 12종을 재사용한다", async t => {
  const { cache, requests, parses, idle, warmOne, releases } = fixture(t);
  const urls = entries.map(e => e.glbUrl);
  const initial = cache.prepare(entries.slice(0, 8), signal());
  assert.deepEqual(requests, urls.slice(0, 8));
  const first = await initial;
  assert.equal(idle.size, 0);
  cache.warm();
  for (let i = 9; i <= 12; i++) {
    await warmOne();
    assert.deepEqual(requests, urls.slice(0, i));
  }
  assert.equal(idle.size, 0);
  first[0].model.visible = false;
  const next = await cache.prepare(entries, signal());
  assert.equal(next[0].model.visible, true);
  assert.notEqual(first[0].model, next[0].model);
  assert.equal((first[0].model.children[0] as THREE.Mesh).geometry, (next[0].model.children[0] as THREE.Mesh).geometry);
  assert.deepEqual(requests, urls);
  assert.deepEqual(parses, urls);
  assert.equal(releases.geometry, 0);
  cache.dispose();
  cache.dispose();
  assert.deepEqual(releases, { geometry: 12, material: 12, texture: 12 });
});

test("예열 중 다음 경기 요청은 대기열을 앞지르고 공유 파싱에서 이전 경기만 취소할 수 있다", async t => {
  const { cache, controls, requests, signals, parses, idle, warmOne } = fixture(t);
  const gate = Promise.withResolvers<void>();
  controls.parse = url => url === entries[8].glbUrl ? gate.promise : Promise.resolve();
  await cache.prepare(entries.slice(0, 8), signal());
  cache.warm();
  await warmOne();
  assert.equal(idle.size, 0);
  const old = new AbortController();
  const a = cache.prepare([entries[8]], old.signal);
  const b = cache.prepare([entries[8], entries[11]], signal());
  old.abort();
  await assert.rejects(a, aborted);
  assert.equal(signals[8].aborted, false);
  assert.deepEqual(requests.slice(8), [entries[8].glbUrl, entries[11].glbUrl]);
  gate.resolve();
  await b;
  assert.equal(parses.length, 10);
  assert.equal(idle.size, 0);
  cache.warm();
  assert.equal(idle.size, 1);
  cache.dispose();
  assert.equal(idle.size, 0);
});

test("실패한 요청과 예열 파싱은 재시도하고 ID와 URL 중 하나라도 달라지면 새로 준비한다", async t => {
  const { cache, controls, requests, parses, warmOne } = fixture(t);
  const [a, b, c] = entries;
  await cache.prepare([a], signal());
  controls.parse = async url => { if (url === b.glbUrl) throw Error("invalid"); };
  cache.warm();
  await warmOne();
  controls.parse = async () => {};
  controls.fetch = async url => url === c.glbUrl ? new Response(null, { status: 503 }) : new Response(url);
  await cache.prepare([a, b], signal());
  await assert.rejects(cache.prepare([a, b, c], signal()), Error(c.name));
  controls.fetch = async url => new Response(url);
  await cache.prepare([a, b, c], signal());
  await cache.prepare([{ ...a, glbUrl: "/new.glb" }, { ...a, racerId: "other" }], signal());
  assert.deepEqual(requests, [a.glbUrl, b.glbUrl, b.glbUrl, c.glbUrl, c.glbUrl, "/new.glb", a.glbUrl]);
  assert.deepEqual(parses, [a.glbUrl, b.glbUrl, b.glbUrl, c.glbUrl, "/new.glb", a.glbUrl]);
});

test("취소된 파싱이 재시도보다 늦게 도착해도 새 항목을 지우지 않고 한 번만 해제한다", async t => {
  const { cache, controls, signals, releases, requests } = fixture(t);
  const late = Promise.withResolvers<void>();
  controls.parse = () => late.promise;
  const cancel = new AbortController();
  const old = cache.prepare([entries[0]], cancel.signal);
  await setImmediate();
  cancel.abort();
  await assert.rejects(old, aborted);
  assert.ok(signals[0].aborted);
  controls.parse = async () => {};
  await cache.prepare([entries[0]], signal());
  late.resolve();
  await setImmediate();
  assert.deepEqual(releases, { geometry: 1, material: 1, texture: 1 });
  await cache.prepare([entries[0]], signal());
  assert.equal(requests.length, 2);
  cache.dispose();
  assert.deepEqual(releases, { geometry: 2, material: 2, texture: 2 });
});

test("페이지 종료 시 fetch를 중단하고 뒤늦은 응답은 파싱하지 않으며 예열 결과도 회수한다", async t => {
  const { cache, controls, signals, parses, warmOne, releases, idle } = fixture(t);
  const late = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  controls.parse = () => late.promise;
  cache.warm();
  await warmOne();
  controls.fetch = () => response.promise;
  const pending = cache.prepare([entries[1]], signal());
  cache.dispose();
  assert.ok(signals.every(s => s.aborted));
  await assert.rejects(pending, aborted);
  response.resolve(new Response(entries[1].glbUrl));
  late.resolve();
  await setImmediate();
  assert.deepEqual(parses, [entries[0].glbUrl]);
  assert.equal(idle.size, 0);
  assert.deepEqual(releases, { geometry: 1, material: 1, texture: 1 });
  await assert.rejects(cache.prepare([entries[0]], signal()), aborted);
});

test("구형과 신형 경기 사이의 예열과 재사용은 같은 ID라도 모델 주소를 구분한다", async t => {
  const { cache, requests, warmOne, releases } = fixture(t);
  const old = { ...entries[0], glbUrl: "/racers/base/cola-can.glb" };
  const [first] = await cache.prepare([old], signal());
  cache.warm();
  await warmOne();
  const [second] = await cache.prepare([entries[0]], signal());
  cache.warm();
  await warmOne();
  const [third] = await cache.prepare([old], signal());
  const geometry = (r: typeof first) => (r.model.children[0] as THREE.Mesh).geometry;
  assert.notEqual(geometry(first), geometry(second));
  assert.equal(geometry(first), geometry(third));
  assert.deepEqual(requests, [old.glbUrl, "/racers/base/blue-duct-tape.glb", entries[0].glbUrl, entries[1].glbUrl]);
  cache.dispose();
  assert.deepEqual(releases, { geometry: 4, material: 4, texture: 4 });
});
