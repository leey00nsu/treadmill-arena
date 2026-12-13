import assert from "node:assert/strict";
import { test } from "node:test";
import { onSale, publicCatalog, unreleasedRewards } from "../src/entities/collection/catalog";

const all = [...publicCatalog, ...unreleasedRewards];

test("56 permanent IDs, 21 public avatars, 31 public titles and four private rewards", () => {
  assert.equal(all.length, 56);
  assert.equal(new Set(all.map(item => item.id)).size, 56);
  assert.equal(publicCatalog.filter(i => i.kind === "avatar").length, 21);
  assert.equal(publicCatalog.filter(i => i.kind === "title").length, 31);
  assert.deepEqual(unreleasedRewards.map(i => i.name).sort(), ["황금 목소리", "구단주", "평생 스폰서", "방송국 사장"].sort());
  for (const item of unreleasedRewards) {
    assert.equal(item.kind, "title");
    assert.ok(!JSON.stringify(publicCatalog).includes(item.name));
  }
  for (const [kind, counts] of [["avatar", [4, 4, 5, 4, 4]], ["title", [0, 6, 8, 11, 6]]] as const) {
    assert.deepEqual(["basic", "common", "rare", "epic", "legendary"].map(grade =>
      publicCatalog.filter(i => i.kind === kind && i.grade === grade).length), counts);
  }
});

test("free rights and each always-on shop price match the individual offers", () => {
  const offers = [
    ["avatar", "basic", null, "기본 헬멧|모자 쓴 관전자|후드티 유저|헤드셋 관전자"],
    ["avatar", "common", 40, "안경 쓴 분석가|호루라기 심판|확성기 치어리더|선글라스 베터"],
    ["avatar", "rare", 100, "해적 러버덕|닌자 바나나|화난 벽돌"],
    ["avatar", "epic", 200, "선글라스 수박|왕관 콜라 캔|황금 청테이프"],
    ["avatar", "legendary", 400, "황금 트로피|다이아몬드 왕관|네온 사이버 러너|포인트 재벌"],
    ["title", "common", 20, "야수의 심장|오늘만 사는 자|마찰력 분석가|급경사 매니아"],
    ["title", "rare", 50, "콜라 캔 신도|벽돌 수호자|러버덕 집사|바나나 추종자"],
    ["title", "epic", 100, "청테이프 연구원|뉴턴의 후예|아레나 큰손|포인트 재벌"],
    ["title", "legendary", 200, "VIP 관전자|경기장 건물주|트레드밀의 지배자"],
  ] as const;
  for (const [kind, grade, price, names] of offers) {
    const items = publicCatalog.filter(i => i.kind === kind && i.grade === grade && i.source !== "achievement");
    assert.deepEqual(items.map(i => i.name).sort(), names.split("|").sort());
    for (const item of items) {
      if (price === null) {
        assert.equal(item.source, "free");
        assert.ok(!("price" in item));
      } else {
        assert.equal(item.source, "shop");
        assert.equal(item.price, price);
        assert.equal(item.endsAt, null);
      }
    }
  }
});

test("achievement previews have the specified grades and conditions without a sale price", () => {
  const rewards = all.filter(i => i.source === "achievement");
  assert.equal(rewards.length, 23);
  assert.deepEqual(publicCatalog.find(item => item.id === "title-mood-maker"), {
    id: "title-mood-maker", kind: "title", name: "분위기 메이커", grade: "rare",
    source: "achievement", status: "coming_soon", condition: "응원·야유 합산 10회",
  });
  const expected = [
    ["avatar", "rare", "구명조끼", "파산 5회"], ["avatar", "epic", "불타는 주사위", "5연승"],
    ["avatar", "rare", "부서진 지갑", "5연패"], ["title", "common", "감 좋은데?", "첫 승리"],
    ["title", "epic", "예언자", "5연승"], ["title", "legendary", "미래에서 온 자", "10연승"],
    ["title", "epic", "역배의 신", "최저 베팅액 레이서 우승 적중"],
    ["title", "epic", "올인의 화신", "100P 이상 ALL-IN 승리"], ["title", "rare", "인간 지표", "5연패"],
    ["title", "epic", "파산 전문가", "파산 구제 10회"], ["title", "epic", "불사조", "구제 후 잔액 100P 회복"],
    ["title", "common", "수박 팬", "수박에 10회 베팅"], ["title", "legendary", "수박 협회장", "수박 우승 30회 적중"],
    ["title", "epic", "응원단장", "응원 500회"], ["title", "rare", "분위기 메이커", "응원·야유 합산 10회"],
    ["title", "epic", "황금 목소리", "황금 응원 10회"], ["title", "rare", "구단주", "첫 스폰서 계약"],
    ["title", "legendary", "평생 스폰서", "누적 후원 30일"], ["title", "epic", "방송국 사장", "전광판 광고 10회 노출"],
    ["title", "epic", "개근왕", "30일 연속 출석"], ["title", "rare", "수집가", "아바타 10종 보유"],
    ["title", "legendary", "도감 완성", "기본 레이서 12종 각각 우승 적중"], ["title", "rare", "패셔니스타", "칭호 10종 보유"],
  ];
  assert.deepEqual(rewards.map(i => [i.kind, i.grade, i.name, i.condition]).sort(), expected.sort());
  for (const item of rewards) {
    assert.equal(item.status, "coming_soon");
    assert.ok(!("price" in item));
    assert.equal(onSale(item, new Date()), false);
  }
});

test("the sale ends at the first millisecond of the deadline", () => {
  const item = publicCatalog.find(i => i.id === "avatar-tycoon");
  assert.ok(item?.source === "shop");
  const deadline = Date.UTC(2027, 0, 1);
  const limited = { ...item, endsAt: new Date(deadline).toISOString() };
  assert.ok(onSale(limited, new Date(deadline - 1)));
  assert.equal(onSale(limited, new Date(deadline)), false);
  assert.equal(onSale(limited, new Date(deadline + 1)), false);
});
