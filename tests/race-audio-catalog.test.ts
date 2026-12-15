import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";
import {
  announcerGaps, announcerLines, arenaBgm, countdownSegments, racerCalls,
} from "../src/features/arena-playback/audio-catalog";

type Asset = { id: string; url: string; duration: number };

// Reference hashes come from the approved source MP3s, sorted by key. Include
// decoded frame counts and tag-free bytes so a swapped file or stale timing fails.
function fingerprint(folder: string, clips: Asset[]) {
  const hash = createHash("sha256");
  for (const { id, url, duration } of clips.toSorted((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    assert.equal(url, `/pixel/audio/${folder}/${id}.mp3`);
    hash.update(`${id}:${Math.round(duration * 44100)}:`);
    hash.update(readFileSync("public" + url));
  }
  return hash.digest("hex");
}

function checkFiles(folder: string, clips: Asset[]) {
  const expected = clips.map(clip => clip.id + ".mp3").sort();
  assert.deepEqual(readdirSync("public/pixel/audio/" + folder).sort(), expected);
}

const names = [...racerCalls.values()].flatMap(pair => [pair.normal, pair.win]);
const lines = Object.values(announcerLines).flat();

test("기본 레이서 ID마다 원본의 일반 호명과 우승 호명을 한 쌍으로 제공한다", () => {
  assert.equal(racerCalls.size, 12);
  assert.equal(names.length, 24);
  for (const { id, name } of getBaseRacerSeedRows()) {
    const pair = racerCalls.get(id);
    assert.ok(pair, id);
    assert.equal(pair.normal.id, "normal-" + id);
    assert.equal(pair.normal.text, name + "!");
    assert.equal(pair.win.id, "win-" + id);
    assert.equal(pair.win.text, name + "!!");
  }
  assert.equal(racerCalls.get("unknown"), undefined);
  assert.equal(fingerprint("announcer", names), "b8a5774888bd811383d14a6a41bd4211c7e666a0935a692970a404b00fefa04f");
});

test("상황 49개를 용도별로 구분하고 호명과 함께 승인된 73개만 배포한다", () => {
  const roles = Object.entries(announcerLines).map(([role, clips]) => [role, clips.map(c => c.id)]);
  assert.deepEqual(Object.fromEntries(roles), {
    bettingOpen: ["open-1", "open-2", "open-3", "open-4"],
    tenSecondsLeft: ["last-1", "last-2", "last-3"],
    bettingClosed: ["start-1"],
    countdown: ["start-2"],
    raceStart: ["start-3", "start-4"],
    impact: ["hit-1", "hit-2", "hit-3", "hit-4"],
    elimination: ["out-1", "out-2", "out-3", "out-4", "out-5", "out-6", "out-7", "out-8"],
    doubleElimination: ["multi-1"],
    multiElimination: ["multi-2", "multi-3", "multi-4", "multi-5"],
    finalThree: ["late-1"],
    finalTwo: ["late-2"],
    atmosphere: ["late-3", "late-4", "late-5"],
    acceleration: ["late-6"],
    overtime: ["extra-1", "extra-2", "extra-3"],
    allOut: ["all-out-1", "all-out-2"],
    refund: ["refund-1", "refund-2"],
    winnerIntro: ["intro-1", "intro-2", "intro-3", "intro-4"],
    winnerEnd: ["end-1", "end-2", "end-3", "end-4"],
  });
  assert.equal(lines.length, 49);
  const added = [...announcerLines.allOut, ...announcerLines.refund];
  assert.deepEqual(added.map(clip => clip.text), [
    "어어어?! 다 떨어졌어요!!", "아니, 아무도 안 남았어요!!",
    "이번 경기는 무효! 포인트 돌려드릴게요!", "다행이죠? 베팅 포인트 전액 반환!",
  ]);
  assert.equal(fingerprint("announcer", added), "aadafb5e2c01c9f84ca87e18603ed1ecc3f9bab399f4ef53ecceee6817ff72dc");
  checkFiles("announcer", [...names, ...lines]);
  const replacements = new Set([
    "open-3", "last-3", "start-2", "start-3", "start-4", "hit-1", "hit-2", "hit-4",
    "out-1", "out-3", "out-5", "out-7", "out-8", "multi-1", "multi-2", "multi-3", "multi-5",
    "late-1", "late-3", "late-4", "late-5", "late-6", "extra-1", "extra-2", "end-1", "end-2", "end-3", "end-4",
  ]);
  const updated = lines.filter(line => replacements.has(line.id));
  const retained = lines.filter(line => !replacements.has(line.id) && !added.includes(line));
  assert.equal(updated.length, 28);
  assert.equal(retained.length + names.length, 41);
  assert.equal(updated.find(line => line.id === "out-5")?.text, "아쉽게 탈락!");
  assert.equal(fingerprint("announcer", updated), "e75a3f1e3899ef6b0d73bac2727ab1b3f9dd7fbcb1f987f3617b1200b7d5dce5");
  assert.equal(fingerprint("announcer", retained), "3a9c5a87c386585acb09672b4a25fcdb5c3fefb82f814fcaa809dc7e35335335");
});

test("출발 구호를 무음 경계에서 네 구간으로 분리하고 조합 간격을 유지한다", () => {
  assert.deepEqual(announcerGaps, { afterIntro: 0.18, afterName: 0.055 });
  assert.deepEqual(countdownSegments.map(s => s.cue), ["three", "two", "one", "go"]);
  const boundaries = [0, 0.61, 1.29, 2.01, 2.91];
  countdownSegments.forEach(({ offset, duration }, i) => {
    assert.equal(offset, boundaries[i]);
    assert.ok(Math.abs(offset + duration - boundaries[i + 1]) < 1e-6);
  });
  assert.equal(announcerLines.countdown[0].duration, boundaries[4]);
});

test("선정한 세 곡의 보정값을 유지하고 대기·경주에만 반복 구간을 둔다", () => {
  const tracks = Object.values(arenaBgm);
  checkFiles("bgm", tracks);
  assert.deepEqual(Object.keys(arenaBgm).sort(), ["racing", "victory", "waiting"]);
  const { waiting, racing, victory } = arenaBgm;
  assert.deepEqual([waiting.id, waiting.title, waiting.gain], ["coin-flip-club", "Coin Flip Club", 0.6531]);
  assert.deepEqual([racing.id, racing.title, racing.gain], ["last-one-rolling", "Last One Rolling", 0.7244]);
  assert.deepEqual([waiting.loopStart, waiting.loopEnd], [0.00644, 60.00644]);
  assert.deepEqual([racing.loopStart, racing.loopEnd], [0, 59.7]);
  assert.deepEqual([victory.id, victory.title, victory.gain], ["gold-cartridge", "Gold Cartridge", 0.631]);
  assert.ok(!("loopStart" in victory));
  for (const track of [waiting, racing]) assert.ok(track.loopEnd <= track.duration);
  assert.equal(fingerprint("bgm", tracks), "7e1c7f599a77151699a49a89eb33b1c56b5ac02f0bb0c2906e167292b6b53b99");
});
