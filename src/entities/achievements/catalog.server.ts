// Also loaded by the standalone race process, without Next's react-server condition.
import assert from "node:assert/strict";
import type { Grade } from "../collection/types";

export const ALL_OUT_AWARD_VERSION = 6;
export const ACHIEVEMENT_VERSION = ALL_OUT_AWARD_VERSION;
export type AchievementCategory =
  | "prediction" | "fandom" | "track" | "misfortune" | "audience" | "attendance" | "collection" | "hidden";

export type AchievementReward = Readonly<{
  id: string;
  kind: "avatar" | "title";
  name: string;
  grade: Grade;
  source: "achievement";
  appearanceId?: string;
  condition: string;
}>;

export type Achievement = Readonly<{
  id: string;
  category: AchievementCategory;
  name: string;
  condition: string;
  grade: Grade;
  target: number;
  rewards: readonly [AchievementReward];
}>;

const hiddenTitles: Partial<Record<Grade, string>> = {
  rare: "art-b24c91", epic: "art-38b72e", legendary: "art-5fd821",
};

function group(category: AchievementCategory) {
  return (id: string, name: string, condition: string, grade: Grade, target = 1,
    rewardSpec?: { key?: string; name?: string; grade?: Grade; appearanceId?: string },
  ): Achievement => {
    const avatar = rewardSpec?.key;
    const reward: AchievementReward = {
      id: avatar ? "avatar-" + avatar : "title-" + id,
      kind: avatar ? "avatar" : "title",
      name: rewardSpec?.name ?? name,
      grade: rewardSpec?.grade ?? grade,
      source: "achievement", condition,
      // Only an unlocked response links a private item to its public art.
      ...(category === "hidden" && {
        appearanceId: rewardSpec?.appearanceId ?? hiddenTitles[grade],
      }),
    };
    if (category === "hidden") assert.ok(reward.appearanceId && (!avatar || rewardSpec?.appearanceId));
    return { id, category, name, condition, grade, target, rewards: [reward] };
  };
}

const prediction = group("prediction");
const fandom = group("fandom");
const track = group("track");
const misfortune = group("misfortune");
const audience = group("audience");
const attendance = group("attendance");
const collection = group("collection");
const hidden = group("hidden");

function fanClub(racerId: string, name: string, key: string, avatar: string, master: string) {
  return {
    racerId,
    fan: fandom(key + "-fan", name + " 팬", name + "에 10경기 베팅", "common", 10),
    regular: fandom(key + "-regular", name + " 단골", name + " 우승 10회 적중", "epic", 10, { key: key + "-regular", name: avatar }),
    master: fandom(key + "-chair", master, name + " 우승 30회 적중", "legendary", 30),
  };
}

export const fanClubs = [
  fanClub("watermelon", "수박", "melon", "황금 수박", "수박 협회장"),
  fanClub("cola-can", "콜라 캔", "cola", "폭발하는 콜라 캔", "탄산 중독자"),
  fanClub("rubber-duck", "러버덕", "duck", "제독 러버덕", "오리 대장"),
  fanClub("brick", "벽돌", "brick", "성벽 기사", "철벽 수비수"),
  fanClub("banana", "바나나", "banana", "바나나 킹", "바나나 원숭이"),
  fanClub("egg", "달걀", "egg", "갓 깬 병아리", "무정란의 기적"),
  fanClub("smartphone", "스마트폰", "phone", "깨진 스마트폰", "배터리 1%"),
  fanClub("toy-car", "미니카", "car", "불꽃 미니카", "무면허 레이서"),
  fanClub("tennis-ball", "테니스공", "tennis", "왕관 테니스공", "코트의 황제"),
  fanClub("milk-carton", "우유팩", "milk", "픽셀 젖소", "칼슘 과다"),
  fanClub("instant-noodle-cup", "컵라면", "noodle", "김이 나는 컵라면", "면발의 신"),
  fanClub("blue-duct-tape", "청테이프", "tape", "테이프 미라", "접착의 달인"),
] as const;

export const achievements: readonly Achievement[] = [
  prediction("intuition", "감 좋은데?", "첫 승리", "common"),
  prediction("win-collector", "승리 수집가", "누적 30승", "rare", 30),
  prediction("prophet", "예언자", "5연승", "epic", 5),
  prediction("burning-dice", "불타는 주사위", "7연승", "epic", 7, { key: "burning-dice" }),
  prediction("future", "미래에서 온 자", "10연승", "legendary", 10),
  prediction("golden-dice", "황금 주사위", "15연승", "legendary", 15, { key: "golden-dice" }),
  prediction("underdog", "역배의 신", "베팅을 받은 레이서 2종 이상 중 최저액 우승 적중 · 공동 포함", "epic"),
  prediction("all-in", "올인의 화신", "한 번에 100P 이상 ALL-IN을 접수한 경기에서 승리", "epic"),
  prediction("completionist", "도감 완성", "기본 레이서 12종 각각 우승 적중", "legendary", 12),
  prediction("penny", "동전 한 닢", "총 1P로 우승 적중", "common"),
  prediction("break-even", "본전 사수", "선택 레이서 4위", "common"),
  prediction("runner-up", "만년 2등", "선택 레이서 2위 누적 10회", "rare", 10),
  prediction("silver", "은메달 수집가", "선택 레이서 3경기 연속 2위", "epic", 3),
  prediction("ranks", "순위 수집가", "선택 레이서로 1~8위 각각 경험", "rare", 8),
  prediction("stairs", "계단식 투자자", "연속 4경기 4→3→2→1위", "legendary", 4),
  ...fanClubs.flatMap(({ fan, regular, master }) => [fan, regular, master]),
  track("speed", "스피드광", "초고속 트랙 우승 5회 적중", "rare", 5),
  track("climber", "등산 전문가", "급경사 트랙 우승 5회 적중", "rare", 5),
  track("ice", "빙판의 지배자", "미끄러운 트랙 우승 5회 적중", "rare", 5),
  track("brawl", "난투극 전문가", "난투전 우승 5회 적중", "rare", 5),
  track("classic", "정석의 달인", "기본 트랙 우승 5회 적중", "rare", 5),
  track("terrain", "모든 지형 정복", "다섯 트랙에서 각각 우승 적중", "epic", 5),
  track("overtime", "오버타임", "연장전 우승 적중", "rare"),
  track("survivor", "질긴 생명력", "연장전 우승 10회 적중", "epic", 10),
  track("bulldozer", "불도저", "최고 강도 충돌 5회 이상을 겪은 레이서의 우승 적중", "epic"),
  track("newton-limit", "뉴턴도 놀랐다", "공식 관전 시간 기준 연장 9초 이상 진행된 경기 우승 적중", "legendary"),
  misfortune("indicator", "인간 지표", "5연패", "rare", 5),
  misfortune("broken-wallet", "부서진 지갑", "7연패", "epic", 7, { key: "broken-wallet", grade: "rare" }),
  misfortune("life-jacket", "구명조끼", "패배 정산 후 잔액 0P·미정산 없음 5회", "rare", 5, { key: "life-jacket" }),
  misfortune("bankruptcy", "파산 전문가", "구제금 10회 수령", "epic", 10),
  misfortune("phoenix", "불사조", "구제 후 잔액 100P 이상 회복", "epic", 100),
  misfortune("pixel-phoenix", "픽셀 불사조", "구제 후 잔액 250P 이상 회복", "legendary", 250, { key: "phoenix", grade: "epic" }),
  misfortune("one-second", "1초 컷", "선택 레이서가 출발 1초 이내 탈락", "rare"),
  misfortune("fifth", "과학입니다", "선택 레이서 5위 누적 10회", "rare", 10),
  misfortune("loyal", "그래도 사랑해", "같은 레이서에 연속 5경기 패배 후 다음 베팅에서도 같은 레이서로 우승 적중", "epic"),
  misfortune("traitor", "배신자", "한 레이서에 연속 5경기 이상 베팅한 뒤 다른 레이서를 선택한 첫 경기에서 직전 레이서가 우승", "epic"),
  audience("first-cheer", "첫 함성", "첫 응원", "common"),
  audience("first-boo", "야유 입문", "첫 야유", "common"),
  audience("mood-maker", "분위기 메이커", "응원·야유 합산 누적 10회", "rare", 10),
  audience("big-voice", "목청 대장", "응원만 누적 50회", "rare", 50),
  audience("cheer-captain", "응원단장", "응원만 누적 500회", "epic", 500),
  audience("megaphone", "확성기 로봇", "응원만 누적 1,000회", "legendary", 1000, { key: "megaphone", grade: "epic" }),
  audience("loudspeaker", "인간 확성기", "한 경기에서 응원만 10회", "rare", 10),
  audience("cheer-power", "응원의 힘", "응원한 레이서가 우승한 경기 10회", "rare", 10),
  audience("curse", "저주의 힘", "야유 후 관전 시간 3초 이내 해당 레이서가 탈락한 경기 10회", "epic", 10),
  audience("backfire", "역효과", "야유한 레이서 우승", "rare"),
  audience("together", "끝까지 함께", "연장전에서 베팅한 레이서에게 응원 후 우승 적중", "epic"),
  audience("regular", "관중석 터줏대감", "서로 다른 100경기에서 응원 또는 야유", "epic", 100),
  audience("golden-voice", "황금 목소리", "황금 응원 10회", "epic", 10),
  audience("broadcaster", "방송국 사장", "전광판 광고 10회 송출 완료", "epic", 10),
  attendance("newcomer", "신입 관전자", "첫 출석 보상 수령", "common"),
  attendance("weekly", "단골손님", "출석 보상 누적 7일", "common", 7),
  attendance("attendance", "개근왕", "출석 보상 30일 연속 수령", "epic", 30),
  attendance("hundred-days", "백일의 기적", "출석 보상 누적 100일", "epic", 100),
  attendance("view-rookie", "관전 입문", "서로 다른 경기 10회 관전", "common", 10),
  attendance("resident", "경기장 주민", "서로 다른 경기 100회 관전", "rare", 100),
  attendance("ghost", "유령 관전자", "서로 다른 경기 500회 관전", "epic", 500, { key: "ghost" }),
  attendance("witness", "산증인", "서로 다른 경기 1,000회 관전", "epic", 1000),
  collection("shopper", "첫 쇼핑", "첫 상점 구매", "common"),
  collection("collector", "수집가", "아바타 10종 보유", "rare", 10),
  collection("fashionista", "패셔니스타", "칭호 10종 보유", "rare", 10),
  collection("vip-customer", "VIP 고객", "전설 상품 첫 구매", "rare"),
  collection("full-set", "풀세트", "업적 아바타와 업적 칭호 동시 장착", "rare"),
  collection("saver", "저축왕", "잔액 100P 이상", "rare", 100),
  collection("bank", "걸어 다니는 은행", "잔액 1,000P 이상", "legendary", 1000),
  collection("golden-pig", "황금 돼지", "잔액 2,000P 이상", "legendary", 2000, { key: "golden-pig" }),
  collection("arcade", "오락실 주인", "다른 업적 50개 달성", "legendary", 50, { key: "arcade", name: "아케이드 머신" }),
  hidden("egg-rock", "계란으로 바위치기", "벽돌 출전 경기에서 달걀 우승 적중", "epic"),
  hidden("sliding", "미끄러지는 게 특기", "미끄러운 트랙 바나나 우승 적중", "rare"),
  hidden("swimmer", "오리는 물을 좋아해", "미끄러운 트랙 러버덕 우승 적중", "rare"),
  hidden("heavy", "무거운 건 못 참지", "난투전 벽돌 우승 적중", "rare"),
  hidden("speeding", "과속 단속", "초고속 트랙 미니카 우승 적중", "rare"),
  hidden("waterproof", "방수 불가", "선택한 스마트폰이 미끄러운 트랙에서 첫 탈락", "rare"),
  hidden("noodle-time", "3분은 너무 길어", "선택한 컵라면이 3초 이내 탈락", "rare"),
  hidden("rolling", "데굴데굴", "최고 강도 충돌 10회 이상을 겪은 테니스공 우승 적중", "epic"),
  hidden("taste", "취향 확실", "같은 레이서의 팬덤 아바타와 팬 또는 마스터 칭호를 장착한 채 해당 레이서 우승 적중", "epic"),
  hidden("secret", "비밀 수집가", "다른 히든 업적 5개 달성", "legendary", 5,
    { key: "rainbow-duck", name: "무지개 러버덕", appearanceId: "art-a67dc2" }),
  hidden("empty-track", "아무도 없었다", "전원 탈락으로 무효가 된 경기 관전", "epic", 1, { name: "유일한 목격자" }),
  hidden("close-call", "구사일생", "전원 탈락으로 무효가 된 경기에서 베팅 원금 반환", "legendary", 1,
    { key: "winged-ghost", name: "천사 유령", appearanceId: "art-e91c43" }),
  hidden("divine-aid", "하늘이 도왔다", "전원 탈락으로 반환된 베팅에 ALL-IN 접수 포함", "legendary", 1, { name: "신의 가호" }),
];

export const achievementById: ReadonlyMap<string, Achievement> = new Map(achievements.map(a => [a.id, a]));
export const rewardById: ReadonlyMap<string, AchievementReward> = new Map(
  achievements.map(({ rewards: [item] }) => [item.id, item]),
);
export const hiddenGoalByItem: ReadonlyMap<string, string> = new Map(
  achievements.filter(a => a.category === "hidden").map(a => [a.rewards[0].id, a.id]),
);
assert.equal(achievements.length, 115);
assert.equal(achievementById.size, achievements.length);
assert.equal(rewardById.size, achievements.length);

export function visibleAchievements(completed: ReadonlySet<string>) {
  return achievements.map(a => a.category === "hidden" && !completed.has(a.id)
    ? { category: "hidden", locked: true } as const
    : a);
}
