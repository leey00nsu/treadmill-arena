import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import { ArenaAudio } from "../src/features/arena-playback/arena-audio";
import type { RaceSnapshot } from "../src/features/race-lifecycle/snapshot";
import { raceTiming } from "../src/shared/replay/timing";
import { getTrackSettings } from "../src/shared/replay/track";
import { ArenaMixer, arenaSoundDefaults } from "../src/shared/ui/pixel/effect-audio";

const iso = (ms: number) => new Date(ms).toISOString();
const seeds = getBaseRacerSeedRows();
const entries = ["watermelon", "brick", "banana", "egg"].map((racerId, laneIndex) => ({
  ...seeds.find(row => row.id === racerId)!, racerId, propId: racerId, userBetPool: 0, laneIndex,
}));
const waiting = { raceId: null, roundNumber: 0, status: "WAITING", sequence: 6,
  bettingOpen: false, serverTime: iso(-70_000) } satisfies RaceSnapshot;
const betting = { raceId: "r", roundNumber: 1, status: "BETTING", sequence: 1, bettingOpen: true,
  entries, track: getTrackSettings("STANDARD"), totalBetPool: 0,
  serverTime: iso(-65_000), bettingEndsAt: iso(-5000) } satisfies RaceSnapshot;
const locked = { ...betting, status: "LOCKED", sequence: 2, bettingOpen: false } satisfies RaceSnapshot;
const cancelled = { ...locked, status: "CANCELLED", sequence: 5, cancelReason: "PREPARATION_TIMEOUT",
  cancelledAt: iso(-1000), refund: "FULL" } satisfies RaceSnapshot;
const racing = { ...locked, status: "RACING", sequence: 4, raceStartsAt: iso(0), raceEndsAt: iso(70_000),
  replayUrl: "/race", fallsUrl: "/falls", timing: raceTiming(5400),
  eliminations: [300, 3960, 5400].map((tick, i) => ({
    tick, racerId: entries[i].racerId, propId: entries[i].racerId, lastValidProgressMeters: 1,
  })) } satisfies RaceSnapshot;
const scheduled = { ...racing, status: "LOCKED", sequence: 3 } satisfies RaceSnapshot;
const result = { ...racing, status: "RESULT", sequence: 5, winnerRacerId: "egg", winnerPropId: "egg",
  rankings: entries.toReversed().map(({ racerId }, index) => ({
    racerId, propId: racerId, rank: index + 1, eliminatedAtTick: null, eliminatedAtMs: null,
  })) } satisfies RaceSnapshot;

const settle = () => new Promise<void>(resolve => setImmediate(resolve));

class Gain {
  ramps: number[][] = [];
  levels: number[][] = [];
  output?: Gain;
  gain = {
    value: 1,
    cancelScheduledValues() {},
    setValueAtTime: (value: number, at: number) => {
      this.levels.push([value, at]);
      this.gain.value = value;
    },
    linearRampToValueAtTime: (value: number, at: number) => {
      this.ramps.push([value, at]);
      this.gain.value = value;
    },
  };
  connect(output: Gain) { this.output = output; }
  disconnect() {}
}

class Source {
  buffer!: { id: string; duration: number };
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = { value: 0 };
  onended: (() => void) | null = null;
  disconnected = false;
  args: number[] = [];
  stops: (number | undefined)[] = [];
  input?: Gain;
  constructor(private started: Source[], private fail: Set<string>) {}
  connect(input: Gain) { this.input = input; }
  disconnect() { this.disconnected = true; }
  start(...args: number[]) {
    if (this.fail.has(this.buffer.id)) throw new Error("start");
    this.args = args;
    this.started.push(this);
  }
  stop(at?: number) { this.stops.push(at); }
}

function fixture(t: TestContext) {
  const gains: Gain[] = [];
  const starts: Source[] = [];
  const requests: string[] = [];
  const badDecode = new Set<string>();
  const badStart = new Set<string>();
  const delayed = new Map<string, Promise<void>>();
  const context = {
    state: "running", currentTime: 0,
    createGain() {
      const gain = new Gain();
      gains.push(gain);
      return gain;
    },
    createBufferSource: () => new Source(starts, badStart),
    async decodeAudioData(bytes: ArrayBuffer) {
      const id = new TextDecoder().decode(bytes);
      await delayed.get(id);
      if (badDecode.has(id)) throw new Error("decode");
      return { id, duration: id === "gold-cartridge" ? 15.046531 : 60 };
    },
  };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const id = url.split("/").at(-1)!.replace(".mp3", "");
    requests.push(id);
    return new Response(id);
  });
  t.mock.method(Math, "random", () => 0);
  const mixer = new ArenaMixer(context as unknown as AudioContext, new Gain() as unknown as GainNode,
    arenaSoundDefaults(50), {
      getBuffer: id => ({ id } as unknown as AudioBuffer),
      interruptCrowd: () => true,
    });
  const audio = new ArenaAudio();
  t.after(audio.pause);
  function sync(race: RaceSnapshot, now: number) {
    context.currentTime = 100 + now / 1000;
    audio.sync(mixer, race, now);
  }
  function draw(race: RaceSnapshot, now: number, tick?: number, visible?: "go" | "winner" | "hit") {
    context.currentTime = 100 + now / 1000;
    audio.drawn(race, now, {
      sample: tick === undefined ? null : {
        raceId: "r", roundNumber: 1, tick,
        collisions: visible === "hit" ? [{
          tick: Math.floor(tick), strength100: 600, point: { x: 0, y: 0, z: 0 },
          racerId: "egg", target: { kind: "leftRail" },
        }] : [],
        ended: tick >= 5400, complete: tick >= 5400,
        eliminations: racing.eliminations.filter(out => out.tick <= tick),
      },
      view: visible === "winner" ? { mode: "winner", lane: 3 } : { mode: "front" },
      goVisible: visible === "go",
    });
  }
  const golden = () => starts.filter(s => s.buffer.id.startsWith("crowd-golden-"));
  const voices = () => starts.filter(s => s.input === (mixer.inputs.announcer as unknown as Gain));
  const victories = () => starts.filter(s => s.buffer.id === "gold-cartridge");
  const ids = () => voices().map(s => s.buffer.id);
  const loops = () => starts.filter(s => s.loop);
  return {
    audio, mixer, context, sync, draw, golden, requests, voices, ids, loops, victories, duck: gains[0], delayed, badDecode, badStart,
  };
}

test("대기·개시·마감과 지연 후 숫자, 화면 GO, 세 곡 전환 및 60초 이상 반복", async t => {
  const { sync, draw, loops, ids, voices, requests, victories, duck, mixer } = fixture(t);
  sync(waiting, -70_000);
  assert.equal(requests.length, 4);
  await settle();
  sync(betting, -65_000);
  await settle();
  draw(betting, -15_000);
  sync(locked, -5000);
  draw(locked, -4000);
  assert.deepEqual(ids(), ["open-1", "last-1", "start-1"]);
  assert.deepEqual(loops().map(s => s.buffer.id), ["coin-flip-club"]);
  sync(scheduled, -3500);
  for (const now of [-3000, -2000, -1000]) draw(scheduled, now, 0);
  sync(racing, 0);
  assert.equal(loops().length, 1);
  draw(racing, 0, 0);
  assert.equal(voices().length, 6);
  draw(racing, 20, 1.2, "go");
  draw(racing, 50, 3, "go");
  assert.deepEqual(voices().slice(3).map(s => [s.buffer.id, ...s.args]), [
    ["start-2", 97, 0, 0.61], ["start-2", 98, 0.61, 0.68],
    ["start-2", 99, 1.29, 0.72], ["start-2", 100.02, 2.01, 0.9],
  ]);
  draw(racing, 5000, 300);
  draw(racing, 60_000, 3600);
  draw(racing, 60_010, 3601.8);
  sync({ ...racing }, 61_000);
  assert.deepEqual(ids().slice(7), ["normal-watermelon", "out-1", "late-1", "extra-1"]);
  assert.ok(voices().every(source => source.playbackRate.value === 1));
  assert.deepEqual(loops().map(s => [s.buffer.id, s.loopStart, s.loopEnd]), [
    ["coin-flip-club", 0.00644, 60.00644], ["last-one-rolling", 0, 59.7],
  ]);
  assert.deepEqual(loops()[0].stops, [100.3]);
  assert.deepEqual(loops()[0].input?.ramps.at(-1), [0, 100.3]);
  assert.deepEqual(loops()[1].input?.ramps, [[0.7244, 100.3]]);
  await settle();
  assert.ok(requests.includes("gold-cartridge"));
  assert.equal(victories().length, 0);
  sync(result, 70_000);
  assert.equal(victories().length, 1);
  const [song] = victories();
  assert.equal(song.loop, false);
  assert.equal(song.input?.output, mixer.inputs.bgm);
  assert.deepEqual(song.args, [170, 0, 15]);
  assert.deepEqual(song.input?.ramps, [[0.631, 170.3], [0, 185]]);
  assert.deepEqual(song.input?.levels, [[0, 170], [0.631, 184.4]]);
  draw(result, 70_100, 5400);
  assert.equal(voices().length, 11);
  draw(result, 70_500, 5400, "winner");
  draw(result, 70_600, 5400, "winner");
  assert.deepEqual(ids().slice(11), ["intro-1", "win-egg", "end-1"]);
  assert.deepEqual(voices().slice(11).map(s => s.args[0]), [170.5, 172.22, 173.095]);
  assert.equal(duck.gain.value, 0.46);
  mixer.setLevel("bgm", 28);
  sync({ ...result }, 70_700);
  voices().at(-1)!.onended!();
  assert.equal(duck.gain.value, 1);
  assert.equal(mixer.inputs.bgm.gain.value, 0.28);
  assert.equal(victories().length, 1);
  assert.deepEqual(loops().map(s => s.buffer.id), ["coin-flip-club", "last-one-rolling"]);
  assert.deepEqual(loops()[1].stops, [170.3]);
});

test("우승 이름만 디코딩 실패해도 조합 전체와 감쇠를 생략한다", async t => {
  const { sync, draw, badDecode, requests, ids, duck, loops, victories } = fixture(t);
  badDecode.add("win-egg");
  sync(racing, 69_000);
  await settle();
  draw(racing, 69_100, 5238);
  sync(result, 70_000);
  await settle();
  assert.ok(["intro-1", "win-egg", "end-1"].every(id => requests.includes(id)));
  draw(result, 70_500, 5400, "winner");
  assert.deepEqual(ids(), []);
  assert.deepEqual(duck.ramps, []);
  assert.deepEqual(loops().map(source => source.buffer.id), ["last-one-rolling"]);
  assert.equal(victories().length, 1);
});

test("발화 중 바꾼 채널 값을 유지하고 취소 시 예약을 모두 해제한다. 과거 종료는 새 감쇠를 풀지 않는다", async t => {
  const { sync, draw, ids, mixer, voices, duck, loops } = fixture(t);
  sync(racing, 1000);
  await settle();
  draw(racing, 1100, 66);
  draw(racing, 5000, 300);
  const previousEnd = voices().at(-1)!.onended!;
  assert.deepEqual(ids(), ["normal-watermelon", "out-1", "late-1"]);
  mixer.setLevel("bgm", 23);
  mixer.setLevel("crowd", 76);
  sync(racing, 5100);
  assert.equal(duck.gain.value, 0.46);
  sync(cancelled, 5300);
  assert.ok(voices().every(source => source.disconnected && source.stops.length === 1));
  assert.equal(duck.gain.value, 1);
  assert.deepEqual([mixer.inputs.bgm.gain.value, mixer.inputs.crowd.gain.value], [0.23, 0.76]);
  assert.deepEqual(loops().map(s => s.buffer.id), ["last-one-rolling", "coin-flip-club"]);
  const next = { ...betting, raceId: "next", roundNumber: 2, bettingEndsAt: iso(70_000) };
  sync(next, 10_000);
  assert.equal(ids().at(-1), "open-1");
  const current = voices().at(-1)!;
  previousEnd();
  assert.equal(current.disconnected, false);
  assert.equal(duck.gain.value, 0.46);
  current.onended!();
  assert.equal(duck.gain.value, 1);
  assert.equal(loops().length, 2);
});

test("늦은 버퍼가 출발을 재생하거나 숨김·복귀 뒤의 현재 곡을 바꾸지 않는다", async t => {
  const { sync, draw, audio, delayed, loops, ids, victories } = fixture(t);
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  for (const id of ["coin-flip-club", "start-3", "start-4"]) delayed.set(id, pending);
  sync(scheduled, -2000);
  await settle();
  draw(scheduled, -500, 0);
  draw(scheduled, 0, 0, "go");
  assert.deepEqual(ids(), []);
  assert.deepEqual(loops().map(s => s.buffer.id), ["last-one-rolling"]);
  audio.pause();
  assert.ok(loops()[0].disconnected);
  sync(racing, 4900);
  draw(racing, 5100, 306);
  finish();
  await settle();
  draw(racing, 5200, 312);
  assert.deepEqual(ids(), []);
  assert.deepEqual(loops().map(s => s.buffer.id), ["last-one-rolling", "last-one-rolling"]);
  audio.pause();
  sync(result, 71_000);
  draw(result, 71_100, 5400, "winner");
  assert.deepEqual(ids(), []);
  assert.deepEqual(victories().map(s => s.args), [[171, 1, 14]]);
});

test("음성 0, BGM 0, 전체 무음과 재활성화는 이전 발화나 중복 곡을 남기지 않는다", async t => {
  const { sync, draw, mixer, audio, loops, voices, ids, duck } = fixture(t);
  sync(racing, 1000);
  await settle();
  draw(racing, 1100, 66);
  draw(racing, 5000, 300);
  mixer.setLevel("announcer", 0);
  sync(racing, 5100);
  assert.ok(voices().every(source => source.disconnected));
  assert.equal(duck.gain.value, 1);
  assert.equal(loops()[0].disconnected, false);
  draw(racing, 60_010, 3601.8);
  mixer.setLevel("announcer", 90);
  mixer.setLevel("bgm", 0);
  sync(racing, 60_100);
  draw(racing, 60_100, 3618);
  assert.ok(loops()[0].disconnected);
  draw(racing, 62_000, 3960);
  assert.deepEqual(ids(), ["normal-watermelon", "out-1", "late-1", "late-2"]);
  assert.equal(voices().at(-1)!.playbackRate.value, 1);
  assert.equal(loops().length, 1);
  audio.sync(undefined, racing, 62_100);
  assert.equal(duck.gain.value, 1);
  assert.ok(voices().every(source => source.disconnected));
  mixer.setLevel("bgm", 35);
  sync(racing, 62_200);
  draw(racing, 62_200, 3996);
  assert.equal(loops().length, 2);
  assert.equal(voices().length, 4);
});

test("경주곡 오류와 중간 소스 시작 실패를 격리하고 다음 발화에서 복구한다", async t => {
  const { sync, draw, badDecode, badStart, ids, voices, duck, loops } = fixture(t);
  badDecode.add("last-one-rolling");
  badStart.add("out-1");
  sync(racing, 1000);
  await settle();
  draw(racing, 1100, 66);
  draw(racing, 5000, 300);
  assert.deepEqual(ids(), ["normal-watermelon"]);
  assert.ok(voices()[0].disconnected);
  assert.deepEqual(duck.ramps, []);
  assert.equal(loops().length, 0);
  draw(racing, 60_010, 3601.8);
  assert.equal(ids().at(-1), "extra-1");
  assert.equal(duck.gain.value, 0.46);
  voices().at(-1)!.onended!();
  assert.equal(duck.gain.value, 1);
});

test("최고 충격은 첫 성공부터 8초 간격으로만 중계하고 그 사이 탈락과 세 명 안내는 유지한다", async t => {
  const { sync, draw, badStart, ids, voices } = fixture(t);
  sync(racing, 0);
  await settle();
  draw(racing, 0, 0);
  badStart.add("hit-1");
  draw(racing, 1000, 60, "hit");
  badStart.clear();
  draw(racing, 2000, 120, "hit");
  assert.deepEqual(ids(), ["hit-1"]);
  draw(racing, 5000, 300);
  draw(racing, 9000, 540, "hit");
  draw(racing, 9999, 599.94, "hit");
  assert.deepEqual(ids(), ["hit-1", "normal-watermelon", "out-1", "late-1"]);
  draw(racing, 10_000, 600, "hit");
  draw(racing, 13_000, 780, "hit");
  draw(racing, 16_000, 960, "hit");
  draw(racing, 18_000, 1080);
  draw(racing, 18_010, 1080.6);
  assert.deepEqual(voices().filter(s => s.buffer.id.startsWith("hit-")).map(s => [s.buffer.id, s.args[0]]),
    [["hit-1", 102], ["hit-2", 110]]);
});

test("3D 재시도 첫 표본까지의 탈락은 생략하고 이후 장면만 읽는다", async t => {
  const { audio, sync, draw, ids, loops } = fixture(t);
  sync(racing, 4000);
  await settle();
  draw(racing, 4000, 240);
  audio.sceneFailed();
  sync(racing, 15_000);
  draw(racing, 20_017, 1201);
  assert.deepEqual(ids(), []);
  assert.equal(loops().length, 1);
  draw(racing, 60_000, 3600);
  draw(racing, 60_010, 3601.8);
  assert.ok(ids().some(id => id.startsWith("extra-")));
});

test("아나운서 0%에서도 공식 우승곡을 한 번만 재생하고 자연 종료 뒤에는 복귀해도 반복하지 않는다", async t => {
  const { sync, draw, mixer, audio, victories, duck, ids, loops } = fixture(t);
  mixer.setLevel("announcer", 0);
  sync(racing, 69_000);
  await settle();
  draw(racing, 69_000, 5220);
  sync(result, 70_000);
  sync({ ...result }, 70_500);
  draw(result, 71_000, 5400, "winner");
  assert.deepEqual(victories().map(song => song.args), [[170, 0, 15]]);
  assert.deepEqual(ids(), []);
  assert.deepEqual(duck.ramps, []);
  victories()[0].onended!();
  sync({ ...result }, 84_990);
  audio.pause();
  sync(result, 84_995);
  assert.equal(victories().length, 1);
  sync({ ...betting, raceId: "next", roundNumber: 2 }, 85_000);
  assert.deepEqual(loops().map(s => s.buffer.id), ["last-one-rolling", "coin-flip-club"]);
});

test("결과 5초에 입장하고 BGM 0%, 전체 무음과 숨김에서 복귀하면 남은 구간만 들린다", async t => {
  const { sync, mixer, audio, victories, ids } = fixture(t);
  sync(result, 75_000);
  await settle();
  const first = victories()[0];
  assert.deepEqual(first.args, [175, 5, 10]);
  const stale = first.onended!;
  mixer.setLevel("bgm", 0);
  sync(result, 75_500);
  assert.ok(first.disconnected);
  mixer.setLevel("bgm", 55);
  sync(result, 76_000);
  stale();
  assert.deepEqual(victories()[1].args, [176, 6, 9]);
  assert.equal(victories()[1].disconnected, false);
  audio.sync(undefined, result, 76_500);
  assert.ok(victories()[1].disconnected);
  sync(result, 78_000);
  assert.deepEqual(victories()[2].args, [178, 8, 7]);
  audio.pause();
  sync(result, 84_750);
  const tail = victories()[3];
  assert.deepEqual(tail.args, [184.75, 14.75, 0.25]);
  assert.ok(tail.input!.ramps[0][0] > 0 && tail.input!.ramps[0][0] <= 0.631 * 0.25 / 0.6);
  assert.deepEqual(tail.input!.ramps.at(-1), [0, 185]);
  audio.pause();
  sync(result, 85_000);
  await settle();
  assert.equal(victories().length, 4);
  assert.deepEqual(ids(), []);
});

for (const delay of [2, 10]) {
  test(`결과 5초에 입장하고 디코딩이 ${delay}초 늦으면 완료 시점의 결과 시각을 따른다`, async t => {
    const { sync, delayed, context, victories, loops } = fixture(t);
    let finish!: () => void;
    delayed.set("gold-cartridge", new Promise<void>(resolve => { finish = resolve; }));
    sync(result, 75_000);
    await settle();
    assert.equal(victories().length, 0);
    context.currentTime += delay;
    finish();
    await settle();
    assert.deepEqual(victories().map(s => s.args), delay === 2 ? [[177, 7, 8]] : []);
    assert.equal(loops().length, 0);
  });
}

test("취소·승자 없음·출전 명단이나 순위와 불일치한 우승자는 대기곡을 유지한다", async t => {
  const { sync, victories, loops } = fixture(t);
  sync(locked, -5000);
  await settle();
  sync(cancelled, -1000);
  sync({ ...result, winnerRacerId: "" }, 70_000);
  sync({ ...result, winnerRacerId: "brick" }, 70_100);
  sync({ ...result, entries: entries.slice(0, 3) }, 70_200);
  await settle();
  assert.equal(victories().length, 0);
  assert.deepEqual(loops().map(s => s.buffer.id), ["coin-flip-club"]);
});

test("승리곡 준비 중 취소한 뒤의 늦은 디코딩과 다음 라운드의 과거 종료 콜백을 무시한다", async t => {
  const { sync, delayed, victories, loops } = fixture(t);
  let finish!: () => void;
  delayed.set("gold-cartridge", new Promise<void>(resolve => { finish = resolve; }));
  sync(result, 70_000);
  await settle();
  sync(cancelled, 71_000);
  finish();
  await settle();
  assert.equal(victories().length, 0);
  const next = { ...result, raceId: "next", roundNumber: 2, raceEndsAt: iso(150_000) };
  sync(next, 150_000);
  const stale = victories()[0].onended!;
  sync({ ...betting, raceId: "third", roundNumber: 3 }, 164_000);
  assert.deepEqual(victories()[0].stops, [264.3]);
  stale();
  assert.deepEqual(loops().map(s => s.buffer.id), ["coin-flip-club", "coin-flip-club"]);
  assert.equal(loops()[1].disconnected, false);
});

test("승리곡 디코딩 실패에도 우승 중계와 다음 대기곡은 정상이다", async t => {
  const { sync, draw, badDecode, victories, ids, loops } = fixture(t);
  badDecode.add("gold-cartridge");
  sync(racing, 69_000);
  await settle();
  sync(result, 70_000);
  await settle();
  draw(result, 70_500, 5400, "winner");
  assert.deepEqual(ids(), ["intro-1", "win-egg", "end-1"]);
  assert.equal(victories().length, 0);
  sync(waiting, 85_000);
  assert.deepEqual(loops().map(s => s.buffer.id), ["coin-flip-club"]);
});

test("황금 응원은 표시 시작에 관중 채널 한 번만 쓰고 중단·무음·다음 경기에는 즉시 멈춘다", t => {
  const { audio, sync, mixer, golden } = fixture(t);
  audio.goldenCrowd(["muted"], ["muted"]);
  sync(racing, 0);
  mixer.setLevel("crowd", 0);
  audio.goldenCrowd(["zero"], ["zero"]);
  mixer.setLevel("crowd", 50);
  audio.goldenCrowd([], ["zero"]);
  assert.equal(golden().length, 0);
  audio.goldenCrowd(["a", "b"], ["a", "b"]);
  audio.goldenCrowd(["c"], ["a", "c"]);
  assert.equal(golden().length, 1);
  assert.equal(golden()[0].input?.output, mixer.inputs.crowd);
  assert.equal(golden()[0].loop, false);
  sync(result, 70_000);
  assert.deepEqual(golden()[0].stops, []);
  audio.goldenCrowd([], ["c"]);
  assert.deepEqual(golden()[0].stops, [undefined]);
  audio.goldenCrowd(["d"], ["d"]);
  mixer.setLevel("crowd", 0);
  assert.deepEqual(golden()[1].stops, [undefined]);
  mixer.setLevel("crowd", 50);
  audio.goldenCrowd(["e"], ["e"]);
  sync({ ...betting, raceId: "next", roundNumber: 2 }, 71_000);
  assert.deepEqual(golden()[2].stops, [undefined]);
  audio.goldenCrowd(["f"], ["f"]);
  audio.pause();
  assert.deepEqual(golden()[3].stops, [undefined]);
});

test("황금 음원 시작 실패는 직전 성공을 바꾸지 않고 다음 표시부터 다시 선택한다", t => {
  const { audio, sync, golden, badStart } = fixture(t);
  sync(racing, 0);
  audio.goldenCrowd(["a"], ["a"]);
  golden()[0].onended!();
  badStart.add("crowd-golden-airhorn");
  audio.goldenCrowd(["b"], ["b"]);
  badStart.clear();
  audio.goldenCrowd([], ["b"]);
  assert.equal(golden().length, 1);
  audio.goldenCrowd(["c"], ["c"]);
  assert.deepEqual(golden().map(s => s.buffer.id), ["crowd-golden-fanfare", "crowd-golden-airhorn"]);
});
