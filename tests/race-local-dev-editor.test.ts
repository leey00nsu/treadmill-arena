import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { CollectionItem } from "../src/entities/collection/types";
import { EditError, equipmentChoices, pointDelta } from "../src/features/local-dev-tools/editor";
import { readCommand } from "../src/shared/local-dev/access";

test("편집은 표시한 세션에 묶인 명령만 받고 다른 계정이나 역할을 지정하지 못한다", async () => {
  const requestId = randomUUID();
  const scope = "a".repeat(64);
  const read = (command: object) => readCommand(new Request("http://127.0.0.1/dev/tools", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId, scope, ...command }),
  }));
  const credit = { action: "points", mode: "credit", amount: 10 };
  const name = { action: "nickname", nickname: "선수12" };
  const equip = { action: "equip", itemId: "avatar-analyst" };
  for (const command of [credit, { ...credit, mode: "debit" }, { ...credit, mode: "set", amount: 0 },
    name, equip, { ...equip, itemId: null }]) {
    assert.deepEqual(await read(command), { requestId, scope, ...command });
    assert.equal(await read({ ...command, scope: undefined }), undefined);
    assert.equal(await read({ ...command, userId: "local-" + randomUUID() }), undefined);
    assert.equal(await read({ ...command, role: "admin" }), undefined);
  }
  for (const command of [{ ...credit, amount: -1 }, { ...credit, amount: 0 }, { ...credit, amount: 0.1 },
    { ...credit, amount: "10" }, { ...credit, mode: "other" }, { ...name, nickname: "관리자" },
    { ...name, nickname: "금지!" }, { ...equip, itemId: "" }, { ...equip, scope: "other" }]) {
    assert.equal(await read(command), undefined);
  }
});

test("잠금 후 잔액을 기준으로 절대값과 증감의 차액을 구하고 지급 예약 여유를 보호한다", () => {
  const account = { points: 10, reservedPayout: 7 };
  for (const [amount, delta] of [[0, -10], [1, -9], [10, 0], [30, 20], [2_147_483_640, 2_147_483_630]]) {
    assert.equal(pointDelta(account, { mode: "set", amount }), delta);
  }
  assert.equal(pointDelta(account, { mode: "credit", amount: 7 }), 7);
  assert.equal(pointDelta(account, { mode: "debit", amount: 10 }), -10);
  for (const amount of [-1, 0.1, NaN, 2_147_483_641, 2_147_483_648]) {
    assert.throws(() => pointDelta(account, { mode: "set", amount }), EditError);
  }
  assert.throws(() => pointDelta(account, { mode: "credit", amount: 2_147_483_631 }), EditError);
  assert.throws(() => pointDelta(account, { mode: "debit", amount: 11 }), EditError);
});

test("장착 목록은 보유품과 판매 중 상품만 제공하고 잠긴 업적은 지급하지 않는다", () => {
  const now = new Date("2026-12-17T00:00:00Z");
  const catalog: CollectionItem[] = [
    { id: "default", kind: "avatar", name: "기본", source: "free", grade: "basic" },
    { id: "hat", kind: "avatar", name: "모자", source: "shop", grade: "common", price: 40, endsAt: null },
    { id: "ended", kind: "title", name: "종료", source: "shop", grade: "rare", price: 20, endsAt: now.toISOString() },
    { id: "hidden", kind: "title", name: "숨김", source: "achievement", grade: "epic", condition: "비공개" },
  ];
  assert.deepEqual(equipmentChoices(catalog, ["default"], now), [
    { id: "default", name: "기본", kind: "avatar", grant: false },
    { id: "hat", name: "모자", kind: "avatar", grant: true },
  ]);
  const owned = catalog.map(item => item.id);
  assert.deepEqual(equipmentChoices(catalog, owned, now).map(item => item.id), owned);
  assert.ok(equipmentChoices(catalog, owned, now).every(item => !item.grant));
});
