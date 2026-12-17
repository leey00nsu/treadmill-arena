import assert from "node:assert/strict";
import { test } from "node:test";
import { nextView, type ArenaView } from "../src/features/arena-playback/camera";
import { roundView } from "../src/features/arena-playback/seating";

const seat: ArenaView = { mode: "seat" };
const finished = [{ visible: false }, { visible: true }];

test("내 시점에서 공식 우승자를 잠시 비춘 뒤 다음 편성에는 내 시점으로 복귀한다", () => {
  const podium = nextView(seat, finished, 1);
  assert.deepEqual(podium, { mode: "winner", lane: 1, returnToSeat: true });
  assert.equal(nextView(podium, finished, null), podium);
  assert.deepEqual(roundView(podium), seat);
  assert.deepEqual(roundView(nextView({ mode: "top" }, finished, 1)), { mode: "front" });
});

test("우승자가 없는 무효·취소와 편성 대기를 거쳐도 내 시점을 유지한다", () => {
  assert.equal(nextView(seat, [{ visible: false }], null), seat);
  assert.deepEqual(roundView(roundView(seat)), seat);
});

test("우승 후 수동 선택이 복귀보다 우선하고 다시 내 시점을 선택할 수 있다", () => {
  const choices: ArenaView[] = [{ mode: "front" }, { mode: "top" }, { mode: "follow", lane: 1 }, { mode: "winner", lane: 1 }];
  for (const choice of choices) {
    const view = nextView(choice, finished, null);
    assert.equal(view, choice);
    assert.deepEqual(roundView(view), { mode: "front" });
  }
  assert.deepEqual(roundView(nextView(seat, finished, null)), seat);
});
