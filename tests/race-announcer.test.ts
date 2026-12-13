import assert from "node:assert/strict";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import {
  advanceAnnouncer, announcerStarted, eliminationGroups,
  type Announcement, type AnnouncerInput, type AnnouncerState,
} from "../src/features/arena-playback/announcer";
import { announcerLines, racerCalls } from "../src/features/arena-playback/audio-catalog";
import type { RaceSnapshot } from "../src/features/race-lifecycle/snapshot";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const ready = new Set([
  ...Object.values(announcerLines).flat().map(clip => clip.id),
  ...[...racerCalls.values()].flatMap(pair => [pair.normal.id, pair.win.id]),
]);
const seeds = getBaseRacerSeedRows();
const entries = ["watermelon", "egg", "brick", "banana", "cola-can", "toy-car", "smartphone", "rubber-duck"]
  .map((racerId, laneIndex) => ({
    ...seeds.find(row => row.id === racerId)!, racerId, propId: racerId, userBetPool: 0, laneIndex,
  }));
const waiting = { roundNumber: 0, sequence: 6, status: "WAITING", raceId: null,
  bettingOpen: false, serverTime: iso(0) } satisfies RaceSnapshot;
const betting = { roundNumber: 1, sequence: 1, status: "BETTING", raceId: "race",
  bettingOpen: true, serverTime: iso(-63_000), bettingEndsAt: iso(-3000),
  track: getTrackSettings("STANDARD"), totalBetPool: 0, entries } satisfies RaceSnapshot;
const locked = { ...betting, sequence: 2, status: "LOCKED", bettingOpen: false } satisfies RaceSnapshot;
const cancelled = { ...locked, status: "CANCELLED", sequence: 5, cancelReason: "PREPARATION_TIMEOUT",
  cancelledAt: iso(-1000), refund: "FULL" } satisfies RaceSnapshot;

function race(ticks: number[] = [], count = 8, endTick = 5400, endMs = 70_000) {
  const eliminations = ticks.map((tick, index) => ({
    tick, racerId: entries[index].racerId, propId: entries[index].racerId, lastValidProgressMeters: 1,
  }));
  return { ...locked, status: "RACING", sequence: 4, entries: entries.slice(0, count),
    replayUrl: "/race", fallsUrl: "/falls", timing: raceTiming(endTick), eliminations,
    raceStartsAt: iso(0), raceEndsAt: iso(endMs) } satisfies RaceSnapshot;
}

const confirmed = { ...race(), status: "LOCKED", sequence: 3 } satisfies RaceSnapshot;
function frame(r: Extract<RaceSnapshot, { raceStartsAt: string }>, tick: number, complete = false) {
  return {
    raceId: r.raceId, roundNumber: r.roundNumber, tick, collisions: [], complete,
    ended: tick >= r.timing.endTick, eliminations: r.eliminations.filter(out => out.tick <= tick),
  };
}
const ids = (speech: Announcement | null) => speech?.parts.map(part => part.clip.id) ?? [];
const playing = { kind: "impact", priority: 2 } as const;

function viewer() {
  let state: AnnouncerState | null = null;
  return (r: RaceSnapshot, now: number, tick?: number, extra: Partial<AnnouncerInput> = {}, success = true) => {
    const sample = tick !== undefined && "raceStartsAt" in r
      ? frame(r, tick) : null;
    const result = advanceAnnouncer(state, {
      race: r, now, sample, view: { mode: "front" }, random: 0, ready, goVisible: false, ...extra,
    });
    state = success && result.speech ? announcerStarted(result.state, result.speech) : result.state;
    return { ...result, ids: ids(result.speech) };
  };
}

test("정상 다음 경기 개시, 마감 10초 전, 실제 마감 전환은 각 한 번만 알린다", () => {
  const read = viewer();
  read(waiting, -64_000);
  assert.deepEqual(read(betting, -63_000).ids, ["open-1"]);
  assert.equal(read(betting, -62_000).speech, null);
  assert.equal(read(betting, -13_001).speech, null);
  assert.deepEqual(read(betting, -13_000).ids, ["last-1"]);
  assert.equal(read(betting, -14_000).speech, null);
  assert.equal(read(betting, -13_000).speech, null);
  assert.equal(read(betting, -3000).speech, null);
  assert.deepEqual(read(locked, -2980).ids, ["start-1"]);
  assert.equal(read(locked, -2500).speech, null);
  assert.equal(read(locked, 0).speech, null);
  const joined = viewer();
  assert.equal(joined(betting, -13_000).speech, null);
  assert.equal(joined(betting, -12_900).speech, null);
  assert.equal(joined(locked, -3000, undefined, { reset: true }).speech, null);
});

test("확정된 3초부터 한 구간씩 읽고 실제 GO와 같은 경기 표본을 기다린다", () => {
  const read = viewer();
  read(betting, -4000);
  for (const [now, offset, duration] of [[-3000, 0, 0.61], [-2000, 0.61, 0.68], [-1000, 1.29, 0.72]]) {
    const cue = read(confirmed, now, 0);
    assert.deepEqual(cue.ids, ["start-2"]);
    assert.equal(cue.speech?.at, now);
    assert.equal(cue.speech?.deadline, now + 1000);
    assert.equal(cue.speech?.parts[0].offset, offset);
    assert.equal(cue.speech?.duration, duration);
    assert.equal(read(confirmed, now + 1, 0).speech, null);
  }
  assert.equal(read(confirmed, -1, 0, { goVisible: true }).speech, null);
  assert.equal(read(confirmed, 0, 0).speech, null);
  assert.equal(read(race(), 1, undefined, { goVisible: true }).speech, null);
  const go = read(race(), 10, 0.6, { goVisible: true });
  assert.deepEqual(go.ids, ["start-2"]);
  assert.equal(go.speech?.parts[0].offset, 2.01);
  assert.equal(go.speech?.duration, 0.9);
  assert.equal(read(race(), 20, 1.2, { goVisible: true }).speech, null);
});

test("짧은 준비, 미준비, 재생 실패와 시각 변경은 남은 숫자를 폐기하고 실제 출발만 허용한다", () => {
  for (const reason of ["short", "missing", "failed", "changed", "late"]) {
    const read = viewer();
    read(locked, -3200);
    const start = reason === "changed" ? { ...confirmed, raceStartsAt: iso(-200) } : confirmed;
    const first = read(start, reason === "short" ? -2900 : reason === "changed" ? -3200 : -3000, 0,
      reason === "missing" ? { ready: new Set() } : {}, reason !== "failed");
    if (reason === "short" || reason === "missing") assert.equal(first.speech, null);
    assert.equal(read(confirmed, reason === "late" ? -1600 : -2000, 0).speech, null);
    assert.equal(read(confirmed, -1000, 0).speech, null);
    const go = read(race(), 0, 0, { goVisible: true, playing });
    assert.deepEqual(go.ids, ["start-3"]);
    assert.equal(go.stop, true);
  }
});

test("취소, 재접속, 다음 라운드에서 이전 구호를 정지하고 지난 시각을 읽지 않는다", () => {
  const read = viewer();
  read(locked, -4000);
  read(confirmed, -3000, 0);
  assert.equal(read(confirmed, -2000, 0, { reset: true }).stop, true);
  assert.equal(read(confirmed, -1000, 0).speech, null);
  const cancel = read(cancelled, 0, 0, { goVisible: true, playing });
  assert.equal(cancel.stop, true);
  assert.equal(cancel.speech, null);
  const next = read({ ...betting, roundNumber: 2, raceId: "next", bettingEndsAt: iso(80_000) }, 20_000);
  assert.equal(next.stop, true);
  assert.deepEqual(next.ids, ["open-1"]);
  assert.equal(viewer()(race(), 5, 0.3, { goVisible: true }).speech, null);
});

test("4.55·4.58초, 10.80·11.00·11.58초의 마지막 표시 뒤 각각 두 명과 다수 멘트를 고른다", () => {
  const r = race([273, 275, 648, 660, 695]);
  const read = viewer();
  read(r, 0, 0);
  assert.equal(read(r, 4550, 273).speech, null);
  assert.deepEqual(read(r, 4584, 275).ids, ["multi-1"]);
  assert.equal(read(r, 10_800, 648).speech, null);
  assert.equal(read(r, 11_000, 660).speech, null);
  assert.deepEqual(read(r, 11_584, 695).ids, ["multi-2", "late-1"]);
  assert.equal(read(r, 11_584, 695).speech, null);
});

for (const [name, ticks, expected] of [
  ["첫 사건 +1초", [60, 120], [2]],
  ["첫 사건 +1초 초과", [60, 121], [1, 1]],
  ["연쇄 연장 금지", [60, 110, 121], [2, 1]],
  ["물리 63·66초 → 관전 61·62초", [3780, 3960], [2]],
  ["물리 63·66.05초 → 관전 61·62.0167초", [3780, 3963], [1, 1]],
  ["물리 59.5·61.5초 → 관전 59.5·60.5초", [3570, 3690], [2]],
] as const) {
  test(name, () => {
    const r = race([...ticks]);
    assert.deepEqual(eliminationGroups(r.eliminations).map(group => group.size), expected);
  });
}

test("60초 종료와 초과를 구분하고 연장이 하위 발화를 끊으면 겹친 묶음은 재생하지 않는다", () => {
  const closed = race([], 8, 3600, 60_000);
  const end = viewer();
  end(closed, 59_500, 3570);
  assert.equal(end(closed, 60_000, 3600).speech, null);

  const r = race([3570, 3690]);
  const read = viewer();
  read(r, 59_000, 3540);
  assert.equal(read(r, 59_500, 3570).speech, null);
  assert.equal(read(r, 60_000, 3600).speech, null);
  const overtime = read(r, 60_010, 3601.8, { playing });
  assert.deepEqual(overtime.ids, ["extra-1"]);
  assert.equal(overtime.stop, true);
  const group = read(r, 60_500, 3690, { playing: overtime.speech });
  assert.equal(group.stop, false);
  assert.equal(group.speech, null);
  assert.equal(read(r, 62_000, 3960).speech, null);
  assert.equal(read(r, 59_900, 3594).speech, null);
  assert.equal(read(r, 60_010, 3601.8).speech, null);
});

test("다음 사건까지 들어가는 호명만 선택하고 대안이 있으면 직전 성공 문구를 피한다", () => {
  const r = race([120, 216, 480, 660, 900]);
  const read = viewer();
  read(r, 0, 0);
  const first = read(r, 2000, 120);
  assert.deepEqual(first.ids, ["normal-watermelon", "out-1"]);
  assert.equal(first.speech?.deadline, 3600);
  assert.equal(first.speech?.parts[1].delay, 0.805);
  assert.ok(Math.abs(first.speech!.duration - 1.595) < 1e-8);
  assert.deepEqual(read(r, 3600, 216).ids, ["normal-egg", "out-2"]);
  assert.deepEqual(read(r, 8000, 480).ids, ["normal-brick", "out-1"]);
  assert.deepEqual(read(r, 11_000, 660, { ready: new Set(["normal-banana", "out-1"]) }).ids,
    ["normal-banana", "out-1"]);
  assert.deepEqual(read(r, 15_000, 900).ids, ["normal-cola-can", "out-2", "late-1"]);
  const short = race([120, 215]);
  const few = viewer();
  few(short, 0, 0);
  assert.equal(few(short, 2000, 120).speech, null);
});

test("레이서 누락, 실패와 재접속 중 지난 묶음은 대체 호명하거나 다시 재생하지 않는다", () => {
  const r = race([120, 300, 480, 510, 780]);
  r.eliminations[0].racerId = "unknown";
  const read = viewer();
  read(r, 0, 0);
  assert.equal(read(r, 2000, 120).speech, null);
  assert.deepEqual(read(r, 5000, 300, {}, false).ids, ["normal-egg", "out-1"]);
  assert.equal(read(r, 4900, 294).speech, null);
  assert.equal(read(r, 5010, 300.6).speech, null);
  assert.equal(read(r, 8100, 486, { reset: true }).speech, null);
  assert.equal(read(r, 8500, 510).speech, null);
  assert.deepEqual(read(r, 13_000, 780).ids, ["normal-cola-can", "out-1", "late-1"]);
  const mid = viewer();
  mid(r, 2000);
  assert.equal(mid(r, 5500, 330).speech, null);
  assert.deepEqual(mid(r, 8500, 510).ids, ["multi-1"]);
});

test("두 명 잔류가 묶음과 건너뛴 세 명보다 우선하며 마지막 탈락자는 생략한다", () => {
  const r = race([120, 130, 140, 480], 5, 480, 8000);
  const read = viewer();
  read(r, 0, 0);
  assert.equal(read(r, 2167, 130).speech, null);
  assert.deepEqual(read(r, 2334, 140).ids, ["late-2"]);
  assert.equal(read(r, 2400, 144).speech, null);
  assert.equal(read(r, 8000, 480).speech, null);
  const busy = viewer();
  busy(r, 0, 0);
  assert.equal(busy(r, 2334, 140, { playing }).speech, null);
  assert.equal(busy(r, 3000, 180).speech, null);
});

test("최고 충격만 허용하고 8초 침묵 뒤 분위기 멘트를 한 번 선택한다", () => {
  const r = race();
  const collisions = [599, 600, 680].map((strength100, index) => ({
    tick: (index + 1) * 60, strength100, point: { x: 0, y: 0, z: 0 },
    racerId: "egg", target: { kind: "leftRail" } as const,
  }));
  const read = viewer();
  read(r, 0, 0);
  const hit = (tick: number, active = false) => read(r, tick / 60 * 1000, tick,
    { sample: { ...frame(r, tick), collisions }, playing: active ? playing : null });
  assert.equal(hit(60).speech, null);
  assert.deepEqual(hit(120).ids, ["hit-1"]);
  assert.equal(hit(180, true).speech, null);
  assert.equal(hit(181).speech, null);
  assert.equal(read(r, 12_409, 744.54).speech, null);
  assert.deepEqual(read(r, 12_410, 744.6).ids, ["late-3"]);
  assert.equal(read(r, 12_430, 745.8).speech, null);
  assert.deepEqual(read(r, 22_000, 1320).ids, ["late-4"]);
});

const last = race([600], 2, 600, 10_000);
const result = {
  ...last, status: "RESULT", sequence: 5, winnerRacerId: "egg", winnerPropId: "egg", rankings: [],
} satisfies RaceSnapshot;
const podium = { sample: frame(result, 600, true), view: { mode: "winner", lane: 1 } } as const;

test("RESULT, 착지 완료와 우승 화면이 모두 일치할 때만 기존 발화를 끊고 공식 우승을 한 번 읽는다", () => {
  const read = viewer();
  read(last, 9000, 540);
  assert.equal(read(last, 10_000, 600, podium).speech, null);
  assert.equal(read(result, 10_100, 600, { view: podium.view }).speech, null);
  assert.equal(read(result, 10_200, 600, { sample: podium.sample }).speech, null);
  assert.equal(read(result, 10_250, 600, { ...podium, view: { mode: "winner", lane: 0 } }).speech, null);
  const win = read(result, 10_300, 600, { ...podium, playing });
  assert.equal(win.stop, true);
  assert.deepEqual(win.ids, ["intro-1", "win-egg", "end-1"]);
  assert.ok(Math.abs(win.speech!.parts[1].delay - 1.72) < 1e-8);
  assert.ok(Math.abs(win.speech!.parts[2].delay - 2.595) < 1e-8);
  assert.ok(Math.abs(win.speech!.duration - 3.645) < 1e-8);
  assert.equal(read(result, 10_350, 600, podium).speech, null);
});

test("결과 중간 입장, 다른 경기 표본, 미등록 이름과 우승 호명 누락은 발표 전체를 생략한다", () => {
  const joined = viewer();
  joined(result, 10_100);
  assert.equal(joined(result, 10_500, 600, podium).speech, null);
  const read = viewer();
  read(last, 9000, 540);
  assert.equal(read(result, 10_100, 600, { ...podium, sample: { ...podium.sample, raceId: "other" } }).speech, null);
  const missing = new Set(ready);
  missing.delete("win-egg");
  assert.equal(read(result, 10_200, 600, { ...podium, ready: missing }).speech, null);
  assert.equal(read(result, 10_300, 600, podium).speech, null);
  const unknown = viewer();
  unknown(last, 9000, 540);
  assert.equal(unknown({ ...result, winnerRacerId: "unknown", entries: [
    entries[0], { ...entries[1], racerId: "unknown" },
  ] }, 10_300, 600, podium).speech, null);
});

test("재접속 뒤 표본이 늦으면 첫 표본까지 소비하고 다음 사건만 알린다", () => {
  const r = race([120, 300, 540]);
  const read = viewer();
  read(r, 0, 0);
  assert.deepEqual(read(r, 2000, 120).ids, ["normal-watermelon", "out-1"]);
  assert.equal(read(r, 5000, undefined, { reset: true }).speech, null);
  assert.equal(read(r, 5100, 306).speech, null);
  assert.deepEqual(read(r, 9000, 540).ids, ["normal-brick", "out-2"]);
});

test("출발과 연장은 바로 다음 두 명 안내까지 들어가는 길이만 선택한다", () => {
  const read = viewer();
  const r = race([300, 3870], 4);
  read(r, 59_990, 3599);
  const extra = read(r, 60_010, 3601.8, { random: 0.55 });
  assert.equal(extra.speech?.deadline, 61_500);
  assert.ok(extra.speech && extra.speech.duration <= 1.49);
  assert.equal(read(r, 61_500, 3870).speech?.kind, "finalTwo");

  const start = viewer();
  const short = race([81], 3);
  start(locked, -100);
  assert.deepEqual(start(short, 20, 1.2, { goVisible: true, random: 0.99 }).ids, ["start-3"]);
  assert.equal(start(short, 1350, 81).speech?.kind, "finalTwo");
});
