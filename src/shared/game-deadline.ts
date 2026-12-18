import { useCallback, useSyncExternalStore } from "react";
import { raceTime } from "./replay/timing";

type Clock = { sampleMs: number; rate: number; version?: number };
type Sample = Clock & { raceMs: number; realMs: number };
let sample: Sample | undefined;
const listeners = new Set<() => void>();

// The panel already receives the DB sample in every tab, including when collapsed.
// Game deadlines and snapshots follow this clock. Session and network timers stay on wall time.
export function syncGameTime(gameMs: number, { sampleMs, rate, version }: Clock) {
  if (sample && sampleMs < sample.sampleMs) return;
  sample = { raceMs: gameMs, rate, sampleMs, version: version ?? sample?.version, realMs: performance.now() };
  for (const update of [...listeners]) update();
}

function subscribeClock(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export function watchClockChanges(notify: () => void) {
  let version = sample?.version;
  return subscribeClock(() => {
    const previous = version;
    version = sample?.version;
    if (previous !== undefined && previous !== version) notify();
  });
}

export function gameTime(fallback: number) {
  return sample ? raceTime(sample, performance.now()) : fallback;
}

// Refresh a projected queue on clock changes, without polling on every sample.
export function useGameClockVersion() {
  return useSyncExternalStore(subscribeClock, () => sample?.version, () => undefined);
}

export function deadlineDelay(end: number, now: number, rate: number) {
  return end <= now ? 0 : rate ? Math.ceil((end - now) / rate) : Infinity;
}

export function watchGameDeadline(end: number, notify: () => void, serverNow?: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let elapsed = false;
  const start = performance.now();
  function update() {
    clearTimeout(timer);
    const now = sample ? raceTime(sample, performance.now())
      : serverNow === undefined ? Date.now() : serverNow + performance.now() - start;
    const delay = deadlineDelay(end, now, sample?.rate ?? 1);
    if (delay > 0 && Number.isFinite(delay)) {
      timer = setTimeout(update, Math.min(delay, 2_147_483_647));
    }
    // A pause can arrive after the previous running estimate crossed the boundary.
    if (elapsed !== (delay === 0)) {
      elapsed = delay === 0;
      notify();
    }
  }
  const unsubscribe = subscribeClock(update);
  update();
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}

export function useGameDeadline(deadline: string | null) {
  const end = deadline ? Date.parse(deadline) : Infinity;
  const subscribe = useCallback((notify: () => void) =>
    Number.isFinite(end) ? watchGameDeadline(end, notify) : () => {}, [end]);
  return useSyncExternalStore(subscribe,
    () => end <= (sample ? raceTime(sample, performance.now()) : Date.now()), () => false);
}
