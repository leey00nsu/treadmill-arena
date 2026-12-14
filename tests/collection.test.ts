import assert from "node:assert/strict";
import { test } from "node:test";
import { inventoryCatalog, onSale, publicCatalog, unreleasedRewards } from "../src/entities/collection/catalog";

test("135 public items, 112 live rewards and two unreleased items", () => {
  assert.equal(inventoryCatalog.length, 145);
  assert.equal(new Set(inventoryCatalog.map(i => i.id)).size, 145);
  assert.equal(inventoryCatalog.filter(i => i.source === "achievement").length, 112);
  assert.equal(new Set(publicCatalog.map(item => item.id)).size, 135);
  assert.equal(publicCatalog.filter(i => i.kind === "avatar").length, 39);
  assert.equal(publicCatalog.filter(i => i.kind === "title").length, 96);
  assert.deepEqual(unreleasedRewards.filter(item => item.source === "achievement")
    .map(item => [item.name, item.grade, item.condition]).sort(), [
    ["구단주", "rare", "첫 스폰서 계약"],
    ["평생 스폰서", "legendary", "누적 후원 30일"],
  ].sort());
  for (const item of unreleasedRewards) {
    assert.equal(item.kind, "title");
    assert.ok(!inventoryCatalog.some(i => i.id === item.id || i.name === item.name));
  }
  for (const [kind, counts] of [["avatar", [4, 4, 5, 19, 7]], ["title", [0, 25, 27, 24, 20]]] as const) {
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
  const rewards = publicCatalog.filter(i => i.source === "achievement");
  assert.equal(rewards.length, 102);
  assert.deepEqual(publicCatalog.find(item => item.id === "title-mood-maker"), {
    id: "title-mood-maker", kind: "title", name: "분위기 메이커", grade: "rare",
    source: "achievement", condition: "응원·야유 합산 누적 10회",
  });
  const expected = [
    ["avatar", "rare", "구명조끼", "패배 정산 후 잔액 0P·미정산 없음 5회"], ["avatar", "epic", "불타는 주사위", "7연승"],
    ["avatar", "rare", "부서진 지갑", "7연패"], ["avatar", "legendary", "황금 주사위", "15연승"],
    ["avatar", "epic", "픽셀 불사조", "구제 후 잔액 250P 이상 회복"], ["avatar", "epic", "확성기 로봇", "응원만 누적 1,000회"],
    ["avatar", "epic", "유령 관전자", "서로 다른 경기 500회 관전"], ["avatar", "legendary", "황금 돼지", "잔액 2,000P 이상"],
    ["title", "common", "감 좋은데?", "첫 승리"],
    ["title", "epic", "예언자", "5연승"], ["title", "legendary", "미래에서 온 자", "10연승"],
    ["title", "epic", "역배의 신", "베팅을 받은 레이서 2종 이상 중 최저액 우승 적중 · 공동 포함"],
    ["title", "epic", "올인의 화신", "한 번에 100P 이상 ALL-IN을 접수한 경기에서 승리"], ["title", "rare", "인간 지표", "5연패"],
    ["title", "epic", "파산 전문가", "구제금 10회 수령"], ["title", "epic", "불사조", "구제 후 잔액 100P 이상 회복"],
    ["title", "common", "수박 팬", "수박에 10경기 베팅"], ["title", "legendary", "수박 협회장", "수박 우승 30회 적중"],
    ["title", "epic", "방송국 사장", "전광판 광고 10회 송출 완료"],
    ["title", "epic", "황금 목소리", "황금 응원 10회"],
    ["title", "epic", "응원단장", "응원만 누적 500회"], ["title", "rare", "분위기 메이커", "응원·야유 합산 누적 10회"],
    ["title", "rare", "승리 수집가", "누적 30승"], ["title", "rare", "목청 대장", "응원만 누적 50회"],
    ["title", "common", "관전 입문", "서로 다른 경기 10회 관전"],
    ["title", "epic", "개근왕", "출석 보상 30일 연속 수령"], ["title", "rare", "수집가", "아바타 10종 보유"],
    ["title", "legendary", "도감 완성", "기본 레이서 12종 각각 우승 적중"], ["title", "rare", "패셔니스타", "칭호 10종 보유"],
  ];
  for (const [kind, grade, name, condition] of expected) {
    const item = rewards.find(i => i.name === name);
    assert.ok(item, name);
    assert.deepEqual([item.kind, item.grade, item.condition], [kind, grade, condition]);
  }
  for (const item of inventoryCatalog.filter(i => i.source === "achievement")) {
    assert.ok(!("status" in item));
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
