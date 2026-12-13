import type { Equipment } from "../collection/types";

export { nicknameError, isPublicNickname } from "../../shared/nickname/policy";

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
