import assert from "node:assert/strict";
import { countdownAt } from "../src/shared/ui/pixel/effect-timeline";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import {
  advanceAnnouncer, type AnnouncerInput, type AnnouncerState,
} from "../src/features/arena-playback/announcer";
import { createArenaSync } from "../src/features/arena-playback/sync";
import type { RaceSnapshot } from "../src/features/race-lifecycle/snapshot";
import {
  eliminationGroups as plannedGroups, maxImpactTicks, planBetting, planRace, planResult,
  type AnnouncerCue, type AnnouncerPlan,
} from "../src/shared/announcer/planner";
import { raceTiming, simulationTickAtViewingTime } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";

const iso = (ms: number) => new Date(ms).toISOString();
const seeds = getBaseRacerSeedRows();
const entries = ["watermelon", "egg", "brick", "banana", "cola-can", "toy-car", "smartphone", "rubber-duck"]
  .map((racerId, laneIndex) => ({
    ...seeds.find(row => row.id === racerId)!, racerId, propId: racerId, userBetPool: 0, laneIndex,
  }));
const waiting = { roundNumber: 0, sequence: 6, status: "WAITING", raceId: null,
  bettingOpen: false, serverTime: iso(0) } satisfies RaceSnapshot;
const betting = { roundDate: "1970-01-01", dailyRoundNumber: 1, roundNumber: 1, sequence: 1, status: "BETTING", raceId: "race",
  bettingOpen: true, serverTime: iso(-63_000), bettingEndsAt: iso(-3000),
  track: getTrackSettings("STANDARD", "v2"), totalBetPool: 0, entries } satisfies RaceSnapshot;
const locked = { ...betting, sequence: 2, status: "LOCKED", bettingOpen: false } satisfies RaceSnapshot;
const cancelled = { ...locked, status: "CANCELLED", sequence: 5, cancelReason: "PREPARATION_TIMEOUT",
  cancelledAt: iso(-1000), refund: "FULL" } satisfies RaceSnapshot;

function race(ticks: number[] = [], count = 8, endTick = 5400, endMs = 70_000) {
  const eliminations = ticks.map((tick, index) => ({
    tick, racerId: entries[index].racerId, propId: entries[index].racerId, lastValidProgressMeters: 1,
  }));
  return { ...locked, status: "RACING", sequence: 4, entries: entries.slice(0, count),
    replayUrl: "/race", fallsUrl: "/falls", timing: raceTiming(endTick, 3), eliminations,
    raceStartsAt: iso(0), raceEndsAt: iso(endMs) } satisfies RaceSnapshot;
}

function frame(r: Extract<RaceSnapshot, { raceStartsAt: string }>, tick: number, complete = false) {
  return {
    raceId: r.raceId, roundNumber: r.roundNumber, tick, collisions: [], complete,
    ended: tick >= r.timing.endTick, eliminations: r.eliminations.filter(out => out.tick <= tick),
  };
}
function viewer() {
  let state: AnnouncerState | null = null;
  return (r: RaceSnapshot, now: number, tick?: number, extra: Partial<AnnouncerInput> = {}) => {
    const sample = tick !== undefined && "raceStartsAt" in r ? frame(r, tick) : null;
    const result = advanceAnnouncer(state, {
      race: r, now, sample, view: { mode: "front" }, visibleCue: now < 0 ? countdownAt(0, -3000, now) : null, ...extra,
    });
    state = result.state;
    return result;
  };
}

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
    assert.deepEqual(plannedGroups(r.eliminations, 3).map(group => group.size), expected);
  });
}

const schedule = { raceId: "race", opensAt: -63_000, bettingEndsAt: -3000 };
const publication = {
  publishedAt: -3000, raceStartsAt: 0, endTick: 5400, overtimePlaybackRate: 3, racerCount: 8,
  eliminations: race().eliminations, impactTicks: [] as number[],
};
function planned(input: Partial<Parameters<typeof planRace>[1]> = {}) {
  return planRace(planBetting(schedule), { ...publication, ...input });
}

function byKind(plan: AnnouncerPlan, kind: AnnouncerCue["kind"]) {
  return plan.cues.filter(cue => cue.kind === kind);
}

function checkIntervals(plan: AnnouncerPlan) {
  let end = -Infinity;
  assert.equal(new Set(plan.cues.map(cue => cue.key)).size, plan.cues.length);
  for (const cue of plan.cues) {
    assert.ok(cue.at >= end - 1e-8, `${cue.key} overlaps ${end}`);
    end = cue.at + cue.duration * 1000;
    assert.ok(end <= cue.deadline + 1e-8, cue.key);
  }
}

function checkCycle(ids: string[], expected: string[]) {
  assert.equal(ids.length, expected.length + 1);
  assert.deepEqual([...ids.slice(0, -1)].sort(), expected);
  assert.notEqual(ids.at(-2), ids.at(-1));
}

test("공통표는 확정 전 마감까지만, 3초부터는 숫자와 GO를 각 정시에 한 번씩 계획한다", () => {
  const before = planBetting(schedule);
  const copy = structuredClone(before);
  assert.deepEqual(before.cues.map(cue => [cue.kind, cue.at]), [
    ["bettingOpen", -63_000], ["tenSecondsLeft", -13_000], ["bettingClosed", -3000],
  ]);
  const full = planRace(before, publication);
  assert.deepEqual(before, copy);
  assert.deepEqual(full, planRace(JSON.parse(JSON.stringify(before)), publication));
  assert.deepEqual(planRace(full, publication), full);
  assert.deepEqual(full.cues.slice(0, 2), before.cues.slice(0, 2));
  assert.deepEqual(full.cues.slice(2, 6).map(cue =>
    [cue.kind, cue.at, cue.parts[0].clipId, cue.parts[0].offset, cue.duration]), [
    ["countdown", -3000, "start-2", 0, 0.61], ["countdown", -2000, "start-2", 0.61, 0.68],
    ["countdown", -1000, "start-2", 1.29, 0.72], ["raceStart", 0, "start-2", 2.01, 0.9],
  ]);
  checkIntervals(full);
  for (const publishedAt of [-2999, -1000]) {
    const short = planned({ publishedAt });
    assert.deepEqual(short.cues.slice(0, 3), before.cues);
    assert.equal(byKind(short, "countdown").length, 0);
    assert.match(byKind(short, "raceStart")[0].parts[0].clipId, /^start-[34]$/);
    checkIntervals(short);
  }
});

test("다섯 경기의 개시, 우승 도입·축하와 호명 뒤 탈락 8종은 각각 독립 순환한다", () => {
  const openings: string[] = [];
  const intros: string[] = [];
  const endings: string[] = [];
  const outs: string[] = [];
  let prior: AnnouncerPlan | undefined;
  for (let i = 0; i < 5; i++) {
    const initial = planBetting({ ...schedule, raceId: `round-${i}` }, prior?.rotation);
    const eliminations = race([180, 480, 780, 1080, 1380, 1680, 1980]).eliminations;
    const running = planRace(initial, { ...publication, eliminations, endTick: 1980 });
    openings.push(initial.cues[0].parts[0].clipId);
    assert.equal(byKind(running, "winner").length, 0);
    assert.equal(running.rotation.winnerIntro, prior?.rotation.winnerIntro);
    const phrases = byKind(running, "elimination");
    assert.deepEqual(phrases.map(cue => cue.parts[0].clipId),
      ["normal-watermelon", "normal-egg", "normal-brick", "normal-banana", "normal-cola-can"]);
    assert.equal(phrases[4].parts[2].clipId, "late-1");
    outs.push(...phrases.map(cue => cue.parts[1].clipId));
    const official = { raceEndsAt: 33_000, winnerRacerId: "rubber-duck" };
    assert.deepEqual(planResult(running, { ...official, winnerRacerId: null }), running);
    assert.deepEqual(planResult(running, { ...official, winnerRacerId: "missing" }), running);
    const result = planResult(running, official);
    assert.deepEqual(planResult(result, official), result);
    assert.equal(byKind(result, "winner").length, 1);
    const [winner] = byKind(result, "winner");
    assert.equal(winner.at, 33_000);
    assert.equal(winner.parts.length, 3);
    const [intro, name, end] = winner.parts;
    assert.equal(name.clipId, "win-rubber-duck");
    assert.equal(name.delay, intro.duration + 0.18);
    assert.equal(end.delay, name.delay + 1.06 + 0.055);
    intros.push(intro.clipId);
    endings.push(end.clipId);
    checkIntervals(result);
    prior = JSON.parse(JSON.stringify(result));
  }
  checkCycle(openings, ["open-1", "open-2", "open-3", "open-4"]);
  checkCycle(intros, ["intro-1", "intro-2", "intro-3", "intro-4"]);
  checkCycle(endings, ["end-1", "end-2", "end-3", "end-4"]);
  for (const start of [0, 8, 16]) {
    checkCycle(outs.slice(start, start + 9), ["out-1", "out-2", "out-3", "out-4", "out-5", "out-6", "out-7", "out-8"]);
  }
});

test("한 경기에서 최고 강도 충돌과 8초 침묵 안내를 각각 5회 순환하고 동일 틱은 합친다", () => {
  const impactTicks = maxImpactTicks([
    [59, 0, 1, 0, 0, 0, 599], [60, 0, 1, 0, 0, 0, 600], [60, 1, 2, 0, 0, 0, 700],
    [795, 0, 1, 0, 0, 0, 601], [1530, 0, 1, 0, 0, 0, 600], [2265, 0, 1, 0, 0, 0, 600],
    [4320, 0, 1, 0, 0, 0, 600],
  ]);
  assert.deepEqual(impactTicks, [60, 795, 1530, 2265, 4320]);
  const plan = planned({ impactTicks });
  const hits = byKind(plan, "impact");
  const moods = byKind(plan, "atmosphere");
  assert.deepEqual(hits.map(cue => cue.at), [1000, 13_250, 25_500, 37_750, 64_000]);
  checkCycle(hits.map(cue => cue.parts[0].clipId), ["hit-1", "hit-2", "hit-3", "hit-4"]);
  checkCycle(moods.map(cue => cue.parts[0].clipId), ["late-3", "late-4", "late-5", "late-6"]);
  for (const mood of moods) {
    const prior = plan.cues[plan.cues.indexOf(mood) - 1];
    assert.equal(mood.at - prior.at - prior.duration * 1000, 8000);
  }
  checkIntervals(plan);
  const spaced = planned({ impactTicks: [120, 599, 600, 601, 1080] });
  assert.deepEqual(byKind(spaced, "impact").map(cue => cue.at), [2000, 10_000, 18_000]);
  checkIntervals(spaced);
  const busy = planned({ impactTicks: [540, 660] });
  assert.equal(byKind(busy, "atmosphere")[0].at, 8900);
  assert.deepEqual(byKind(busy, "impact").map(cue => cue.at), [11_000]);
  checkIntervals(busy);
});

test("첫 탈락 +1초 묶음과 동시 충돌, 두 명 잔류 및 마지막 탈락의 우선순위를 지킨다", () => {
  const plan = planned({
    racerCount: 7, eliminations: race([120, 180, 420, 430, 450, 720]).eliminations,
    impactTicks: [120, 150, 180, 420, 450, 720], endTick: 720,
  });
  assert.deepEqual(plan.cues.filter(cue => cue.at > 0).map(cue => [cue.at, cue.parts[0].clipId]),
    [[3000, "multi-1"], [7500, "late-2"]]);
  checkIntervals(plan);
  const many = planned({ eliminations: race([120, 130, 140]).eliminations });
  assert.match(byKind(many, "group")[0].parts[0].clipId, /^multi-[2-5]$/);
});

test("정규 60초 초과부터 연장하고 3배속 관전 시각의 다음 필수 안내를 침범하지 않는다", () => {
  assert.equal(byKind(planned({ endTick: 3600 }), "overtime").length, 0);
  const plan = planned({ racerCount: 4, eliminations: race([300, 3870, 4500]).eliminations,
    endTick: 4500, impactTicks: [3540, 3600, 3601, 3870] });
  assert.deepEqual(byKind(plan, "overtime").map(cue => [cue.at, cue.deadline]), [[60_006, 61_500]]);
  assert.ok([1.31, 1.29].includes(byKind(plan, "overtime")[0].duration));
  assert.equal(byKind(plan, "finalTwo")[0].at, 61_500);
  assert.equal(byKind(plan, "impact").length, 0);
  checkIntervals(plan);
  const crossing = planned({ eliminations: race([3570, 3690]).eliminations });
  assert.equal(byKind(crossing, "overtime").length, 1);
  assert.equal(byKind(crossing, "group").length, 0);
  checkIntervals(crossing);
});

test("시간 부족 시 보류하고, 한 가지만 맞으면 반복하고, 맞는 대사가 없으면 소비하지 않는다", () => {
  const prior = { bettingOpen: { cycle: 1, last: "open-3", remaining: ["open-2"] } };
  const open = (ms: number) => planBetting({ ...schedule, opensAt: -13_000 - ms }, prior);
  const skipped = open(1659);
  assert.equal(byKind(skipped, "bettingOpen").length, 0);
  assert.deepEqual(skipped.rotation.bettingOpen, prior.bettingOpen);
  const only = open(1660);
  assert.equal(only.cues[0].parts[0].clipId, "open-3");
  const other = open(1870);
  assert.equal(other.cues[0].parts[0].clipId, "open-4");
  assert.equal(planBetting(schedule, other.rotation).cues[0].parts[0].clipId, "open-2");
  assert.deepEqual(prior.bettingOpen.remaining, ["open-2"]);
  const short = (tick: number) => planned({ eliminations: race([120, tick]).eliminations });
  const first = byKind(short(216), "elimination")[0];
  assert.deepEqual(first.parts.map(part => part.clipId), ["normal-watermelon", "out-1"]);
  assert.equal(first.parts[1].delay, 0.805);
  assert.equal(first.deadline, 3600);
  assert.equal(byKind(short(215), "elimination")[0].at, 3584);
  const milestone = planned({ publishedAt: -1000, racerCount: 3, eliminations: race([81]).eliminations });
  assert.equal(byKind(milestone, "raceStart")[0].parts[0].clipId, "start-3");
  assert.equal(byKind(milestone, "finalTwo")[0].at, 1350);
});

function broadcast() {
  const running = race([300, 660, 690, 1800, 2100, 3960, 5400]);
  const before = planBetting(schedule);
  const during = planRace(before, { ...publication, eliminations: running.eliminations, impactTicks: [120, 1200, 4300] });
  const winner = "rubber-duck";
  const after = planResult(during, { raceEndsAt: 70_000, winnerRacerId: winner });
  const live = { ...running, announcerSchedule: during };
  return {
    open: { ...betting, announcerSchedule: before },
    close: { ...locked, announcerSchedule: before },
    confirmed: { ...live, status: "LOCKED", sequence: 3 } satisfies RaceSnapshot,
    live,
    result: { ...live, status: "RESULT", sequence: 5, winnerRacerId: winner, winnerPropId: winner,
      announcerSchedule: after, rankings: entries.toReversed().map(({ racerId }, i) => ({
        racerId, propId: racerId, rank: i + 1, eliminatedAtTick: null, eliminatedAtMs: null,
      })) } satisfies RaceSnapshot,
  };
}

test("정면 30fps·탑뷰 60fps에서 베팅부터 공식 결과까지 사건·예정 시각과 조합이 같다", () => {
  const { open, confirmed, live, result } = broadcast();
  function watch(fps: number, mode: "front" | "top") {
    const read = viewer();
    const heard: AnnouncerCue[] = [];
    read(waiting, -64_000);
    for (let i = -63 * fps; i <= 71 * fps; i++) {
      const now = i * 1000 / fps;
      const snapshot = now < -3000 ? open : now < 0 ? confirmed : now < 70_000 ? live : result;
      const complete = now >= 70_300;
      const tick = simulationTickAtViewingTime(now / 1000, 5400, 3);
      const { speech } = read(snapshot, now, tick, {
        view: complete ? { mode: "winner", lane: 7 } : { mode }, ...(now > 0 && now < 500 && { visibleCue: "GO!" as const }),
        sample: now < -3000 ? null : frame(live, tick, complete),
      });
      if (speech) heard.push(speech);
    }
    return heard;
  }
  const heard = watch(30, "front");
  assert.deepEqual(heard, result.announcerSchedule.cues);
  assert.deepEqual(watch(60, "top"), heard);
  assert.deepEqual(heard.slice(0, 7).map(cue => [cue.kind, cue.at]), [
    ["bettingOpen", -63_000], ["tenSecondsLeft", -13_000], ["countdown", -3000],
    ["countdown", -2000], ["countdown", -1000], ["raceStart", 0], ["impact", 2000],
  ]);
  assert.equal(heard.at(-1)?.parts[1].clipId, "win-rubber-duck");
});

test("남은 여유가 5ms인 조합도 24·30·60fps의 첫 표시 프레임에서 같은 시각과 순서로 읽는다", () => {
  const r = race([120, 216]);
  const live = { ...r, announcerSchedule: planned({ eliminations: r.eliminations }) };
  for (const fps of [24, 30, 60]) {
    const read = viewer();
    read(live, 1999, 119.94);
    const now = 1999 + 1000 / fps;
    const first = read(live, now, now * 0.06).speech!;
    assert.equal(first.at, 2000);
    assert.equal(first.deadline, 3600);
    assert.deepEqual(first.parts.map(p => p.clipId), ["normal-watermelon", "out-1"]);
    const next = read(live, 3600, 216, { playing: first });
    assert.equal(next.stop, true);
    assert.equal(next.speech?.parts[0].clipId, "normal-egg");
  }
  const late = viewer();
  late(live, 1999, 119.94);
  assert.equal(late(live, 2200, 132).speech, null);
});

test("조회·스트림 단계 확장은 같은 키를 유지하고 과거 단계와 중복 배달을 무시한다", () => {
  const { open, close, confirmed, live } = broadcast();
  const clock = createArenaSync();
  const read = viewer();
  const receive = (race: RaceSnapshot, now: number) =>
    clock.receive({ ...race, serverTime: iso(now) }, now)?.snapshot;
  read(waiting, -64_000);
  assert.equal(read(receive(open, -63_000)!, -63_000).speech?.kind, "bettingOpen");
  assert.equal(read(receive(open, -62_980)!, -62_980).speech, null);
  assert.equal(read(open, -13_000).speech?.kind, "tenSecondsLeft");
  assert.equal(read(open, -14_000).speech, null);
  assert.equal(read(open, -13_000).speech, null);
  assert.equal(read(open, -3000).speech, null);
  const closing = read(receive(close, -3000)!, -3000).speech!;
  assert.equal(closing.kind, "bettingClosed");
  const three = read(receive(confirmed, -2980)!, -2980, 0, { playing: closing });
  assert.equal(three.stop, true);
  assert.equal(three.speech?.cueIndex, 0);
  assert.equal(receive(close, -2970), undefined);
  assert.equal(read(confirmed, -2950, 0).speech, null);
  assert.equal(read(confirmed, -2000, 0).speech?.cueIndex, 1);
  assert.equal(read(confirmed, -1000, 0).speech?.cueIndex, 2);
  assert.equal(read(receive(live, 0)!, 0, 0).speech, null);
  assert.equal(read(live, 5, 0, { visibleCue: "GO!", sample: { ...frame(live, 0), raceId: "other" } }).speech, null);
  const go = read(live, 20, 1.2, { visibleCue: "GO!" }).speech!;
  assert.deepEqual([go.at, go.parts[0].offset], [0, 2.01]);
  assert.equal(read(live, 30, 1.8, { visibleCue: "GO!" }).speech, null);
  assert.equal(read(live, 2000, 119).speech, null);
  assert.equal(read(live, 2010, 120).speech?.kind, "impact");
  assert.equal(read(live, 5000, 299).speech, null);
  assert.equal(read(live, 5010, 300).speech?.kind, "elimination");
});

test("지연·취소·재접속 후 지난 숫자와 출발을 반복하지 않는다", () => {
  const { open, close, confirmed, live } = broadcast();
  const read = viewer();
  read(open, -5000);
  read(close, -3000);
  assert.equal(read(close, -2000, 0).speech, null);
  assert.equal(read(close, 0, 0, { visibleCue: "GO!" }).speech, null);
  assert.equal(read(cancelled, 0).stop, true);
  const returning = viewer();
  returning(open, -5000);
  const first = returning(confirmed, -3000, 0).speech!;
  assert.equal(returning(cancelled, -2900, undefined, { playing: first }).stop, true);
  const late = viewer();
  late(confirmed, -1000, 0);
  assert.equal(late(live, 1, 0, { reset: true, visibleCue: "GO!" }).speech, null);
  assert.equal(late(live, 100, 6, { visibleCue: "GO!" }).speech, null);
  assert.equal(late(live, 2000, 120).speech?.kind, "impact");
});

test("중간 입장·새로고침·재접속에서 첫 표본까지 소비하고 이후 공통 발화로 복귀한다", () => {
  const { live } = broadcast();
  for (const resume of [false, true]) {
    const read = viewer();
    if (resume) read(live, 0, 0);
    assert.equal(read(live, 4900, undefined, { reset: resume }).speech, null);
    assert.equal(read(live, 5010, 301).speech, null);
    assert.equal(read(live, 5020, 302).speech, null);
    assert.equal(read(live, 11_500, 690).speech?.kind, "group");
    assert.equal(read(structuredClone(live), 11_510, 691).speech, null);
  }
  const read = viewer();
  read(live, 0, 0);
  assert.equal(read(live, 7000, 420).speech, null);
});

test("착지·공식 우승 화면과 우승 호명이 일치해야 결과를 한 번만 허용한다", () => {
  const { live, result } = broadcast();
  const read = viewer();
  read(live, 69_900, 5382);
  const sample = frame(result, 5400, true);
  const view = { mode: "winner", lane: 7 } as const;
  assert.equal(read(live, 70_000, 5400, { sample, view }).speech, null);
  assert.equal(read(result, 70_050, 5400, { view }).speech, null);
  assert.equal(read(result, 70_080, 5400, { sample }).speech, null);
  assert.equal(read(result, 70_100, 5400, { sample, view: { ...view, lane: 0 } }).speech, null);
  assert.equal(read(result, 70_150, 5400, { sample, view }).speech?.kind, "winner");
  assert.equal(read({ ...result }, 70_200, 5400, { sample, view }).speech, null);
  const late = viewer();
  late(result, 70_001);
  assert.equal(late(result, 70_100, 5400, { sample, view }).speech, null);
  const wrong = structuredClone(result);
  wrong.announcerSchedule.cues.at(-1)!.parts[1].clipId = "win-egg";
  const other = viewer();
  other(live, 69_900, 5382);
  assert.equal(other(wrong, 70_100, 5400, { sample, view }).speech, null);
});

test("세 명 탈락을 두 명으로 알리는 손상된 중계표는 플레이어에서도 무시한다", () => {
  const r = race([120, 130, 140]);
  const announcerSchedule = planned({ eliminations: r.eliminations });
  const group = byKind(announcerSchedule, "group")[0];
  group.parts[0] = { clipId: "multi-1", offset: 0, duration: 1.72, delay: 0 };
  group.duration = 1.72;
  const live = { ...r, announcerSchedule };
  const read = viewer();
  read(live, 1000, 60);
  assert.equal(read(live, group.at, 140).speech, null);
});

test("2배속 중계의 한 묶음은 최대 120틱이고 5,400틱 이후에도 정상 속도로 알린다", () => {
  for (const delta of [120, 121]) {
    const { eliminations } = race([5400, 5400 + delta]);
    assert.equal(plannedGroups(eliminations, 2).length, delta === 120 ? 1 : 2);
  }
  const plan = planned({ endTick: 10800, overtimePlaybackRate: 2,
    eliminations: race([6000]).eliminations });
  assert.equal(plan.cues.find(c => c.kind === "overtime")?.at, 60009);
  assert.equal(plan.cues.find(c => c.tick === 6000)?.at, 80000);
  assert.ok(plan.cues.every(c => c.deadline <= 120000));
});

test("전원 탈락 음성 2×2 조합은 공식 착지 화면과 무효 화면에서만 한 번씩 재생한다", () => {
  const live = race([300, 660, 690, 1800, 2100, 3960, 5400, 5400]);
  const running = planned({ eliminations: live.eliminations });
  const official = { raceEndsAt: 70_000, winnerRacerId: null, allOutAt: 71_000 };
  assert.ok(running.cues.every(c => c.tick !== 5400 && c.at + c.duration * 1000 <= 70_000));
  for (const out of [1, 2]) for (const refund of [1, 2]) {
    const source = structuredClone(running);
    source.rotation.allOut = { cycle: 1, last: "all-out-" + (3 - out), remaining: ["all-out-" + out] };
    source.rotation.refund = { cycle: 1, last: "refund-" + (3 - refund), remaining: ["refund-" + refund] };
    const plan = planResult(source, official);
    assert.deepEqual(planResult(JSON.parse(JSON.stringify(source)), official), plan);
    assert.deepEqual(planResult(plan, official), plan);
    checkIntervals(plan);
    assert.equal(byKind(plan, "winner").length, 0);
    assert.deepEqual(plan.cues.slice(-2).map(c => [c.kind, c.parts[0].clipId, c.at, c.deadline]), [
      ["allOut", "all-out-" + out, 71_000, 73_400], ["refund", "refund-" + refund, 73_400, 85_000],
    ]);
    const result = { ...live, status: "RESULT", sequence: 5, refund: "FULL", resultReason: "ALL_OUT",
      announcerSchedule: plan } satisfies RaceSnapshot;
    const picture = frame(result, 5400, true);
    const outFrame = { ...picture, allOut: { kind: "allOut", at: 71_000 } } as const;
    const refundFrame = { ...picture, allOut: { kind: "refund", at: 73_400 } } as const;
    const read = viewer();
    read(live, 69_900, 5382);
    assert.equal(read(result, 70_100, 5400).speech, null);
    assert.equal(read(result, 71_000, 5400, { sample: picture }).speech, null);
    const first = read(result, 71_020, 5400, { sample: outFrame }).speech;
    assert.equal(first?.kind, "allOut");
    assert.equal(read(result, 71_040, 5400, { sample: outFrame }).speech, null);
    assert.equal(read(result, 73_400, 5400, { sample: outFrame }).speech, null);
    const next = read(result, 73_420, 5400, { sample: refundFrame, playing: first! });
    assert.ok(next.stop);
    assert.equal(next.speech?.kind, "refund");
    assert.equal(read(result, 73_500, 5400, { sample: refundFrame }).speech, null);
    const join = viewer();
    join(result, 71_005);
    assert.equal(join(result, 71_050, 5400, { sample: outFrame }).speech, null);
    assert.equal(join(result, 73_420, 5400, { sample: refundFrame }).speech?.kind, "refund");
    const resumed = viewer();
    resumed(live, 69_900, 5382);
    resumed(result, 73_401, 5400, { reset: true });
    assert.equal(resumed(result, 73_440, 5400, { sample: refundFrame }).speech, null);
  }
});

test("마감 1180ms와 쓰리 경계에서 겹치는 마감만 중단하고 시계 보정에도 구호를 반복하지 않는다", () => {
  for (const delay of [0, 679, 680, 681, 2720]) {
    const bettingEndsAt = -3500 - delay;
    const before = planBetting({ ...schedule, bettingEndsAt });
    const plan = planRace(before, { ...publication, publishedAt: -3500 });
    checkIntervals(plan);
    assert.equal(byKind(plan, "bettingClosed").length, delay < 680 ? 0 : 1);
    const closing = { ...locked, bettingEndsAt: iso(bettingEndsAt), announcerSchedule: before };
    const confirmed = { ...race(), bettingEndsAt: iso(bettingEndsAt), status: "LOCKED", sequence: 3,
      announcerSchedule: plan } satisfies RaceSnapshot;
    const read = viewer();
    read(closing, bettingEndsAt - 1);
    const playing = read(closing, bettingEndsAt).speech!;
    assert.equal(playing.kind, "bettingClosed");
    assert.equal(read(confirmed, -3500, 0, { playing }).stop, delay < 680);
    assert.equal(read(confirmed, -3000, 0).speech?.cueIndex, 0);
    assert.equal(read(confirmed, -990, 0).speech?.cueIndex, 2);
    for (const now of [-2900, -2000, -1000, -10]) assert.equal(read(confirmed, now, 0).speech, null);
    assert.equal(read(confirmed, 0, 0, { visibleCue: "GO!" }).speech?.cueIndex, 3);
    assert.equal(read(confirmed, 5, 0, { visibleCue: "GO!" }).speech, null);
  }
});

test("첫 프레임에 탈락과 충돌이 있어도 GO가 먼저 한 번만 들린다", () => {
  const r = race([1, 1, 1, 1, 1, 1]);
  const announcerSchedule = planned({ eliminations: r.eliminations, impactTicks: [1, 2] });
  checkIntervals(announcerSchedule);
  assert.deepEqual(announcerSchedule.cues.filter(c => c.at >= 0 && c.at < 900)
    .map(c => [c.kind, c.cueIndex]), [["raceStart", 3]]);
  const live = { ...r, announcerSchedule };
  const read = viewer();
  read(live, -10, 0);
  assert.equal(read(live, 20, 1).speech, null);
  assert.equal(read(live, 40, 2, { visibleCue: "GO!" }).speech?.cueIndex, 3);
  assert.equal(read(live, 60, 3, { visibleCue: "GO!" }).speech, null);
});

test("짧은 경기의 GO는 공식 종료까지만 재생하고 우승 안내와 겹치지 않는다", () => {
  for (const [endTick, endMs, length] of [[30, 500, 0.5], [53, 884, 0.884], [54, 900, 0.9], [55, 917, 0.9]]) {
    const r = race([], 8, endTick, endMs);
    const announcerSchedule = planned({ endTick, eliminations: [], impactTicks: [] });
    const go = byKind(announcerSchedule, "raceStart");
    assert.deepEqual(go.map(cue => [cue.cueIndex, cue.duration]), [[3, length]]);
    const result = planResult(announcerSchedule, { raceEndsAt: endMs, winnerRacerId: entries[0].racerId });
    checkIntervals(result);
    assert.equal(byKind(result, "winner")[0].at, endMs);
    const read = viewer();
    const live = { ...r, announcerSchedule };
    read(live, -5, 0);
    assert.equal(read(live, 0, 0, { visibleCue: "GO!" }).speech?.parts[0].duration, length);
  }
});

test("공개 확인 중 3을 한 번만 읽고 정각 확인·지연·취소를 구분한다", () => {
  const opening = planBetting({ ...schedule, opensAt: -64_000, bettingEndsAt: -4000 });
  const plan = planRace(opening, { ...publication, fixedStart: true, publishedAt: -2000 });
  checkIntervals(plan);
  const pending = { ...locked, bettingEndsAt: iso(-4000), announcerSchedule: { ...plan, cues: plan.cues.slice(0, 3) } };
  const confirmed = { ...race(), status: "LOCKED", sequence: 3, bettingEndsAt: iso(-4000),
    announcerSchedule: plan } satisfies RaceSnapshot;
  for (const receivedAt of [-2500, -2000, -1999]) {
    const read = viewer();
    read(pending, -4000);
    const three = read(pending, -3000).speech!;
    assert.equal(three.cueIndex, 0);
    assert.equal(read(pending, -2950).speech, null);
    const extension = read(confirmed, receivedAt, undefined, { playing: three, visibleCue: null });
    assert.equal(extension.speech, null);
    if (receivedAt === -2500) {
      assert.equal(extension.stop, false);
      assert.equal(read(confirmed, -2000).speech?.cueIndex, 1);
    } else if (receivedAt === -2000) {
      assert.equal(read(confirmed, receivedAt).speech?.cueIndex, 1);
    }
    assert.equal(read(confirmed, -1900, undefined, { visibleCue: null }).speech, null);
    assert.equal(read(confirmed, -1000).speech?.cueIndex, 2);
    assert.equal(read(confirmed, 0, 0, { visibleCue: "GO!" }).speech?.cueIndex, 3);
  }
  const waiting = viewer();
  waiting(pending, -4000);
  assert.equal(waiting(pending, -3000).speech?.cueIndex, 0);
  for (const now of [-2000, -1000, 0]) assert.equal(waiting(pending, now).speech, null);
  for (const before of [true, false]) {
    const read = viewer();
    read(pending, -4000);
    const playing = before ? undefined : read(pending, -3000).speech!;
    assert.equal(read(cancelled, before ? -3100 : -2900, undefined, { playing }).stop, true);
    assert.equal(read(cancelled, 0).speech, null);
  }
});
