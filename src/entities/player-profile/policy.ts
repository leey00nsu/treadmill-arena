import type { Equipment } from "../collection/types";

const reserved = ["운영자", "관리자", "운영진", "admin", "moderator"];
const prohibited = ["시발", "씨발", "개새끼", "병신", "fuck", "shit"];

export function nicknameError(nickname: string) {
  // Check the raw input before case conversion (e.g. K lowercases to ASCII k).
  if (!/^[가-힣A-Za-z0-9]{2,10}$/.test(nickname)) return "INVALID_NICKNAME";
  const lower = nickname.toLowerCase();
  if (reserved.some(word => lower.includes(word))) return "RESERVED_NICKNAME";
  if (prohibited.some(word => lower.includes(word))) return "PROHIBITED_NICKNAME";
}

export function publicProfile({ nickname }: { nickname: string }, equipment?: Equipment) {
  const avatar = equipment?.avatar ?? "default";
  return { nickname, avatar, ...(equipment?.title ? { title: equipment.title } : {}) };
}

export function nextChangeAt(changedAt: Date | null) {
  return changedAt && new Date(changedAt.getTime() + 168 * 60 * 60 * 1000);
}

export function nicknameChange(
  current: { nickname: string; changedAt: Date | null }, nickname: string, now: Date,
) {
  if (current.nickname === nickname) return "unchanged";
  const next = nextChangeAt(current.changedAt);
  return next && now < next ? "cooldown" : "allowed";
}
