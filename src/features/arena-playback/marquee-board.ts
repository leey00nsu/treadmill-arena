import { MARQUEE_DURATION_MS, newerMarquee, type MarqueeEvent } from "../../shared/marquee";
import { MARQUEE_MAX_LENGTH, marqueeLength } from "../../shared/marquee-input";

export const DEFAULT_MARQUEE = "Treadmill Arena";

function valid(value: unknown): value is MarqueeEvent {
  const event = value as MarqueeEvent;
  if (!event || !Number.isSafeInteger(event.revision) || event.revision < 0 ||
      !Number.isSafeInteger(event.serverTimeMs) || typeof event.paused !== "boolean") return false;
  if (event.clock && (!Number.isSafeInteger(event.clock.version) || !Number.isSafeInteger(event.clock.raceMs) ||
      ![0, 1, 2].includes(event.clock.rate))) return false;
  const ad = event.active;
  if (ad === null) return true;
  return !!ad && typeof ad.nickname === "string" && !!ad.nickname && ad.nickname.length <= 64 &&
    (ad.title === null || (typeof ad.title === "string" && ad.title.length <= 128)) &&
    typeof ad.message === "string" && !!ad.message.trim() && ad.message.length <= 512 &&
    marqueeLength(ad.message) <= MARQUEE_MAX_LENGTH && Number.isSafeInteger(ad.remainingMs) &&
    ad.remainingMs > 0 && ad.remainingMs <= MARQUEE_DURATION_MS &&
    (event.paused ? ad.endsAtMs === null : ad.endsAtMs === event.serverTimeMs + ad.remainingMs);
}

// One cursor per arena subscription, independent of race ids and scene lifetimes.
export class MarqueeBoard {
  private latest?: MarqueeEvent;
  private connected = false;
  private receivedAt = 0;
  private through = -Infinity;

  private lastStart = -Infinity;
  private pendingStart = false;

  receive(value: unknown, at: number, visible = true) {
    if (!valid(value)) return;
    // A reconnect while frozen receives exactly the same revision and timestamp.
    const baseline = !this.connected && value.revision === this.latest?.revision &&
      value.serverTimeMs === this.latest.serverTimeMs && value.clock?.version === this.latest.clock?.version;
    if (!baseline && !newerMarquee(this.latest, value)) return;
    const start = value.active?.startedAtMs;
    if (start === undefined || !Number.isSafeInteger(start) || start < 0 || start > value.serverTimeMs) {
      // A later update that fills in a missing start must not replay an ad already on screen.
      if (value.active) this.lastStart = Math.max(this.lastStart, value.serverTimeMs);
      this.pendingStart = false;
    } else {
      // The first frame is a silent baseline. Queue revisions can arrive before the first draw.
      if (start > this.lastStart) this.pendingStart = this.connected;
      if (!visible || value.paused || start < this.lastStart || (value.clock && start < value.clock.raceMs)) this.pendingStart = false;
      this.lastStart = Math.max(this.lastStart, start);
    }
    this.latest = value;
    this.receivedAt = at;
    this.connected = true;
  }

  clear() {
    // Require a fresh frame after reconnect, retaining the high-water mark.
    this.connected = false;
    this.pendingStart = false;
  }

  // Both surfaces consume only the frame they actually drew. The visual grace period is silent.
  consumeStart(ad: MarqueeEvent["active"], visible: boolean) {
    if (!this.pendingStart || !ad || ad !== this.latest?.active) return false;
    this.pendingStart = false;
    return visible && ad.endsAtMs !== null && this.through < ad.endsAtMs;
  }

  current(serverTime: number, at: number, clock?: MarqueeEvent["clock"]) {
    const frame = this.latest;
    if (!this.connected || !frame) return null;
    // Race and sign polls run independently. Never extrapolate a new pause
    // with an older running clock, or let wall time consume frozen airtime.
    if (frame.clock) {
      const newer = clock && clock.version >= frame.clock.version;
      this.through = Math.max(frame.serverTimeMs, newer ? serverTime
        : frame.serverTimeMs + (at - this.receivedAt) * frame.clock.rate);
      if (newer && frame.active?.startedAtMs !== undefined && frame.active.startedAtMs < clock.raceMs) {
        this.pendingStart = false;
      }
    } else {
      this.through = Math.max(this.through, serverTime, frame.serverTimeMs + at - this.receivedAt);
    }
    if (frame.paused || frame.active?.endsAtMs == null) return null;
    // Allow two 200ms polls plus transport jitter to swap directly to the next sign.
    // Never prolong the final sign or retain anything on disconnect.
    const graceMs = frame.hasNext === true ? 500 : 0;
    return this.through < frame.active.endsAtMs + graceMs ? frame.active : null;
  }
}
