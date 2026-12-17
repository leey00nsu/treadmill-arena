import assert from "node:assert/strict";
import { test } from "node:test";
import { pollHistory } from "../src/features/admin/history-poll";

test("관리자 자동 갱신은 보이는 동안 직전 응답 5초 뒤에만 실행하고 숨김·해제 시 중단한다", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const tab = Object.assign(new EventTarget(), { hidden: true });
  function hide(hidden: boolean) {
    tab.hidden = hidden;
    tab.dispatchEvent(new Event("visibilitychange"));
  }
  const reads: AbortSignal[] = [];
  let finish!: () => void;
  const stop = pollHistory(signal => {
    reads.push(signal);
    return new Promise<void>(resolve => { finish = resolve; });
  }, tab);
  const tick = (ms: number) => t.mock.timers.tick(ms);
  tick(10000);
  hide(false);
  tick(4999);
  assert.equal(reads.length, 0);
  tick(1);
  tick(15000);
  assert.equal(reads.length, 1);
  finish();
  await Promise.resolve();
  tick(4999);
  assert.equal(reads.length, 1);
  tick(1);
  assert.equal(reads.length, 2);
  hide(true);
  assert.equal(reads[1].aborted, true);
  finish();
  await Promise.resolve();
  tick(10000);
  assert.equal(reads.length, 2);
  hide(false);
  tick(5000);
  stop();
  assert.equal(reads[2].aborted, true);
  finish();
  await Promise.resolve();
  hide(true);
  hide(false);
  tick(10000);
  assert.equal(reads.length, 3);
});
