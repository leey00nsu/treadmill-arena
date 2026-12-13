import "server-only";

import { hiddenGoalByItem, rewardById } from "../achievements/catalog.server";
import type { CollectionItem, Grade } from "./types";

type Kind = CollectionItem["kind"];

function free(id: string, name: string): CollectionItem {
  return { id, name, kind: "avatar", grade: "basic", source: "free" };
}

function shop(kind: Kind, id: string, name: string, grade: Grade, price: number,
  endsAt: string | null = null,
): CollectionItem {
  return { id: kind + "-" + id, name, kind, grade, source: "shop", price, endsAt };
}

function reward(kind: Kind, id: string, name: string, grade: Grade, condition: string): CollectionItem {
  return { id: kind + "-" + id, name, kind, grade, source: "achievement", condition };
}

const liveRewards = [...rewardById.values()];

// IDs are permanent ownership and ledger keys. Keep expired offers here for their owners.
export const publicCatalog: readonly CollectionItem[] = [
  free("default", "기본 헬멧"),
  free("avatar-cap", "모자 쓴 관전자"),
  free("avatar-hoodie", "후드티 유저"),
  free("avatar-headset", "헤드셋 관전자"),
  shop("avatar", "analyst", "안경 쓴 분석가", "common", 40),
  shop("avatar", "referee", "호루라기 심판", "common", 40),
  shop("avatar", "cheerleader", "확성기 치어리더", "common", 40),
  shop("avatar", "bettor", "선글라스 베터", "common", 40),
  shop("avatar", "pirate-duck", "해적 러버덕", "rare", 100),
  shop("avatar", "ninja-banana", "닌자 바나나", "rare", 100),
  shop("avatar", "angry-brick", "화난 벽돌", "rare", 100),
  shop("avatar", "cool-watermelon", "선글라스 수박", "epic", 200),
  shop("avatar", "crowned-cola", "왕관 콜라 캔", "epic", 200),
  shop("avatar", "golden-tape", "황금 청테이프", "epic", 200),
  shop("avatar", "trophy", "황금 트로피", "legendary", 400),
  shop("avatar", "diamond-crown", "다이아몬드 왕관", "legendary", 400),
  shop("avatar", "cyber-runner", "네온 사이버 러너", "legendary", 400),
  shop("avatar", "tycoon", "포인트 재벌", "legendary", 400),

  shop("title", "beast", "야수의 심장", "common", 20),
  shop("title", "today", "오늘만 사는 자", "common", 20),
  shop("title", "friction", "마찰력 분석가", "common", 20),
  shop("title", "steep", "급경사 매니아", "common", 20),
  shop("title", "cola", "콜라 캔 신도", "rare", 50),
  shop("title", "brick", "벽돌 수호자", "rare", 50),
  shop("title", "duck", "러버덕 집사", "rare", 50),
  shop("title", "banana", "바나나 추종자", "rare", 50),
  shop("title", "tape", "청테이프 연구원", "epic", 100),
  shop("title", "newton", "뉴턴의 후예", "epic", 100),
  shop("title", "high-roller", "아레나 큰손", "epic", 100),
  shop("title", "tycoon", "포인트 재벌", "epic", 100),
  shop("title", "vip", "VIP 관전자", "legendary", 200),
  shop("title", "landlord", "경기장 건물주", "legendary", 200),
  shop("title", "ruler", "트레드밀의 지배자", "legendary", 200),
  ...liveRewards.filter(item => !hiddenGoalByItem.has(item.id)),
];

// Unreleased activities have no public lookup, including for a stale ownership row.
export const unreleasedRewards: readonly CollectionItem[] = [
  reward("title", "golden-voice", "황금 목소리", "epic", "황금 응원 10회"),
  reward("title", "owner", "구단주", "rare", "첫 스폰서 계약"),
  reward("title", "sponsor", "평생 스폰서", "legendary", "누적 후원 30일"),
  reward("title", "broadcaster", "방송국 사장", "epic", "전광판 광고 10회 노출"),
];

export const extraRewards = liveRewards.filter(item => hiddenGoalByItem.has(item.id));
export const inventoryCatalog: readonly CollectionItem[] = [...publicCatalog, ...extraRewards];

// Never serialize the inventory or the private-to-public mapping into a page.
const appearances = new Map<string, CollectionItem>();
const publicIds = new Map<string, string>();
for (const item of inventoryCatalog) {
  if (item.source !== "achievement") {
    appearances.set(item.id, item);
    publicIds.set(item.id, item.id);
    continue;
  }
  const { kind, grade, source } = item;
  const id = item.appearanceId ?? item.id;
  const name = item.appearanceId ? (kind === "avatar" ? "특별 아바타" : "특별 칭호") : item.name;
  appearances.set(id, { id, name, kind, grade, source, condition: "" });
  publicIds.set(item.id, id);
}
export const audienceCatalog: readonly CollectionItem[] = [...appearances.values()];

export function audienceItemId(kind: Kind, itemId: string | null, owned: boolean) {
  const id = itemId && publicIds.get(itemId);
  const item = id && appearances.get(id);
  return item && item.kind === kind && (owned || item.source === "free") ? item.id : null;
}

export function onSale(item: CollectionItem, now: Date) {
  return item.source === "shop" && (item.endsAt === null || now.getTime() < Date.parse(item.endsAt));
}
