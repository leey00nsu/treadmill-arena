import assert from "node:assert/strict";
import { test } from "node:test";
import {
  achievements, achievementById, rewardById, visibleAchievements,
  type AchievementCategory,
} from "../src/entities/achievements/catalog.server";
import {
  advanceAchievements, initialAchievementProgress, type AchievementActivity, type AchievementContext,
  type ReactionResult, type SettledPrediction,
} from "../src/entities/achievements/rules.server";
import { publicCatalog, unreleasedRewards } from "../src/entities/collection/catalog";
import type { Grade } from "../src/entities/collection/types";
import { getBaseRacerSeedRows } from "../src/entities/racer/base-racers";

const clubs = [
  ["watermelon", "수박", "melon", "황금 수박", "수박 협회장"],
  ["cola-can", "콜라 캔", "cola", "폭발하는 콜라 캔", "탄산 중독자"],
  ["rubber-duck", "러버덕", "duck", "제독 러버덕", "오리 대장"],
  ["brick", "벽돌", "brick", "성벽 기사", "철벽 수비수"],
  ["banana", "바나나", "banana", "바나나 킹", "바나나 원숭이"],
  ["egg", "달걀", "egg", "갓 깬 병아리", "무정란의 기적"],
  ["smartphone", "스마트폰", "phone", "깨진 스마트폰", "배터리 1%"],
  ["toy-car", "미니카", "car", "불꽃 미니카", "무면허 레이서"],
  ["tennis-ball", "테니스공", "tennis", "왕관 테니스공", "코트의 황제"],
  ["milk-carton", "우유팩", "milk", "픽셀 젖소", "칼슘 과다"],
  ["instant-noodle-cup", "컵라면", "noodle", "김이 나는 컵라면", "면발의 신"],
  ["blue-duct-tape", "청테이프", "tape", "테이프 미라", "접착의 달인"],
] as const;

// Independent expectations in release order. Avatar grades can differ from their achievements.
type Expected = [string, string, Grade, number, string?, string?, Grade?];
const expected: Record<AchievementCategory, Expected[]> = {
  prediction: [
    ["intuition", "감 좋은데?", "common", 1],
    ["win-collector", "승리 수집가", "rare", 30],
    ["prophet", "예언자", "epic", 5],
    ["burning-dice", "불타는 주사위", "epic", 7, "burning-dice"],
    ["future", "미래에서 온 자", "legendary", 10],
    ["golden-dice", "황금 주사위", "legendary", 15, "golden-dice"],
    ["underdog", "역배의 신", "epic", 1],
    ["all-in", "올인의 화신", "epic", 1],
    ["completionist", "도감 완성", "legendary", 12],
    ["penny", "동전 한 닢", "common", 1],
    ["break-even", "본전 사수", "common", 1],
    ["runner-up", "만년 2등", "rare", 10],
    ["silver", "은메달 수집가", "epic", 3],
    ["ranks", "순위 수집가", "rare", 8],
    ["stairs", "계단식 투자자", "legendary", 4],
  ],
  fandom: clubs.flatMap(([, name, key, avatar, master]): Expected[] => [
    [key + "-fan", name + " 팬", "common", 10],
    [key + "-regular", name + " 단골", "epic", 10, key + "-regular", avatar],
    [key + "-chair", master, "legendary", 30],
  ]),
  track: [
    ["speed", "스피드광", "rare", 5], ["climber", "등산 전문가", "rare", 5],
    ["ice", "빙판의 지배자", "rare", 5], ["brawl", "난투극 전문가", "rare", 5],
    ["classic", "정석의 달인", "rare", 5], ["terrain", "모든 지형 정복", "epic", 5],
    ["overtime", "오버타임", "rare", 1], ["survivor", "질긴 생명력", "epic", 10],
    ["bulldozer", "불도저", "epic", 1], ["newton-limit", "뉴턴도 놀랐다", "legendary", 1],
  ],
  misfortune: [
    ["indicator", "인간 지표", "rare", 5],
    ["broken-wallet", "부서진 지갑", "epic", 7, "broken-wallet", "부서진 지갑", "rare"],
    ["life-jacket", "구명조끼", "rare", 5, "life-jacket", "구명조끼"],
    ["bankruptcy", "파산 전문가", "epic", 10], ["phoenix", "불사조", "epic", 100],
    ["pixel-phoenix", "픽셀 불사조", "legendary", 250, "phoenix", "픽셀 불사조", "epic"],
    ["one-second", "1초 컷", "rare", 1], ["fifth", "과학입니다", "rare", 10],
    ["loyal", "그래도 사랑해", "epic", 1], ["traitor", "배신자", "epic", 1],
  ],
  audience: [
    ["first-cheer", "첫 함성", "common", 1], ["first-boo", "야유 입문", "common", 1],
    ["mood-maker", "분위기 메이커", "rare", 10], ["big-voice", "목청 대장", "rare", 50],
    ["cheer-captain", "응원단장", "epic", 500],
    ["megaphone", "확성기 로봇", "legendary", 1000, "megaphone", "확성기 로봇", "epic"],
    ["loudspeaker", "인간 확성기", "rare", 10], ["cheer-power", "응원의 힘", "rare", 10],
    ["curse", "저주의 힘", "epic", 10], ["backfire", "역효과", "rare", 1],
    ["together", "끝까지 함께", "epic", 1], ["regular", "관중석 터줏대감", "epic", 100],
    ["golden-voice", "황금 목소리", "epic", 10], ["broadcaster", "방송국 사장", "epic", 10],
  ],
  attendance: [
    ["newcomer", "신입 관전자", "common", 1], ["weekly", "단골손님", "common", 7],
    ["attendance", "개근왕", "epic", 30], ["hundred-days", "백일의 기적", "epic", 100],
    ["view-rookie", "관전 입문", "common", 10], ["resident", "경기장 주민", "rare", 100],
    ["ghost", "유령 관전자", "epic", 500, "ghost"], ["witness", "산증인", "epic", 1000],
  ],
  collection: [
    ["shopper", "첫 쇼핑", "common", 1], ["collector", "수집가", "rare", 10],
    ["fashionista", "패셔니스타", "rare", 10], ["vip-customer", "VIP 고객", "rare", 1],
    ["full-set", "풀세트", "rare", 1], ["saver", "저축왕", "rare", 100],
    ["bank", "걸어 다니는 은행", "legendary", 1000],
    ["golden-pig", "황금 돼지", "legendary", 2000, "golden-pig"],
    ["arcade", "오락실 주인", "legendary", 50, "arcade", "아케이드 머신"],
  ],
  hidden: [
    ["egg-rock", "계란으로 바위치기", "epic", 1], ["sliding", "미끄러지는 게 특기", "rare", 1],
    ["swimmer", "오리는 물을 좋아해", "rare", 1], ["heavy", "무거운 건 못 참지", "rare", 1],
    ["speeding", "과속 단속", "rare", 1], ["waterproof", "방수 불가", "rare", 1],
    ["noodle-time", "3분은 너무 길어", "rare", 1], ["rolling", "데굴데굴", "epic", 1],
    ["taste", "취향 확실", "epic", 1], ["secret", "비밀 수집가", "legendary", 5, "rainbow-duck", "무지개 러버덕"],
    ["empty-track", "아무도 없었다", "epic", 1, undefined, "유일한 목격자"],
    ["close-call", "구사일생", "legendary", 1, "winged-ghost", "천사 유령"],
    ["divine-aid", "하늘이 도왔다", "legendary", 1, undefined, "신의 가호"],
  ],
};

test("115 goals in 8 groups, 92 titles and 23 avatars with permanent unique IDs", () => {
  assert.equal(achievements.length, 115);
  assert.equal(achievementById.size, 115);
  assert.deepEqual(getBaseRacerSeedRows().map(r => [r.id, r.name]).sort(), clubs.map(([id, name]) => [id, name]).sort());
  for (const [category, rows] of Object.entries(expected)) {
    const group = achievements.filter(a => a.category === category);
    assert.deepEqual(group.map(a => a.id), rows.map(([id]) => id));
    for (const [id, name, grade, target, avatarKey, rewardName, avatarGrade] of rows) {
      const a = achievementById.get(id)!;
      assert.deepEqual([a.name, a.grade, a.target], [name, grade, target]);
      assert.ok(a.condition.length > 0);
      const gift = avatarKey
        ? ["avatar-" + avatarKey, "avatar", rewardName ?? name, avatarGrade ?? grade]
        : ["title-" + id, "title", rewardName ?? name, grade];
      assert.deepEqual(a.rewards.map(r => [r.id, r.kind, r.name, r.grade]), [gift]);
      assert.equal(a.rewards[0].condition, a.condition);
    }
  }
  const rewards = achievements.flatMap(a => a.rewards);
  assert.equal(rewards.length, 115);
  assert.equal(rewardById.size, 115);
  assert.equal(rewards.filter(r => r.kind === "avatar").length, 23);
  assert.equal(rewards.filter(r => r.kind === "title").length, 92);
  assert.ok(rewards.every(r => r.source === "achievement" && !("price" in r)));
});

test("19 existing preview IDs and grades remain intact, unreleased and locked items stay private", () => {
  const previews = publicCatalog.filter(i => i.source === "achievement");
  assert.equal(previews.length, 102);
  for (const id of [
    "avatar-life-jacket", "avatar-burning-dice", "avatar-broken-wallet", "title-intuition",
    "title-prophet", "title-future", "title-underdog", "title-all-in", "title-indicator", "title-bankruptcy",
    "title-phoenix", "title-melon-fan", "title-melon-chair", "title-cheer-captain", "title-mood-maker",
    "title-attendance", "title-collector", "title-completionist", "title-fashionista",
  ]) assert.ok(previews.some(item => item.id === id), id);
  for (const item of previews) {
    const r = rewardById.get(item.id)!;
    assert.deepEqual([r.grade, r.kind, r.name], [item.grade, item.kind, item.name]);
  }
  assert.equal(unreleasedRewards.length, 2);
  for (const item of [...unreleasedRewards, ...publicCatalog.filter(i => i.source !== "achievement")]) {
    assert.ok(!rewardById.has(item.id));
  }
  const visible = visibleAchievements(new Set());
  assert.equal(visible.length, 115);
  assert.deepEqual(visible.filter(a => a.category === "hidden"), Array(13).fill({ category: "hidden", locked: true }));
  const unlocked = visibleAchievements(new Set(["sliding"])).filter(a => a.category === "hidden" && "id" in a);
  assert.deepEqual(unlocked, [achievementById.get("sliding")]);
  const publicData = JSON.stringify([publicCatalog, visible]);
  for (const a of achievements.filter(a => a.category === "hidden")) {
    for (const clue of [a.id, a.name, a.condition, ...a.rewards.flatMap(r => [r.name, r.id])]) {
      assert.ok(!publicData.includes(JSON.stringify(clue)), clue);
    }
  }
});

const free = publicCatalog.filter(i => i.source === "free");
function account(owned: AchievementContext["owned"] = free, completed: string[] = []) {
  let state = initialAchievementProgress();
  const inventory = [...owned];
  const earned = new Set(completed);
  let seq = 0;
  function send(event: AchievementActivity, count = 1) {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const context = { sequence: String(++seq), completed: [...earned], owned: inventory };
      const { progress, unlocked } = advanceAchievements(state, event, context);
      state = progress;
      for (const a of unlocked) {
        assert.ok(!earned.has(a.id), "duplicate " + a.id);
        earned.add(a.id);
        ids.push(a.id);
        inventory.push(...a.rewards);
      }
    }
    return ids;
  }
  return {
    send, value: (id: string) => state.values[id] ?? 0,
    boundary(id: string, event: AchievementActivity) {
      assert.ok(!earned.has(id), "early " + id);
      assert.ok(send(event).includes(id), "missing " + id);
    },
    missing(...ids: string[]) {
      for (const id of ids) assert.ok(!earned.has(id), "early " + id);
    },
  };
}

function bet(rank: number, racer = "watermelon", options: Partial<SettledPrediction> = {}): SettledPrediction {
  return {
    type: "settlement", track: "STANDARD", endTick: 900, overtimePlaybackRate: 2, amount: 5, receipts: [{ allIn: false, amount: 5 }],
    balanceAfter: 20, hasPendingBet: false, firstEquipment: null, entryId: "pick",
    entries: [
      { id: "other", racerId: racer === "brick" ? "egg" : "brick", finalRank: rank === 1 ? 2 : 1,
        eliminatedAtTick: null, strongCollisions: 12, userBetPool: 0 },
      { id: "pick", racerId: racer, finalRank: rank, eliminatedAtTick: null, strongCollisions: null, userBetPool: 5 },
    ],
    ...options,
  };
}

test("one sequence applies once, preserving input, progress and a single title at the fifth win", () => {
  const original = initialAchievementProgress();
  let progress = original;
  for (let i = 1; i <= 5; i++) {
    const ctx = { sequence: String(BigInt("9007199254740992") + BigInt(i)), completed: i > 1 ? ["intuition"] : [], owned: free };
    const result = advanceAchievements(progress, bet(3), ctx);
    assert.deepEqual(result.unlocked.map(a => a.id), i === 1 ? ["intuition"] : i === 5 ? ["prophet"] : []);
    if (i === 5) assert.deepEqual(result.unlocked[0].rewards.map(r => r.id), ["title-prophet"]);
    progress = result.progress;
    assert.deepEqual(advanceAchievements(progress, bet(3), ctx), { progress, unlocked: [] });
    assert.deepEqual(advanceAchievements(progress, bet(5), { ...ctx, sequence: "1" }), { progress, unlocked: [] });
  }
  assert.deepEqual(original, initialAchievementProgress());
});

test("profit streaks ignore draws, rank sequences include draws and reset on interruptions", () => {
  const a = account();
  a.send(bet(3, "watermelon", { amount: 1 }));
  a.missing("intuition", "break-even", "penny");
  a.boundary("break-even", bet(4));
  a.boundary("intuition", bet(2));
  a.send(bet(2));
  a.send(bet(4));
  a.send(bet(2), 2);
  a.missing("silver", "prophet");
  assert.deepEqual(a.send(bet(2)), ["prophet", "silver"]);
  a.send(bet(2), 4);
  a.missing("runner-up", "future");
  assert.deepEqual(a.send(bet(2)), ["future", "runner-up"]);
  a.missing("classic", "penny", "completionist");
  a.boundary("penny", bet(1, "egg", { amount: 1 }));

  const b = account();
  for (const rank of [4, 3, 3, 2, 1, 4, 4, 3, 2]) b.send(bet(rank));
  b.boundary("stairs", bet(1));
  for (const rank of [10, 9, 5, 6, 7, 7]) b.send(bet(rank));
  b.boundary("ranks", bet(8));
});

test("profit wins accumulate separately from win and loss streaks, draws and refunds", () => {
  const a = account();
  const win = bet(3);
  const loss = bet(5);
  a.send(win, 6);
  a.send(bet(3, "egg", { amount: 1 }));
  a.send({ type: "refund", balanceAfter: 20 });
  assert.equal(a.value("burning-dice"), 6);
  a.boundary("burning-dice", win);
  a.send(win, 7);
  assert.equal(a.value("golden-dice"), 14);
  a.boundary("golden-dice", win);
  a.send(win);
  a.send(loss, 6);
  assert.equal(a.value("broken-wallet"), 6);
  a.boundary("broken-wallet", loss);
  a.send(loss);
  a.send(win, 13);
  a.send(bet(4));
  a.send(loss);
  assert.equal(a.value("win-collector"), 29);
  a.boundary("win-collector", win);
  assert.ok(!a.send(win).includes("win-collector"));
});

test("positive pools, shared minimum, winning pick and single 100P ALL-IN receipt", () => {
  for (const [pool, qualifies] of [
    [[0, 0, 5], false], [[0, 5, 5], true], [[5, 10, 5], true], [[5, 5, 5], true], [[5, 5, 10], false],
  ] as const) {
    const event = bet(1);
    event.entries = pool.map((userBetPool, index) => ({
      ...event.entries[index === 2 ? 1 : 0], id: index === 2 ? "pick" : String(index),
      finalRank: 3 - index, userBetPool,
    }));
    assert.equal(account().send(event).includes("underdog"), qualifies);
  }
  const a = account();
  const allIn = { allIn: true, amount: 100 };
  a.send(bet(5, "egg", { amount: 100, receipts: [allIn] }));
  a.send(bet(2, "egg", { amount: 199, receipts: [{ allIn: false, amount: 100 }, { allIn: true, amount: 99 }] }));
  a.boundary("all-in", bet(2, "egg", { amount: 100, receipts: [allIn] }));
  a.missing("underdog", "egg-rock");
});

for (const [racer, name, key] of clubs) {
  test(name + " counts settled races, first-place picks and only matching fandom equipment", () => {
    const a = account();
    a.send(bet(1, racer === "banana" ? "egg" : "banana"));
    a.send(bet(2, racer, { receipts: [{ amount: 1, allIn: false }, { amount: 4, allIn: false }] }), 9);
    a.boundary(key + "-fan", bet(2, racer));
    a.send(bet(1, racer), 9);
    a.boundary(key + "-regular", bet(1, racer));
    a.send(bet(1, racer), 19);
    a.boundary(key + "-chair", bet(1, racer));
    const avatar = "avatar-" + key + "-regular";
    a.send(bet(1, racer, { firstEquipment: { avatar, title: "title-prophet" } }));
    a.send(bet(1, racer, { firstEquipment: { avatar: "default", title: "title-" + key + "-fan" } }));
    a.boundary("taste", bet(1, racer, { firstEquipment: { avatar, title: "title-" + key + "-chair" } }));
    account().boundary("taste", bet(1, racer, { firstEquipment: { avatar, title: "title-" + key + "-fan" } }));
  });
}

test("all 12 different racers, all 5 tracks, and five wins on each track", () => {
  const a = account();
  for (const [racer] of clubs.slice(0, 11)) a.send(bet(1, racer));
  a.send(bet(2, "blue-duct-tape"));
  a.boundary("completionist", bet(1, "blue-duct-tape"));
  const b = account();
  for (const [track, id] of [
    ["HIGH_SPEED", "speed"], ["STEEP_INCLINE", "climber"], ["SLIPPERY", "ice"],
    ["BRAWL", "brawl"], ["STANDARD", "classic"],
  ] as const) {
    b.send(bet(2, "watermelon", { track }));
    const win = bet(1, "watermelon", { track });
    if (track === "STANDARD") b.boundary("terrain", win);
    else b.send(win);
    b.send(win, 3);
    b.boundary(id, bet(1, "watermelon", { track }));
  }
  assert.equal(b.value("terrain"), 5);
});

test("뉴턴도 놀랐다는 편성 배속으로 연장 9초가 지난 공식 1위만 인정한다", () => {
  for (const [overtimePlaybackRate, limit] of [[2, 4680], [3, 5220]] as const) {
    for (const endTick of [4679, 4680, 4681, 5219, 5220, 5221, 5400]) {
      const check = account();
      const at = (rank: number) => bet(rank, "egg", { endTick, overtimePlaybackRate });
      for (const rank of [2, 3, 4, 5]) check.send(at(rank));
      check.send({ type: "refund", balanceAfter: 10 });
      check.missing("newton-limit");
      assert.equal(check.send(at(1)).includes("newton-limit"), endTick >= limit, `${overtimePlaybackRate}× ${endTick}`);
      assert.ok(!check.send(at(1)).includes("newton-limit"));
    }
  }
});

test("regulation and shorter overtime wins still count toward their own goals", () => {
  const a = account();
  const at = (endTick: number, rank = 1) => bet(rank, "egg", { endTick });
  a.send(at(5400, 2));
  a.send(at(3600));
  a.boundary("overtime", at(3601));
  a.send(at(4679), 8);
  a.missing("survivor", "newton-limit");
  assert.deepEqual(a.send(at(4680)), ["survivor", "newton-limit"]);
});

test("bankruptcy needs a loss, no pending stake and zero balance, independent of relief", () => {
  const a = account();
  a.send({ type: "purchase", grade: "common", balanceAfter: 0 });
  a.send(bet(5, "egg", { balanceAfter: 0, hasPendingBet: true }));
  a.send(bet(5, "egg", { balanceAfter: 1 }));
  a.send(bet(4));
  const bust = bet(5, "egg", { balanceAfter: 0 });
  a.send(bust, 2);
  a.boundary("indicator", bust);
  a.send(bust);
  a.boundary("life-jacket", bust);
  a.send(bust, 2);
  a.boundary("fifth", bust);
  a.send(bet(1, "egg", { balanceAfter: 100 }));
  const relief = { type: "relief", balanceAfter: 1 } as const;
  a.send(relief, 9);
  a.boundary("bankruptcy", relief);
  a.send({ type: "purchase", grade: "common", balanceAfter: 100 });
  a.send(bet(2, "egg", { balanceAfter: 99 }));
  a.send({ type: "purchase", grade: "rare", balanceAfter: 49 });
  assert.equal(a.value("phoenix"), 49);
  a.boundary("phoenix", bet(2, "egg", { balanceAfter: 100 }));
  a.send(bet(2, "egg", { balanceAfter: 249 }));
  assert.equal(a.value("pixel-phoenix"), 249);
  a.boundary("pixel-phoenix", bet(2, "egg", { balanceAfter: 250 }));
  assert.ok(!a.send(daily(1, 251)).includes("pixel-phoenix"));

  const b = account();
  b.send(daily(0, 300));
  b.missing("phoenix", "pixel-phoenix");
  b.send(relief);
  b.send({ type: "purchase", grade: "common", balanceAfter: 250 });
  b.missing("phoenix", "pixel-phoenix");
  assert.deepEqual(b.send(daily(1, 260)), ["phoenix", "pixel-phoenix"]);
});

test("continuous picks, losses and the immediate next bet use permanent racer identities", () => {
  const a = account();
  a.send(bet(5, "egg"), 4);
  a.send(bet(1, "egg"));
  a.send(bet(5, "egg"), 5);
  a.send(bet(4, "egg"));
  a.send(bet(1, "egg"));
  a.send(bet(5, "egg"), 5);
  a.boundary("loyal", bet(1, "egg"));
  const b = account();
  b.send(bet(2, "brick"), 4);
  b.send(bet(2, "egg"));
  b.send(bet(2, "brick"), 6);
  b.send(bet(1, "egg"));
  b.send(bet(2, "egg"));
  b.send(bet(2, "brick"), 5);
  b.boundary("traitor", bet(2, "egg"));
});

test("hidden track combinations need the right racer, roster and first place", () => {
  const a = account();
  const withoutBrick = bet(1, "egg");
  withoutBrick.entries = withoutBrick.entries.map(e => e.id === "other" ? { ...e, racerId: "banana" } : e);
  a.send(withoutBrick);
  a.send(bet(2, "egg"));
  a.boundary("egg-rock", bet(1, "egg"));
  for (const [racer, track, id] of [
    ["banana", "SLIPPERY", "sliding"], ["rubber-duck", "SLIPPERY", "swimmer"],
    ["brick", "BRAWL", "heavy"], ["toy-car", "HIGH_SPEED", "speeding"],
  ] as const) {
    a.send(bet(1, racer));
    a.send(bet(1, "watermelon", { track }));
    a.send(bet(2, racer, { track }));
    a.boundary(id, bet(1, racer, { track }));
  }
  assert.equal(a.value("secret"), 5);
});

test("first elimination includes ties, the 60/180 tick and 5/10 collision cutoffs are inclusive", () => {
  function fall(racer: string, tick: number, other: number, track: SettledPrediction["track"] = "SLIPPERY") {
    const event = bet(8, racer, { track });
    event.entries = event.entries.map(e => ({ ...e, eliminatedAtTick: e.id === "pick" ? tick : other }));
    return event;
  }
  const a = account();
  a.send(fall("smartphone", 61, 60));
  a.send(fall("smartphone", 61, 62, "BRAWL"));
  a.boundary("waterproof", fall("smartphone", 61, 61));
  a.boundary("one-second", fall("watermelon", 60, 60));
  a.send(fall("instant-noodle-cup", 181, 182));
  a.boundary("noodle-time", fall("instant-noodle-cup", 180, 182));
  const collide = (strongCollisions: number, racer = "tennis-ball", rank = 1) => {
    const event = bet(rank, racer);
    event.entries = event.entries.map(e => e.id === "pick" ? { ...e, strongCollisions } : e);
    return event;
  };
  a.send(collide(10, "tennis-ball", 2));
  a.send(collide(4));
  a.boundary("bulldozer", collide(5));
  a.send(collide(10, "egg"));
  a.send(collide(9));
  a.boundary("rolling", collide(10));
});

test("nine cheers plus a boo, per-race cheers, 500 cheers and 100 different races", () => {
  const a = account();
  const cheer = { type: "reaction", kind: "cheer", raceId: "a" } as const;
  a.boundary("first-cheer", cheer);
  a.send(cheer, 8);
  a.missing("mood-maker", "first-boo");
  assert.deepEqual(a.send({ ...cheer, kind: "boo" }), ["first-boo", "mood-maker"]);
  assert.equal(a.value("cheer-captain"), 9);
  const next = { ...cheer, raceId: "b" };
  a.send(next, 9);
  a.boundary("loudspeaker", next);
  for (let i = 0; i < 97; i++) a.send({ ...cheer, raceId: String(i) }, 5);
  a.boundary("regular", { ...cheer, raceId: "last", kind: "boo" });
  assert.equal(a.value("cheer-captain"), 500);
  const b = account();
  for (const [target, id] of [[50, "big-voice"], [500, "cheer-captain"], [1000, "megaphone"]] as const) {
    b.send(cheer, target - 1 - b.value("megaphone"));
    b.send({ ...cheer, kind: "boo" });
    assert.equal(b.value(id), target - 1);
    b.boundary(id, cheer);
    assert.ok(!b.send(cheer).includes(id));
  }
});

test("only accepted golden cheers advance both the ordinary and golden goals", () => {
  const a = account();
  const free = { type: "reaction", kind: "cheer", raceId: "first" } as const;
  a.send(free, 9);
  a.send({ ...free, kind: "boo" });
  assert.equal(a.value("golden-voice"), 0);
  const golden = { ...free, golden: true };
  a.boundary("loudspeaker", golden);
  for (let n = 2; n <= 9; n++) a.send({ ...golden, raceId: String(n) });
  assert.equal(a.value("golden-voice"), 9);
  assert.equal(a.value("megaphone"), 18);
  a.boundary("golden-voice", { ...golden, raceId: "10" });
  assert.deepEqual(a.send({ ...golden, raceId: "11" }), []);
  assert.equal(a.value("golden-voice"), 10);
  assert.equal(a.value("megaphone"), 20);
  assert.equal(a.value("regular"), 11);
});

test("reaction results count qualifying races once, on the actual viewing clock", () => {
  const a = account();
  const cheer = { kind: "cheer", racerId: "egg", viewingMs: 60000, eliminatedAtMs: null } as const;
  const boo = { kind: "boo", racerId: "brick", viewingMs: 63000, eliminatedAtMs: 66000 } as const;
  const result: ReactionResult = {
    type: "reaction-result", winnerRacerId: "egg", betRacerId: null, reactions: [cheer, cheer, boo, boo],
  };
  a.send({ ...result, reactions: [{ ...boo, eliminatedAtMs: 66001 }, { ...boo, eliminatedAtMs: 62999 }] });
  a.send(result, 9);
  a.missing("cheer-power", "curse", "together", "backfire");
  assert.deepEqual(a.send(result), ["cheer-power", "curse"]);
  a.boundary("backfire", { ...result, reactions: [{ ...boo, racerId: "egg" }] });
  a.send({ ...result, betRacerId: "brick" });
  a.send({ ...result, betRacerId: "egg", reactions: [{ ...cheer, viewingMs: 59999 }] });
  a.boundary("together", { ...result, betRacerId: "egg" });
});

function daily(offset: number, balanceAfter = 10): AchievementActivity {
  const kstDate = new Date(Date.UTC(2026, 11, 1 + offset)).toISOString().slice(0, 10);
  return { type: "daily", kstDate, balanceAfter };
}

test("KST claim dates ignore duplicates and reset consecutive days on gaps, views count independently", () => {
  const a = account();
  a.boundary("newcomer", daily(0));
  a.send(daily(0));
  for (let i = 1; i < 6; i++) a.send(daily(i));
  a.boundary("weekly", daily(6));
  for (let i = 8; i < 37; i++) a.send(daily(i));
  a.boundary("attendance", daily(37));
  for (let i = 38; i < 100; i++) a.send(daily(i));
  a.boundary("hundred-days", daily(100));
  let views = 0;
  for (const [target, id] of [[10, "view-rookie"], [100, "resident"], [500, "ghost"], [1000, "witness"]] as const) {
    a.send({ type: "view" }, target - 1 - views);
    assert.equal(a.value(id), target - 1);
    a.boundary(id, { type: "view" });
    assert.ok(!a.send({ type: "view" }).includes(id));
    views = target + 1;
  }
  a.missing("intuition", "first-cheer", "regular");
});

test("purchases, balances and equipment distinguish achievement rewards from shop and unreleased items", () => {
  const a = account();
  a.boundary("shopper", { type: "purchase", grade: "epic", balanceAfter: 99 });
  a.boundary("vip-customer", { type: "purchase", grade: "legendary", balanceAfter: 0 });
  a.boundary("saver", daily(0, 100));
  a.send(daily(1, 999));
  a.boundary("bank", daily(2, 1000));
  a.send(daily(3, 1999));
  assert.equal(a.value("golden-pig"), 1999);
  a.boundary("golden-pig", daily(4, 2000));
  assert.ok(!a.send(daily(5, 2001)).includes("golden-pig"));
  a.missing("phoenix", "pixel-phoenix");
  const equip = (avatar: string, title: string | null): AchievementActivity => ({ type: "equipment", equipped: { avatar, title } });
  a.send(equip("avatar-golden-pig", null));
  a.send(equip("avatar-golden-pig", "title-owner"));
  a.send(equip("default", "title-bank"));
  a.boundary("full-set", equip("avatar-golden-pig", "title-bank"));
});

test("distinct ownership and completion cascade across passes without counting the same reward twice", () => {
  const avatars = publicCatalog.filter(i => i.kind === "avatar" && i.source === "shop");
  const titles = publicCatalog.filter(i => i.kind === "title" && i.source === "shop");
  const nine = [...free, ...avatars.slice(0, 5), ...titles.slice(0, 9), free[0], titles[0]];
  const a = account(nine);
  a.send({ type: "view" });
  a.missing("collector", "fashionista");
  const b = account([...nine, avatars[5]]);
  assert.deepEqual(b.send({ type: "view" }), ["collector", "fashionista"]);
  assert.deepEqual(b.send({ type: "view" }), []);
  const otherIds = Object.values(expected).flat().map(([id]) => id).slice(0, 49);
  const c = account(free, [...otherIds, otherIds[0]]);
  c.send({ type: "view" });
  c.boundary("arcade", daily(0));

  const hidden = ["sliding", "swimmer", "heavy", "speeding"];
  const d = account([...free, ...avatars.slice(0, 5), ...titles.slice(0, 8)], [...hidden, hidden[0]]);
  d.send({ type: "view" });
  d.missing("secret", "collector", "fashionista");
  const chain = d.send(bet(1, "egg"));
  assert.ok(chain.includes("secret"));
  assert.ok(chain.includes("collector"));
  assert.ok(chain.includes("fashionista"));
  assert.deepEqual(d.send(bet(1, "egg")), []);
});

test("only ten completed broadcasts unlock the permanent broadcaster title once", () => {
  const a = account();
  a.send({ type: "marquee" }, 9);
  assert.equal(a.value("broadcaster"), 9);
  a.boundary("broadcaster", { type: "marquee" });
  assert.deepEqual(a.send({ type: "marquee" }), []);
  assert.equal(a.value("broadcaster"), 10);
});

test("ALL OUT facts combine with other secrets without counting a second view or a win", () => {
  const a = account(free, ["heavy", "speeding"]);
  assert.deepEqual(a.send({ type: "view" }), []);
  assert.deepEqual(a.send({ type: "refund", balanceAfter: 20 }), []);
  assert.deepEqual(a.send({ type: "all-out-view" }), ["empty-track"]);
  assert.equal(a.value("witness"), 1);
  const refund = { type: "refund", balanceAfter: 15, allOut: { raceId: "round", amount: 15, allIn: true } } as const;
  assert.deepEqual(a.send(refund), ["close-call", "divine-aid", "secret"]);
  assert.deepEqual(a.send(refund), []);
  assert.deepEqual(a.send({ type: "all-out-refund", allIn: true }), []);
  assert.equal(a.value("saver"), 15);
  a.missing("all-in", "intuition", "life-jacket", "break-even");
});
