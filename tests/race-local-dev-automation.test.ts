import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  automaticOrder, controlAutomation, presetPlan, readiness, reserve, retainMembers,
} from "../src/features/local-dev-tools/automation";
import { readCommand } from "../src/shared/local-dev/access";
import { arenaPresets, dataPresets, type Participation } from "../src/shared/local-dev/automation";

const members = Array.from({ length: 30 }, (_, i) =>
  ({ userId: "local-" + i.toString(16).padStart(8, "0"), sessionId: String(i) }));
const betting = { id: randomUUID(), status: "BETTING", open: true, live: false };
const racing = { ...betting, status: "RACING", open: false, live: true };
const settings: Participation = { activity: "bet", rates: [0, 50, 100], count: 30, repeat: true, next: false };
const id = randomUUID(), key = randomUUID();

test("자동 참여는 버전과 성향별 확률을 검사하고 임의 계정·유료 검수·세션 없는 데이터 명령을 차단한다", async () => {
  const base = { action: "automation", requestId: id, revision: key };
  const start = { ...base, ...settings, op: "start" };
  const read = (body: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  for (const valid of [start, ...Object.keys(arenaPresets).map(preset => ({ ...base, op: "preset", preset })),
    ...["pause", "resume", "stop"].map(op => ({ ...base, op }))]) assert.deepEqual(await read(valid), valid);
  for (const invalid of [{ revision: "bad" }, { rates: [50] }, { rates: [-1, 20, 101] }, { rates: [0, 0.2, 1] },
    { activity: "ad" }, { activity: "paid" }, { count: 201 }, { repeat: "true" }, { userId: id }, { review: "paid" }]) {
    assert.equal(await read({ ...start, ...invalid }), undefined);
  }
  for (const preset of Object.keys(dataPresets)) assert.equal(await read({ ...base, op: "preset", preset }), undefined);
});

test("일반은 30명 중 20건, 인기는 80명 중 60건이며 광고는 모의 승인과 확성기는 전용 랜덤만 사용한다", () => {
  assert.deepEqual(presetPlan("empty", 45), { online: 0 });
  assert.deepEqual(presetPlan("full", 45), { online: 45 });
  const normal = presetPlan("normal", 45);
  assert.equal(normal.online, 30);
  const run = reserve({ id, members, settings: normal.settings! }, betting, key, () => 0);
  assert.equal(new Set(run.targets).size, 20);
  assert.equal(automaticOrder(run, betting.id).count, 20);
  assert.equal(presetPlan("popular", 45).online, 80);
  assert.equal(presetPlan("popular", 45).settings?.count, 60);
  for (const preset of ["ad", "cheer", "golden"] as const) {
    const plan = presetPlan(preset, 45);
    const job = reserve({ id, members, settings: plan.settings! }, betting, key, () => 0);
    const order = automaticOrder(job, betting.id);
    assert.equal(order.count, 10);
    if (preset === "ad") {
      assert.ok(order.action === "marquee" && order.review === "approve");
    } else {
      assert.equal(readiness(job, betting), "wait");
      assert.equal(readiness(job, racing), "ready");
      assert.ok(order.action === "reaction" && order.message === (preset === "golden" ? "random" : 100));
    }
  }
});

test("성향별 경계와 일시정지 키를 유지하며 퇴장·재입장 계정은 대체하지 않고 중지하면 폐기한다", () => {
  const run = reserve({ id, members, settings }, betting, key, n => n === 100 ? 49 : 0);
  assert.equal(run.targets.length, 20);
  assert.deepEqual(run.targets.slice(0, 2), ["1", "2"]);
  const paused = controlAutomation(run, "pause")!;
  assert.equal(readiness(paused, betting), "wait");
  assert.throws(() => controlAutomation(paused, "pause"));
  assert.deepEqual(controlAutomation(paused, "resume"), run);
  const active = retainMembers(paused, new Set(["1", "3", "replacement"]))!;
  const resumed = controlAutomation(active, "resume")!;
  assert.equal(resumed.key, key);
  assert.deepEqual(resumed.targets, ["1"]);
  assert.equal(readiness(resumed, betting), "ready");
  assert.equal(retainMembers(resumed, new Set()), undefined);
  assert.equal(controlAutomation(paused, "stop"), undefined);
  assert.throws(() => controlAutomation(undefined, "resume"));
});

test("마감 후 첫 다음 경기까지만 유효하며 반복은 새 키로 다시 추첨하고 같은 경기에서 재집행하지 않는다", () => {
  const run = reserve({ id, members, settings }, racing, key, n => n === 100 ? 50 : 0);
  assert.equal(run.targets.length, 10);
  assert.equal(readiness(run, racing), "wait");
  const next = { ...betting, id: randomUUID() };
  assert.equal(readiness(run, next, next.id), "ready");
  assert.equal(readiness(run, next, randomUUID()), "missed");
  assert.equal(readiness(run, { ...next, open: false }, next.id), "missed");
  const repeated = reserve(run, next, randomUUID(), () => 0, true);
  assert.notEqual(repeated.key, key);
  assert.equal(repeated.targets.length, 20);
  assert.equal(readiness(repeated, next), "wait");
});
