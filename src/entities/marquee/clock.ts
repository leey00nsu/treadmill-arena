import type { marqueeState } from "../../shared/db/schema";
import { MARQUEE_DURATION_MS, type MarqueeEstimate } from "../../shared/marquee";

export const HEARTBEAT_LIMIT_MS = 3000;
export type Pulse = { workerId: string; stopping?: boolean; interrupted?: boolean };

type Clock = Pick<typeof marqueeState.$inferSelect, "workers" | "observedAt" | "checkpointAt">;

export function sampleClock(state: Clock, sample: Date, pulse?: Pulse, realMs = +sample) {
  const now = Math.max(+sample, state.observedAt?.getTime() ?? 0);
  const previous = Object.entries(state.workers);
  // A game jump spends airtime but cannot expire a worker lease.
  const workers = pulse?.interrupted ? {} : Object.fromEntries(previous.filter(([, at]) => realMs - at <= HEARTBEAT_LIMIT_MS));
  const continuous = Object.keys(workers).length > 0;
  // Web reads can project a live interval, but never move its persisted
  // checkpoint or renew a heartbeat. An expired interval resumes unchanged.
  const elapsed = continuous && state.checkpointAt ? now - +state.checkpointAt : 0;
  if (pulse?.stopping) delete workers[pulse.workerId];
  else if (pulse) workers[pulse.workerId] = realMs;
  const paused = !Object.keys(workers).length;
  const interrupted = previous.length > 0 && !continuous;
  const wasPaused = previous.length === 0;
  const changed = interrupted || paused !== wasPaused;
  return { now, workers, elapsed, paused, changed };
}

export function estimate(now: number, paused: boolean, remainingMs: number | null, ahead: number): MarqueeEstimate {
  const waitMs = (remainingMs ?? 0) + ahead * MARQUEE_DURATION_MS;
  return { position: paused || waitMs ? ahead + 1 : null, waitMs, startsAtMs: paused ? null : now + waitMs };
}
