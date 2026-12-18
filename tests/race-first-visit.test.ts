import assert from "node:assert/strict";
import { test } from "node:test";
import { FirstVisit } from "../src/shared/ui/pixel/first-visit";

const key = "treadmill-arena.first-visit.v1";

function fixture() {
  const values = new Map<string, string>();
  const reads: string[] = [];
  const writes: [string, string][] = [];
  const denied = { read: false, write: false };
  const storage = {
    getItem(name: string) {
      reads.push(name);
      if (denied.read) throw new Error("read denied");
      return values.get(name) ?? null;
    },
    setItem(name: string, value: string) {
      writes.push([name, value]);
      if (denied.write) throw new Error("write denied");
      values.set(name, value);
    },
  };
  return { values, reads, writes, denied, open: () => new FirstVisit(() => storage) };
}

test("홈과 경기장만 안내하며 기존 소리 설정과 잘못된 완료 값은 입장 기록이 아니다", () => {
  const { open, values, reads, writes } = fixture();
  values.set("treadmill-arena.audio.v1", JSON.stringify({ muted: false, bgm: 40, effects: 13, crowd: 0, announcer: 90 }));
  const visit = open();
  for (const path of ["/racers", "/shop", "/rankings", "/me", "/me/achievements", "/arena/other"]) {
    assert.equal(visit.required(path), false);
  }
  assert.deepEqual(reads, []);
  assert.equal(visit.required("/"), true);
  assert.equal(open().required("/arena"), true);
  for (const value of ["", "true", "1", "DONE", "done ", "null"]) {
    values.set(key, value);
    assert.equal(visit.required("/arena"), true);
  }
  assert.deepEqual(writes, []);
  values.set(key, "done");
  assert.equal(visit.required("/"), false);
  values.delete(key);
  assert.equal(visit.required("/arena"), true);
});

test("입장 확정 한 번만 기록하고 같은 문서와 새 문서에서 두 진입점 모두 완료한다", () => {
  const { open, writes } = fixture();
  const visit = open();
  assert.equal(visit.required("/arena"), true);
  assert.equal(visit.complete(), true);
  assert.equal(visit.complete(), false);
  assert.deepEqual(writes, [[key, "done"]]);
  for (const path of ["/", "/arena"]) {
    assert.equal(visit.required(path), false);
    assert.equal(open().required(path), false);
  }
});

test("읽기 실패 시 다시 묻고 쓰기 실패 시 현재 문서에서만 입장을 기억한다", () => {
  const { open, denied, values } = fixture();
  values.set(key, "done");
  denied.read = true;
  assert.equal(open().required("/"), true);
  values.clear();
  denied.read = false;
  denied.write = true;
  const visit = open();
  assert.equal(visit.required("/"), true);
  assert.equal(visit.complete(), true);
  assert.equal(visit.required("/arena"), false);
  assert.equal(visit.required("/"), false);
  assert.equal(open().required("/arena"), true);

  const blocked = new FirstVisit(() => { throw new Error("storage unavailable"); });
  assert.equal(blocked.required("/arena"), true);
  assert.equal(blocked.complete(), true);
  assert.equal(blocked.required("/"), false);
});
