import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createFaults, operatorScope } from "../src/features/local-dev-tools/faults";
import { readCommand } from "../src/shared/local-dev/access";
import { faultKinds, faultLifetime } from "../src/shared/local-dev/faults";

test("장애 명령은 현재 로그인 범위와 허용된 장애·조작만 받는다", async () => {
  const requestId = randomUUID();
  const scope = operatorScope("first");
  const read = (edit: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId, scope, action: "fault", ...edit }),
  }));
  for (const mode of ["enable", "disable"]) {
    for (const fault of faultKinds) assert.ok(await read({ mode, fault }));
    for (const edit of [{}, { fault: "unknown" }, { fault: "stream", userId: "other" },
      { fault: "bet", scope: undefined }, { fault: "review", duration: 1 }]) {
      assert.equal(await read({ mode, ...edit }), undefined);
    }
  }
  for (const mode of ["clear", "expire"]) {
    assert.ok(await read({ mode }));
    assert.equal(await read({ mode, fault: "stream" }), undefined);
  }
  assert.equal(await read({ mode: "reset" }), undefined);
});

test("동시 장애의 실제 만료 시각은 개별적이며 같은 계정의 다른 로그인과 재시작에 전파되지 않는다", () => {
  let real = 1000;
  const faults = createFaults(() => real);
  const a = operatorScope("first"), b = operatorScope("second");
  faults.change(a, { mode: "enable", fault: "stream" });
  real += 100;
  faults.change(a, { mode: "enable", fault: "replay" });
  assert.deepEqual(faults.read(b), {});
  faults.change(b, { mode: "enable", fault: "delay" });
  assert.deepEqual(createFaults().read(a), {});
  real = 1000 + faultLifetime - 1;
  assert.deepEqual(faults.read(a), { stream: real + 1, replay: real + 101 });
  real++;
  assert.deepEqual(faults.read(a), { replay: real + 100 });
  faults.change(a, { mode: "enable", fault: "review" });
  faults.change(a, { mode: "disable", fault: "replay" });
  assert.deepEqual(faults.read(a), { review: real + faultLifetime });
  for (const fault of faultKinds) faults.change(a, { mode: "enable", fault });
  faults.change(a, { mode: "clear" });
  assert.deepEqual(faults.read(a), {});
  assert.deepEqual(faults.read(b), { delay: real + 100 });
  faults.change(b, { mode: "expire" });
  assert.equal(faults.active(), false);
});

test("베팅 유실은 대상 세션의 첫 커밋 뒤 한 번만 소비하고 다른 장애를 보존한다", () => {
  const faults = createFaults(() => 0);
  faults.change("a", { mode: "enable", fault: "bet" });
  faults.change("a", { mode: "enable", fault: "stream" });
  assert.equal(faults.loseReceipt("b"), false);
  assert.equal(faults.loseReceipt("a"), true);
  assert.equal(faults.loseReceipt("a"), false);
  assert.deepEqual(faults.read("a"), { stream: faultLifetime });
});
