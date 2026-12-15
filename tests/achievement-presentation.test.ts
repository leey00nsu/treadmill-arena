import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { visibleAchievements } from "../src/entities/achievements/catalog.server";
import { audienceCatalog, audienceItemId, extraRewards, publicCatalog } from "../src/entities/collection/catalog";
import { featuredGoals, filterItems, percent } from "../src/features/achievements/presentation";
import { audienceTitles } from "../src/features/arena-playback/audience-titles";
import { accountCatalog, avatarSymbol, outfit } from "../src/features/collection/catalog";

const avatars = [
  "천사 유령", "구명조끼", "불타는 주사위", "부서진 지갑", "황금 주사위", "픽셀 불사조", "확성기 로봇", "유령 관전자",
  "황금 돼지", "아케이드 머신", "무지개 러버덕", "황금 수박", "폭발하는 콜라 캔", "제독 러버덕", "성벽 기사",
  "바나나 킹", "갓 깬 병아리", "깨진 스마트폰", "불꽃 미니카", "왕관 테니스공", "픽셀 젖소", "김이 나는 컵라면", "테이프 미라",
];
const titles = [
  "유일한 목격자", "신의 가호", "감 좋은데?", "승리 수집가", "예언자", "미래에서 온 자", "역배의 신", "올인의 화신", "도감 완성", "동전 한 닢", "본전 사수",
  "만년 2등", "은메달 수집가", "순위 수집가", "계단식 투자자",
  "수박 팬", "수박 협회장", "콜라 캔 팬", "탄산 중독자", "러버덕 팬", "오리 대장", "벽돌 팬", "철벽 수비수",
  "바나나 팬", "바나나 원숭이", "달걀 팬", "무정란의 기적", "스마트폰 팬", "배터리 1%", "미니카 팬", "무면허 레이서",
  "테니스공 팬", "코트의 황제", "우유팩 팬", "칼슘 과다", "컵라면 팬", "면발의 신", "청테이프 팬", "접착의 달인",
  "스피드광", "등산 전문가", "빙판의 지배자", "난투극 전문가", "정석의 달인", "모든 지형 정복", "오버타임",
  "질긴 생명력", "불도저", "뉴턴도 놀랐다", "인간 지표", "파산 전문가", "불사조", "1초 컷", "과학입니다",
  "그래도 사랑해", "배신자", "첫 함성", "야유 입문", "분위기 메이커", "목청 대장", "응원단장", "인간 확성기", "응원의 힘",
  "저주의 힘", "역효과", "끝까지 함께", "관중석 터줏대감", "황금 목소리", "방송국 사장", "신입 관전자", "단골손님", "개근왕", "백일의 기적",
  "관전 입문", "경기장 주민", "산증인", "첫 쇼핑", "수집가", "패셔니스타", "VIP 고객", "풀세트", "저축왕", "걸어 다니는 은행",
  "계란으로 바위치기", "미끄러지는 게 특기", "오리는 물을 좋아해", "무거운 건 못 참지", "과속 단속", "방수 불가",
  "3분은 너무 길어", "데굴데굴", "취향 확실",
];

test("owner outfits resolve all 23 avatars and 92 titles without changing the public store", () => {
  const catalog = accountCatalog(publicCatalog, {
    points: 0, equipped: { avatar: "default", title: null }, owned: extraRewards.map(item => item.id), extraItems: extraRewards,
  });
  const rewards = catalog.filter(item => item.source === "achievement");
  assert.deepEqual(rewards.filter(r => r.kind === "avatar").map(r => r.name).sort(), avatars.sort());
  assert.deepEqual(rewards.filter(r => r.kind === "title").map(r => r.name).sort(), titles.sort());
  for (const item of rewards) {
    const equipment = { avatar: "default", title: null, [item.kind]: item.id };
    assert.equal(outfit(catalog, equipment)[item.kind], item);
  }
  assert.equal(accountCatalog(publicCatalog).length, 135);
  assert.deepEqual(outfit(accountCatalog(publicCatalog), { avatar: "avatar-rainbow-duck", title: "title-taste" }),
    { avatar: publicCatalog[0], title: undefined });
});

test("each public seat uses the matching sprite or grade badge, with opaque hidden appearances", () => {
  const svg = readFileSync("public/pixel/collection.svg", "utf8");
  const symbols = [...svg.matchAll(/<symbol id="([^"]+)" viewBox="0 0 24 24">([\s\S]+?)<\/symbol>/g)];
  assert.equal(symbols.length, 41);
  assert.equal(new Set(symbols.map(match => match[2])).size, 41);
  assert.ok(symbols.length < 8 * 8); // spectators.ts reserves the first tile for a fallback helmet.
  for (const item of [...publicCatalog, ...extraRewards]) {
    const id = audienceItemId(item.kind, item.id, true);
    assert.ok(id);
    const hidden = item.source === "achievement" && !!item.appearanceId;
    if (hidden) {
      assert.match(id, /^art-[a-f0-9]+$/);
      assert.ok(!svg.includes(item.id) && !svg.includes(item.name));
    }
    if (item.kind === "avatar") {
      const avatar = outfit(audienceCatalog, { avatar: id, title: null }).avatar;
      assert.equal(avatarSymbol(item), id);
      assert.equal(avatarSymbol(avatar), id);
      assert.equal(avatar.name, hidden ? "특별 아바타" : item.name);
      const matches = symbols.filter(match => match[1] === id);
      assert.equal(matches.length, 1);
      assert.match(matches[0][2], /<path fill="[^"]+" d="M/);
    } else {
      const { bubbles } = audienceTitles(audienceCatalog, [{ key: "a", order: 0, avatar: "default", title: id }],
        [{ senderKey: "a", sequence: 1 }], null);
      assert.equal(bubbles.get(1)?.name, hidden ? "특별 칭호" : item.name);
      assert.equal(bubbles.get(1)?.grade, item.grade);
    }
  }
});

test("filters keep anonymous locks, while profile slots retain earned order only", () => {
  const featured = ["egg-rock", "burning-dice", "prophet"];
  const items = visibleAchievements(new Set(featured)).map(goal => "locked" in goal ? goal : {
    ...goal, current: 0, earnedPercent: 25, completedAt: featured.includes(goal.id) ? "2026-12-14T00:00:00Z" : null,
  });
  assert.equal(filterItems(items, "all", "all").length, 115);
  assert.equal(filterItems(items, "all", "earned").length, 3);
  assert.equal(filterItems(items, "fandom", "earned").length, 0);
  assert.equal(filterItems(items, "fandom", "pending").length, 36);
  assert.deepEqual(filterItems(items, "hidden", "pending"), Array(12).fill({ locked: true, category: "hidden" }));
  assert.deepEqual(featuredGoals({ items, featured }).map(goal => goal.id), featured);
  assert.deepEqual(featuredGoals({ items, featured: ["secret", "future"] }), []);
  assert.equal(percent(25), "25%");
  assert.equal(percent(0.003), "0.01% 미만");
  assert.equal(percent(0), "0%");
});
