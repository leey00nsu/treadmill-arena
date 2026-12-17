import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { restoreClock } from "../src/shared/local-dev/clock-db";
import { createArenaSync, raceDelay, realTimeAt, serverTimeAt } from "../src/features/arena-playback/sync";
import { changeClock, jumpTarget } from "../src/features/local-dev-tools/clock";
import { readCommand } from "../src/shared/local-dev/access";
import { raceTime } from "../src/shared/replay/timing";
import type { ClockAction, RaceClock } from "../src/shared/local-dev/clock";

const clock: RaceClock = {
  version: 1, realMs: 1000, raceMs: 40_000, rate: 1, speed: 1, advancing: false, resetting: false,
};
const round = { id: randomUUID(), close: new Date(60_000), ready: true, start: null, end: null, status: "BETTING" };
const action = (op: ClockAction["op"], version = 1): ClockAction => ({ action: "clock", op, version, raceId: round.id });

test("DB 기준점의 40초에서 실제 5초 동안 2배속은 50초, 정지 중 실제 경과와 재개는 독립", () => {
  const fast = changeClock(clock, round, 1000, action("double"));
  assert.equal(raceTime(fast, 6000), 50_000);
  const paused = changeClock(fast, round, 6000, action("pause", 2));
  assert.equal(raceTime(paused, 90_000), 50_000);
  const resumed = changeClock(paused, round, 90_000, action("resume", 3));
  assert.equal(raceTime(resumed, 91_000), 52_000);
  const normal = changeClock(resumed, round, 91_000, action("normal", 4));
  assert.equal(raceTime(normal, 92_000), 53_000);
  const end = changeClock(paused, round, 92_000, action("end", 3));
  assert.equal(end.resetting, false);
  assert.equal(end.raceMs, 50_000);
  assert.equal(end.speed, 1);
  assert.equal(end.rate, 1);
});

test("단계 이동은 선행 준비와 게시, 앞으로만 이동, 명령 버전과 경기 ID를 검사한다", () => {
  assert.equal(changeClock(clock, round, 1000, action("ten")).raceMs, 50_000);
  assert.equal(changeClock(clock, round, 1000, action("close")).raceMs, 60_000);
  assert.throws(() => changeClock(clock, round, 12_000, action("ten")));
  assert.throws(() => changeClock(clock, { ...round, ready: false }, 1000, action("close")));
  assert.throws(() => changeClock(clock, round, 1000, action("next")));
  assert.throws(() => changeClock(clock, round, 1000, action("result")));
  assert.throws(() => changeClock(clock, round, 1000, action("pause", 2)));
  assert.throws(() => changeClock(clock, { ...round, id: randomUUID() }, 1000, action("pause")));
  const published = { ...round, status: "LOCKED", start: new Date(64_000), end: new Date(98_000) };
  assert.equal(changeClock(clock, published, 21_000, action("result")).raceMs, 97_000);
  assert.equal(changeClock(clock, published, 21_000, action("next")).advancing, true);
});

test("지연된 GET은 같은 단계의 새 시계를 덮지 않고 재접속 창은 정지 표본에서 시작한다", () => {
  const event = (version: number, rate: number, sampleMs: number) => ({
    sequence: 6, status: "WAITING", roundNumber: 0, raceId: null, bettingOpen: false,
    serverTime: new Date(40_000).toISOString(), clock: { ...clock, version, rate, speed: 2, sampleMs },
  });
  const loaded = createArenaSync(800).receive(event(1, 2, 1000), 460, 190)!;
  assert.equal(serverTimeAt(loaded, 5200), 50_000);
  const a = createArenaSync(300_000);
  const fast = a.receive(event(1, 2, 1000), 210, 190)!;
  assert.equal(serverTimeAt(fast, 5200), 50_000);
  assert.equal(raceDelay(fast, 10_000), 5000);
  const pause = event(2, 0, 1020);
  const stopped = a.receive(pause, 300)!;
  const joined = createArenaSync().receive(pause, 400)!;
  assert.equal(serverTimeAt(stopped, 100_000), 40_000);
  assert.equal(serverTimeAt(joined, 100_000), 40_000);
  assert.equal(raceDelay(joined, 10), Infinity);
  assert.equal(realTimeAt(stopped, 1300) - realTimeAt(stopped, 300), 1000);
  assert.equal(a.receive(event(1, 2, 1000), 320, 199), null);
  assert.equal(a.receive(event(3, 2, 1020), 400)?.snapshot.clock?.version, 3);
});

test("시계 명령은 허용된 조작과 경기·버전만 받는다", async () => {
  const read = (body: object) => readCommand(new Request("http://localhost", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  const command = { ...action("resume"), requestId: randomUUID() };
  assert.deepEqual(await read(command), command);
  for (const bad of [{ raceId: "a" }, { version: -1 }, { op: "rewind" }, { rate: 5 }]) {
    assert.equal(await read({ ...command, ...bad }), undefined);
  }
});

test("장기 이동은 명령 표본에서 목표를 고정하고 정지와 배속을 보존한 채 마감부터 시작한다", () => {
  const paused = { ...clock, rate: 0, speed: 2 };
  for (const [op, hours] of [["hour", 1], ["day", 24], ["week", 168]] as const) {
    const move = changeClock(paused, round, 91_000, action(op));
    assert.equal(move.targetMs, 40_000 + hours * 3_600_000);
    assert.equal(move.raceMs, 60_000);
    assert.equal(move.rate, 0);
    assert.equal(move.speed, 2);
    assert.equal(move.advancing, true);
    assert.throws(() => changeClock(move, round, 92_000, action("resume", 2)));
  }
  assert.equal(changeClock({ ...clock, rate: 2 }, round, 6000, action("hour")).targetMs, 3_650_000);
  assert.throws(() => changeClock(clock, { ...round, ready: false }, 1000, action("week")));
  assert.equal(changeClock(clock, { ...round, ready: false, failed: true }, 1000, action("day")).advancing, true);
  const late = changeClock(clock, round, 31_000, action("day"));
  assert.equal(late.raceMs, 70_000);
});

test("다음 달은 한국 시각 1일 0시이며 연말과 윤년 경계에서도 앞으로만 이동한다", () => {
  const target = (now: string) => jumpTarget("month", Date.parse(now));
  assert.equal(target("2026-12-31T14:59:59.999Z"), Date.parse("2027-01-01T00:00:00+09:00"));
  assert.equal(target("2026-12-31T15:00:00Z"), Date.parse("2027-02-01T00:00:00+09:00"));
  assert.equal(target("2024-02-29T14:59:59Z"), Date.parse("2024-03-01T00:00:00+09:00"));
});

test("재기동은 저장한 배율로 DB 표본까지 계산한 뒤 기존 기록을 옮기지 않고 시계만 복원한다", async () => {
  const dialect = new PgDialect();
  for (const [rate, expected] of [[0, 79_000], [1, 84_000], [2, 89_000]]) {
    const saved = { launch: "previous", realMs: 1000, raceMs: 79_000, rate };
    const statements: ReturnType<typeof dialect.sqlToQuery>[] = [];
    const tx = { async execute(query: SQL) {
      const statement = dialect.sqlToQuery(query);
      statements.push(statement);
      return { rows: statement.sql.includes("for update") ? [saved] : [{ realMs: 6000, gameMs: 6000 }] };
    } } as unknown as Parameters<typeof restoreClock>[0];
    await restoreClock(tx, "stale");
    assert.equal(statements.length, 1);
    await restoreClock(tx, "next", true);
    const write = statements.at(-1)!;
    assert.deepEqual(write.params, ["next", 6000, expected]);
    assert.match(write.sql, /rate=1,speed=1/);
    assert.ok(statements.every(s => !/public\./.test(s.sql)));
  }
});
