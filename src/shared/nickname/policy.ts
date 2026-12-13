const reserved = ["운영자", "관리자", "운영진", "admin", "moderator"];
const prohibited = ["시발", "씨발", "개새끼", "병신", "fuck", "shit"];

export function nicknameError(nickname: string) {
  // Check the raw input before case conversion (e.g. K lowercases to ASCII k).
  if (!/^[가-힣A-Za-z0-9]{2,10}$/.test(nickname)) return "INVALID_NICKNAME";
  return blockedWord(nickname);
}

function blockedWord(nickname: string) {
  const lower = nickname.toLowerCase();
  if (reserved.some(word => lower.includes(word))) return "RESERVED_NICKNAME";
  if (prohibited.some(word => lower.includes(word))) return "PROHIBITED_NICKNAME";
}

const adjectives = [
  "용감한", "다정한", "재빠른", "신나는", "즐거운", "당당한", "씩씩한", "행복한",
  "든든한", "명랑한", "똑똑한", "힘찬", "멋진", "귀여운", "활기찬", "졸린",
];
const animals = ["수달", "토끼", "다람쥐", "고양이", "호랑이", "여우", "펭귄", "돌고래"];
const plants = ["소나무", "장미", "단풍", "동백", "대나무", "개나리", "라일락", "민들레"];
const nouns = [...animals, ...plants];

export function drawAlias(random: (limit: number) => number) {
  const stem = adjectives[random(adjectives.length)] + nouns[random(nouns.length)];
  return stem + "#" + String(random(1000)).padStart(3, "0");
}

export function isPublicNickname(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (!nicknameError(value) || /^관객#\d{8}$/.test(value)) return true;
  const stem = /^([가-힣]{2,6})#\d{3}$/.exec(value)?.[1];
  return !!stem && !blockedWord(value) &&
    adjectives.some(word => stem.startsWith(word) && nouns.includes(stem.slice(word.length)));
}
