import { isPhrase, isPositivePhrase, type Phrase, type PositivePhrase } from "../cheers";
import { MAX_SPECTATORS } from "./crowd";

export const sections = { all: "전체", front: "정면", left: "왼쪽", right: "오른쪽" };
export type ReactionTarget = "random" | "bet" | number[];
export type ReactionAction = {
  action: "reaction"; raceId: string; count: number; section: keyof typeof sections;
  target: ReactionTarget; intervalMs: number;
} & (
  | { op: "send"; message: Phrase | number }
  | { op: "golden"; message: PositivePhrase | "random" }
);

function integer(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function isReactionRequest(body: Record<string, unknown>, uuid: RegExp) {
  const { raceId, count, section, target, message, intervalMs } = body;
  return Object.keys(body).length === 9 && (body.op === "golden"
    ? message === "random" || isPositivePhrase(message)
    : body.op === "send" && (isPhrase(message) || integer(message, 0, 100))) &&
    typeof raceId === "string" && uuid.test(raceId) && integer(count, 1, MAX_SPECTATORS) &&
    typeof section === "string" && Object.hasOwn(sections, section) &&
    (target === "random" || target === "bet" || (Array.isArray(target) && target.length > 0 &&
      target.length <= 10 && new Set(target).size === target.length && target.every(n => integer(n, 1, 10)))) &&
    (intervalMs === 0 || integer(intervalMs, 250, 10000));
}
