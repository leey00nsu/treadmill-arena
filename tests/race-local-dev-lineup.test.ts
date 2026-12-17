import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { inputHash } from "../src/features/race-lifecycle/preparation";
import { encodeReplayGzip } from "../src/features/race-simulation/encode-replay";
import { simulateRace } from "../src/features/race-simulation/simulate-race";
import { validateResults } from "../src/features/race-simulation/validate-results";
import { readCommand } from "../src/shared/local-dev/access";
import { orderedField, type Lineup } from "../src/shared/local-dev/lineup";
import { decodeReplayGzip } from "../src/shared/replay/decode-replay";

const racers = getBaseRacerSeedRows();
const lanes = racers.slice(0, 8).reverse().map(r => r.id);
const lineup: Lineup = { track: "STANDARD", seed: 0, scenario: "normal", lanes };

test("재현 요청은 트랙, 시드 범위, 중복 없는 레인과 지정된 시나리오만 허용한다", async () => {
  const read = (body: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  const base = { action: "lineup", raceId: randomUUID(), requestId: randomUUID() };
  const request = { ...base, op: "reserve", lineup };
  const repeat = { ...base, op: "repeat" };
  assert.deepEqual(await read(repeat), repeat);
  assert.equal(await read({ ...repeat, lineup }), undefined);
  const clear = { ...base, op: "clear", reservationId: randomUUID() };
  assert.deepEqual(await read(clear), clear);
  assert.equal(await read({ ...clear, reservationId: 2 }), undefined);
  for (const scenario of ["normal", "cancel", "allOut"]) {
    const valid = { ...request, lineup: { ...lineup, scenario, seed: 0xffffffff } };
    assert.deepEqual(await read(valid), valid);
  }
  for (const bad of [{ seed: -1 }, { seed: 2 ** 32 }, { seed: 0.1 }, { seed: "1" }, { track: "invalid" },
    { scenario: "win" }, { lanes: lanes.slice(1) }, { lanes: [...lanes, "extra"] },
    { lanes: [...lanes.slice(1), lanes[1]] }, { winner: lanes[0] }]) {
    assert.equal(await read({ ...request, lineup: { ...lineup, ...bad } }), undefined);
  }
});

test("편성은 후보 순서와 무관하게 지정한 레인을 유지하고 출전 수와 자격을 다시 확인한다", () => {
  assert.deepEqual(orderedField(lineup, racers)?.map(r => r.id), lanes);
  assert.equal(orderedField(lineup, racers.slice(1)), undefined);
  assert.equal(orderedField({ ...lineup, track: "BRAWL" }, racers), undefined);
  const brawl: Lineup = { ...lineup, track: "BRAWL", lanes: racers.slice(0, 10).map(r => r.id) };
  assert.deepEqual(orderedField(brawl, racers), racers.slice(0, 10));
});

test("전원 탈락은 별도 입력으로 검증되며 실제 리플레이에 마지막 동시 탈락과 낙하를 남긴다", async () => {
  const input = { track: lineup.track, seed: lineup.seed, entrants: orderedField(lineup, racers)! };
  const forced = { ...input, localScenario: "allOut" as const };
  const id = randomUUID();
  assert.notEqual(inputHash(id, forced), inputHash(id, input));
  assert.notEqual(inputHash(id, forced), inputHash(id, { ...input, localScenario: "cancel" }));
  const result = await simulateRace(forced);
  assert.equal(result.endTick, 120);
  assert.equal(result.eliminations.length, lanes.length);
  assert.ok(result.rankings.every(entry => entry.eliminatedAtTick !== null));
  assert.ok(result.eliminations.filter(e => e.tick === result.endTick).length >= 2);
  const replay = await decodeReplayGzip(encodeReplayGzip(result));
  await validateResults({ models: input.entrants, result, replay });
});
