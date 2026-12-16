import type { races } from "../../shared/db/schema";
import { DISPLAY_MS } from "../../shared/replay/timing";

export const BETTING_MS = 60_000;
export { DISPLAY_MS };

export type RaceState = Pick<typeof races.$inferSelect,
  "id" | "status" | "bettingEndsAt" | "attempt" | "attemptExpiresAt" |
  "raceStartsAt" | "raceEndsAt" | "finishedAt" | "cancelledAt"
> & { privatePreparation?: boolean; fixedStart?: boolean };

export type Attempt = { raceId: string; attempt: 1 | 2; expiresAt: Date };

type Transition =
  | { kind: "wait" | "schedule" | "start" }
  | { kind: "claim"; attempt: 1 | 2; expiresAt: Date }
  | { kind: "publish"; publishedAt: number; startsAt: Date }
  | { kind: "cancel"; reason: "PREPARATION_FAILED" | "PREPARATION_TIMEOUT" }
  | { kind: "finish"; scheduleNext: boolean };

const wait = { kind: "wait" } as const;

// 만료 정각에는 기존 시도의 응답만 채택하고 새 시도는 만료 전에만 시작한다.
export function nextTransition(
  race: RaceState | undefined,
  now: number,
  response?: Attempt & { success: boolean },
): Transition {
  if (response) {
    if (!race || race.id !== response.raceId || race.status !== "LOCKED" || race.raceStartsAt ||
      race.attempt !== response.attempt || race.attemptExpiresAt?.getTime() !== response.expiresAt.getTime() ||
      now < race.bettingEndsAt.getTime() || now > response.expiresAt.getTime()) return wait;

    if (response.success) {
      const publishedAt = Math.ceil(now);
      const start = race.fixedStart ? race.bettingEndsAt.getTime() + 4000 : publishedAt + 3500;
      return { kind: "publish", publishedAt, startsAt: new Date(start) };
    }
    if (response.attempt === 2) return { kind: "cancel", reason: "PREPARATION_FAILED" };
  }

  if (!race) return { kind: "schedule" };
  const terminalAt = race.finishedAt ?? race.cancelledAt;
  if (terminalAt) return now >= terminalAt.getTime() + DISPLAY_MS ? { kind: "schedule" } : wait;

  if (race.raceStartsAt && race.raceEndsAt) {
    const end = race.raceEndsAt.getTime();
    if (now >= end) return { kind: "finish", scheduleNext: now >= end + DISPLAY_MS };
    return race.status === "LOCKED" && now >= race.raceStartsAt.getTime() ? { kind: "start" } : wait;
  }

  const close = race.bettingEndsAt.getTime();
  if (now < close || (!response && race.attemptExpiresAt && now <= race.attemptExpiresAt.getTime())) return wait;
  if (race.privatePreparation) {
    const end = close + 2000;
    // Both publication attempts share one deadline. A restart alone is not
    // evidence that an outstanding PUT failed.
    if (now < end && (race.attempt === 0 || (response && race.attempt === 1))) {
      return { kind: "claim", attempt: race.attempt === 0 ? 1 : 2, expiresAt: new Date(end) };
    }
    return { kind: "cancel", reason: "PREPARATION_TIMEOUT" };
  }
  if (race.attempt === 0 && now < close + 4000) {
    return { kind: "claim", attempt: 1, expiresAt: new Date(close + 4000) };
  }
  if (race.attempt < 2 && now < close + 14_000) {
    return { kind: "claim", attempt: 2, expiresAt: new Date(close + 14_000) };
  }
  return { kind: "cancel", reason: "PREPARATION_TIMEOUT" };
}
