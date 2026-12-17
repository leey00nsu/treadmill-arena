import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { achievementById } from "../src/entities/achievements/catalog.server";
import { advanceAchievements, initialAchievementProgress } from "../src/entities/achievements/rules.server";
import { prepareProgress, prepareRecord, preparedResults } from "../src/features/local-dev-tools/data";
import { EditError } from "../src/features/local-dev-tools/editor";
import { readCommand } from "../src/shared/local-dev/access";
import { arenaPresets, dataPresets } from "../src/shared/local-dev/automation";

test("데이터 준비는 현재 조작 세션으로 한정하고 신규는 기존 계정 생성 명령으로만 허용한다", async () => {
  const base = { requestId: randomUUID(), action: "data", scope: "a".repeat(64) };
  const read = (command: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...base, ...command }),
  }));
  assert.equal(Object.keys(arenaPresets).length + Object.keys(dataPresets).length, 12);
  const record = { mode: "record", wins: 0, losses: 100, last: "loss" };
  const progress = { mode: "progress", goal: "weekly", value: 6 };
  for (const cmd of [record, progress, { mode: "grant", goal: "weekly" }, { mode: "revoke", goal: "weekly" },
    { mode: "purchase", itemId: "avatar-analyst" }, { mode: "remove", itemId: "avatar-analyst" },
    ...["rich", "broke", "achievement", "ranking"].map(preset => ({ mode: "preset", preset }))]) {
    assert.deepEqual(await read(cmd), { ...base, ...cmd });
    assert.equal(await read({ ...cmd, userId: "another" }), undefined);
    assert.equal(await read({ ...cmd, scope: undefined }), undefined);
  }
  for (const invalid of [{ ...record, wins: -1 }, { ...record, losses: 101 }, { ...record, last: "draw" },
    { ...progress, value: 1.1 }, { ...progress, goal: "__proto__" }, { mode: "preset", preset: "new" },
    { mode: "preset", preset: "normal" }, { mode: "preset", preset: "constructor" }]) {
    assert.equal(await read(invalid), undefined);
  }
});

test("출석 직전 준비는 기존 처리 순서를 유지하고 월 경계의 실제 수령 한 번에만 달성한다", () => {
  const state = initialAchievementProgress();
  const day = "2027-01-01";
  const weekly = achievementById.get("weekly")!;
  state.sequence = "41";
  prepareProgress(state, weekly, 6, day, false);
  prepareProgress(state, achievementById.get("attendance")!, 29, day, false);
  assert.throws(() => prepareProgress(state, weekly, 7, day, false), EditError);
  assert.throws(() => prepareProgress(state, weekly, 0, day, true), EditError);
  assert.throws(() => prepareProgress(state, achievementById.get("collector")!, 9, day, false), EditError);
  assert.equal(state.sequence, "41");
  const event = { type: "daily", kstDate: day, balanceAfter: 10 } as const;
  const context = { owned: [], completed: [], sequence: "42" };
  const { progress, unlocked } = advanceAchievements(state, event, context);
  assert.deepEqual(unlocked.map(a => a.id), ["newcomer", "weekly", "attendance"]);
  assert.deepEqual(advanceAchievements(progress, event, context).unlocked, []);
  assert.equal(progress.values.attendance, 30);
});

test("응원·관전 공용 누적치는 다음 실제 행동이 이어받는다", () => {
  const state = initialAchievementProgress();
  prepareProgress(state, achievementById.get("big-voice")!, 49, "", false);
  prepareProgress(state, achievementById.get("view-rookie")!, 9, "", false);
  const context = { owned: [], completed: [], sequence: "1" };
  const a = advanceAchievements(state, { type: "reaction", raceId: "r", kind: "cheer" }, context);
  assert.ok(a.unlocked.some(goal => goal.id === "big-voice"));
  const b = advanceAchievements(a.progress, { type: "view" }, { ...context, sequence: "2", completed: a.unlocked.map(g => g.id) });
  assert.deepEqual(b.unlocked.map(goal => goal.id), ["view-rookie"]);
});

test("준비 승패를 교체하고 제거해도 실제 승패 순서를 유지하며 다음 실제 정산이 연승을 완성한다", () => {
  const state = initialAchievementProgress();
  const real = [{ status: "WON" }, { status: "LOST" }] as const;
  const record = (last: "win" | "loss") => {
    const results = preparedResults({ mode: "record", wins: 4, losses: 2, last });
    return prepareRecord(state, [...real, ...[...results].map(c => ({ status: c === "W" ? "WON" : "LOST" } as const))]);
  };
  assert.deepEqual(record("loss"), { betWins: 5, betLosses: 3, currentStreak: -2, maxWinStreak: 4 });
  assert.equal(record("win").currentStreak, 4);
  assert.equal(state.values.prophet, 4);
  const { unlocked } = advanceAchievements(state, {
    type: "settlement", amount: 5, receipts: [], entryId: "e", track: "STANDARD", endTick: 10,
    overtimePlaybackRate: 2, balanceAfter: 20, hasPendingBet: false, firstEquipment: null,
    entries: [{ id: "e", finalRank: 1, userBetPool: 5, racerId: "brick", eliminatedAtTick: null, strongCollisions: 0 }],
  }, { sequence: "1", completed: [], owned: [] });
  assert.ok(unlocked.some(a => a.id === "prophet"));
  assert.deepEqual(prepareRecord(state, real), { betWins: 1, betLosses: 1, currentStreak: -1, maxWinStreak: 1 });
});
