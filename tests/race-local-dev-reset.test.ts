import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readCommand } from "../src/shared/local-dev/access";
import type { ToolsConfig } from "../src/shared/local-dev/database";
import { confirmed, proof, readNotice, resetNotice } from "../src/shared/local-dev/reset-server";

const key = "a".repeat(64);
const now = 1_800_000_000_000;

test("초기화 확인은 브라우저·로그인·대상과 실제 30초에 묶인다", () => {
  for (const target of ["self", "spectators", "all"]) {
    const context = ["csrf", "operator", target];
    const token = proof(key, context, now + 30_000);
    assert(confirmed(key, context, token, now));
    assert(confirmed(key, context, token, now + 29_999));
    assert(!confirmed(key, context, token, now + 30_000));
    assert(!confirmed(key, context, token, now - 1));
    assert(!confirmed(key + "x", context, token, now));
    for (let i = 0; i < context.length; i++) {
      assert(!confirmed(key, context.map((part, index) => i === index ? "changed" : part), token, now));
    }
  }
});

test("초기화 명령은 대상 ID나 경로를 받지 않고 재확인을 분리한다", async () => {
  const input = { requestId: randomUUID(), action: "reset", target: "all", op: "preview" };
  const read = (body: object) => readCommand(new Request("http://127.0.0.1/dev/tools", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...input, ...body }),
  }));
  assert.deepEqual(await read({}), input);
  assert(await read({ op: "confirm", confirmation: proof(key, ["example"]) }));
  for (const invalid of [{ target: "user" }, { target: "__proto__" }, { op: "confirm" }, { userId: "x" },
    { op: "confirm", confirmation: "yes" }, { path: "/tmp" }, { confirmation: proof(key, []) }]) {
    assert.equal(await read(invalid), undefined);
  }
});

test("실행기는 다른 기동 또는 변조된 전체 초기화 알림을 무시한다", () => {
  const config = { key } as ToolsConfig;
  const id = randomUUID();
  const digest = "b".repeat(64);
  const payload = resetNotice(config, id, digest, Date.now() + 30_000);
  assert.equal(readNotice(config, payload)?.id, id);
  assert(!readNotice({ ...config, key: "other" }, payload));
  assert(!readNotice(config, payload.replace(id, randomUUID())));
  assert(!readNotice(config, payload.replace(digest, key)));
  assert(!readNotice(config, payload + "/"));
  assert(!readNotice(config, resetNotice(config, id, digest, Date.now() - 1)));
});
