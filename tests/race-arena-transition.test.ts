import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import * as THREE from "three";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { disposeMeshes } from "../src/entities/racer/model";
import { createSceneRounds, type ArenaRace } from "../src/features/arena-playback/scene";
import type { RacerCache } from "../src/features/arena-playback/racer-cache";
import { getTrackSettings } from "../src/shared/replay/track";

function fixture(roundNumber: number, count: number): ArenaRace {
  const entries = getBaseRacerSeedRows().slice(roundNumber - 1, roundNumber - 1 + count)
    .map(({ id, ...entry }, laneIndex) => ({ ...entry, racerId: id, propId: id, userBetPool: 0, laneIndex }));
  return {
    status: "BETTING", sequence: 1, raceId: String(roundNumber), roundNumber,
    roundDate: "2026-01-01", dailyRoundNumber: roundNumber,
    bettingOpen: true, totalBetPool: 0, bettingEndsAt: "2026-01-01T00:01:00Z",
    serverTime: "2026-01-01T00:00:00Z", track: getTrackSettings(count === 10 ? "BRAWL" : "STANDARD"), entries,
  };
}

test("같은 무대에서 최신 편성만 한 번 교체하고 대기·실패·재시도 중 마지막 화면을 보존한다", async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  const ctx = { fillRect() {}, strokeRect() {}, fillText() {}, createLinearGradient: () => ({ addColorStop() {} }) };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => ({ getContext: () => ctx }) } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  });

  const scene = new THREE.Scene();
  const order: string[] = [];
  const failures: string[] = [];
  const requests: { finish: () => void; fail: () => void; signal: AbortSignal }[] = [];
  const geometry = new THREE.BoxGeometry();
  geometry.addEventListener("dispose", () => order.push("released cached geometry"));
  const rounds = createSceneRounds(scene, {
    prepare(entries, signal) {
      const { promise, resolve, reject } = Promise.withResolvers<Awaited<ReturnType<RacerCache["prepare"]>>>();
      requests.push({
        signal, fail: () => reject(new Error("GLB")),
        finish: () => resolve(entries.map(({ racerId }) => {
          const model = new THREE.Group();
          model.name = racerId;
          model.add(new THREE.Mesh(geometry));
          model.addEventListener("added", () => order.push("+" + racerId));
          model.addEventListener("removed", () => order.push("-" + racerId));
          return { model, bottom: -0.5, bounds: new THREE.Box3().setFromObject(model) };
        })),
      });
      return promise;
    },
  }, id => failures.push(id));
  t.after(() => { rounds.dispose(); disposeMeshes(scene); });
  const roster = () => scene.children.map(child => child.name).filter(Boolean);
  const initial = fixture(1, 8);
  const stale = fixture(2, 8);
  const next = fixture(3, 10);
  const names = (race: ArenaRace) => race.entries.map(entry => entry.racerId);
  rounds.prepare(initial);
  requests[0].finish();
  await setImmediate();
  const first = rounds.commit(initial)!;
  const sign = first.updateStadium(1, 0, 0, 0, null, first.cameras.top);
  const deck = scene.children.find(child => child instanceof THREE.Group && child.children.some(c => c instanceof THREE.InstancedMesh && c.castShadow))!;
  const surface = deck.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshLambertMaterial>;
  assert.equal(surface.geometry.parameters.width, 5);
  const blocks = deck.children.find(c => c instanceof THREE.InstancedMesh && c.castShadow) as THREE.InstancedMesh;
  const lip = new THREE.Color();
  const lamp = (tick: number) => {
    first.updateStadium(1, 0, 0, tick, null, first.cameras.top);
    blocks.getColorAt(1, lip);
    return lip.getHex();
  };
  assert.equal(lamp(3600), 0xffae38);
  assert.notEqual(lamp(4200), lamp(3600));
  assert.equal(lamp(4800), 0x514c52);
  assert.equal(lamp(0), 0xffae38);
  surface.material.map!.addEventListener("dispose", () => order.push("belt"));
  sign.material.map!.addEventListener("dispose", () => order.push("sign"));
  order.length = 0;

  rounds.prepare(null);
  rounds.prepare(stale);
  rounds.prepare({ ...stale, status: "LOCKED", sequence: 2 });
  assert.equal(requests.length, 2);
  assert.equal(rounds.commit(stale), undefined);
  rounds.prepare(next);
  assert.ok(requests[1].signal.aborted);
  requests[2].finish();
  await setImmediate();
  assert.deepEqual(roster(), names(initial));
  assert.equal(order.length, 0);
  const second = rounds.commit(next)!;
  assert.deepEqual(roster(), names(next));
  assert.equal(second.updateStadium(1, 0, 0, 0, null, second.cameras.top), sign);
  assert.equal(deck.parent, null);
  assert.ok(scene.children.some(group => group.children.some(child =>
    child instanceof THREE.Mesh && child.geometry.parameters?.width === 2.6)));
  assert.deepEqual(order, ["belt", ...names(initial).map(id => "-" + id), ...names(next).map(id => "+" + id)]);
  requests[1].finish();
  await setImmediate();
  assert.equal(rounds.commit(stale), undefined);
  assert.equal(rounds.commit(next), second);
  assert.deepEqual(failures, []);
  assert.deepEqual(roster(), names(next));

  rounds.prepare(initial);
  requests[3].fail();
  await setImmediate();
  assert.deepEqual(failures, [initial.raceId]);
  assert.deepEqual(roster(), names(next));
  rounds.prepare(initial, true);
  requests[4].finish();
  await setImmediate();
  rounds.commit(initial);
  assert.deepEqual(roster(), names(initial));
  rounds.prepare(next);
  rounds.dispose();
  requests[5].finish();
  await setImmediate();
  assert.ok(requests[5].signal.aborted);
  assert.equal(rounds.commit(next), undefined);
  assert.deepEqual(roster(), []);
  assert.equal(order.includes("sign"), false);
  assert.equal(order.includes("released cached geometry"), false);
});
