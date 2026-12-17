import { isPublicNickname } from "../../entities/player-profile/policy";
import { CHEER_LIFETIME_MS, isPhrase, reactionKind, type CheerEvent } from "../../shared/cheers";
import type { AudienceState } from "./audience";
import type { Rect } from "./labels";
import type { ArenaView } from "./camera";
import type { SeatProjection } from "./spectators";
import { raceDelay, serverTimeAt, type ArenaSync } from "./sync";

const STEP_MS = 125;
const JUMP_MS = 4 * STEP_MS;

// Older streams carry only the sender key. Never substitute a name from the current viewer.
type Bubble = Omit<CheerEvent, "nickname"> & { nickname?: string; started: number; until: number; name: string };

// The projection is already on the boundary for hidden seats and the waiting area.
export function bubblePosition(point: SeatProjection, width: number, height: number, w: number, h: number,
  beltHalfWidth?: number, self?: { x: number; y: number; size: number },
  mode: ArenaView["mode"] = beltHalfWidth === undefined ? "front" : "top", seatBounds?: Rect) {
  // A visible seat keeps its bubble in the side aisle, even at the apex of a jump.
  const aisle = !point.edge && beltHalfWidth !== undefined ? Math.floor(width / 2 - beltHalfWidth - 12) : 0;
  const side = aisle >= 72 && Math.abs(point.x - width / 2) > (beltHalfWidth ?? 0);
  const gap = self ? self.size / 2 + 12 : 0;
  // Reserve a horizontal slot on the same boundary for the two-line bubble.
  const horizontal = point.y <= 1 || point.y >= height - 1;
  const frontBoundary = mode === "front" && point.edge && !horizontal;
  const boundary = point.edge && (horizontal || frontBoundary || beltHalfWidth !== undefined);
  const room = self && boundary ? Math.floor(Math.max(self.x, width - self.x) - gap - 6) : undefined;
  const anchor = point.restingY ?? point.y;
  // In the back row even a pinned label can cover the jumper. Use a side tail.
  const beside = mode === "front" && !point.edge && anchor - point.size * 0.62 < h + 5;
  const clearance = Math.ceil(point.size / 2) + 11;
  // In a short landscape viewport the overhead margin is less than two lines.
  if (point.edge && beltHalfWidth !== undefined && height < 192) {
    const limit = Math.floor(width / 2 - beltHalfWidth - 12);
    const right = self ? self.x <= width / 2 : point.x > width / 2;
    const left = right ? width - 6 - Math.min(w, limit) : 6;
    const top = point.y < height / 2 ? 6 : height - h - 6;
    return { left, top, below: false, maxWidth: limit, tail: 0 };
  }
  // A top-row sender with the local seat directly below uses the clear strip above the belt.
  const topRow = side && height >= 192 && anchor < h + 6 && self &&
    Math.abs(self.x - point.x) < gap && self.y < anchor + point.size + h + 22;
  if (beside || topRow) {
    // Keep the centre seat on one side while it leans.
    const top = topRow ? 5 : Math.max(4, Math.min(point.y - h / 2, self ? self.y - h - 6 : Infinity));
    const avoid = self && top < self.y + self.size + 20 && top + h > self.y - 6;
    const leftRoom = avoid && self.x < point.x - clearance ? self.x + gap : 6;
    const rightRoom = avoid && self.x > point.x + clearance ? self.x - gap : width - 6;
    const right = rightRoom - point.x - clearance;
    const leftSpace = point.x - leftRoom - clearance;
    const toRight = right + point.size / 2 >= leftSpace;
    // A neighbouring local seat can leave less room than the reaction icon and one word.
    // Use the open space beyond both seats, keeping the pointer on the sender's side.
    if (self && Math.max(right, leftSpace) < 84) {
      const start = Math.max(self.x + gap, point.x + clearance);
      const end = Math.min(self.x - gap, point.x - clearance);
      const useRight = width - start >= end;
      const limit = Math.floor((useRight ? width - start : end) - 6);
      const left = useRight ? start : end - Math.min(w, limit);
      return { left, top, below: false, maxWidth: limit, tail: 0, sideTail: useRight ? "left" : "right" };
    }
    const limit = Math.floor(toRight ? right : leftSpace);
    const size = Math.min(w, limit);
    const left = toRight ? point.x + clearance : point.x - clearance - size;
    return { left, top, below: false, maxWidth: limit,
      tail: 0, sideTail: toRight ? "left" : "right" };
  }
  const maxWidth = side ? aisle : room;
  const boxWidth = Math.min(w, maxWidth ?? w);
  const minX = side && point.x > width / 2 ? width - aisle - 6 : 6;
  const maxX = side && point.x < width / 2 ? aisle + 6 : width - 6;
  let left = Math.max(minX, Math.min(maxX - boxWidth, point.x - boxWidth / 2));
  // In front view keep the tail above the seat, even when a jump uses up the headroom.
  const frontSeat = mode === "front" && !point.edge;
  const minTop = frontSeat ? 4 : 6;
  let below = !frontSeat && !point.edge && anchor - point.size * 0.62 < h + 18;
  const y = point.edge ? point.y - h / 2 : below ? point.y + point.size + 10 : point.y - h - 10;
  let top = Math.max(minTop, Math.min(height - h - 6, y));
  // In overhead view a lateral indicator can be wider than the side aisle.
  const overTrack = !side && beltHalfWidth !== undefined &&
    left < width / 2 + beltHalfWidth + 5 && left + boxWidth > width / 2 - beltHalfWidth - 5;
  if (point.edge && seatBounds && left < width * seatBounds.right + 5 &&
    left + boxWidth > width * seatBounds.left - 5 && top < height * seatBounds.bottom + 5 &&
    top + h > height * seatBounds.top - 5) {
    const above = height * seatBounds.top, under = height * (1 - seatBounds.bottom);
    const preferTop = point.y <= height / 2;
    const useTop = Math.min(above, under) >= h + 11 ? preferTop : above >= under;
    top = useTop ? 6 : height - h - 6;
  }
  if (frontBoundary) top = 6;
  if (overTrack) {
    const upper = point.edge ? point.y <= height / 2 : anchor >= h + 16;
    top = upper ? 6 : height - h - 6;
    if (!point.edge) below = !upper;
  }
  if (self && left < self.x + gap && left + boxWidth > self.x - gap) {
    const above = self.y - h - 12;
    const under = self.y + self.size + 25;
    if (top > above && top < under) {
      const before = self.x - gap - boxWidth;
      const after = self.x + gap;
      if (frontSeat) {
        top = Math.max(minTop, above);
      } else if (point.edge && boundary) {
        left = before >= 6 && (point.x < self.x || after + boxWidth > width - 6) ? before : after;
      } else {
        // Keep visible labels in their aisle and lateral indicators on their edge.
        const preferAbove = point.edge ? anchor <= self.y + self.size / 2 : !below || anchor < self.y - 2;
        const useAbove = above >= 6 && (under + h > height - 6 || preferAbove);
        top = Math.max(6, Math.min(height - h - 6, useAbove ? above : under));
        if (!point.edge) below = top > point.y;
      }
    }
  }
  return { left, top, below, maxWidth, tail: Math.max(7, Math.min(boxWidth - 7, point.x - left)) };
}

export class CheerBoard {
  private sequence = 0;
  private members = new Set<string>();
  private bubbles: Bubble[] = [];
  private bySender = new Map<string, Bubble>();
  private reduced = false;
  private suppressedThrough = 0;
  private motionAt = -Infinity;
  private sync?: ArenaSync;
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private now = () => performance.now()) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.bubbles;

  private update(next: Bubble[]) {
    clearTimeout(this.timer);
    this.bubbles = next;
    this.bySender.clear();
    for (const bubble of next) this.bySender.set(bubble.senderKey, bubble);
    if (next.length) {
      const until = next.reduce((min, item) => Math.min(min, item.until), Infinity);
      if (Number.isFinite(until)) this.timer = setTimeout(() => this.update(this.live()), Math.ceil(until - this.now()));
    }
    for (const listener of this.listeners) listener();
  }

  setAudience(state: AudienceState | null) {
    this.members = new Set(state?.members.map(member => member.key));
    const next = this.live();
    if (next.length !== this.bubbles.length) this.update(next);
  }

  private live() {
    const now = this.now();
    return this.bubbles.filter(item => item.until > now && this.members.has(item.senderKey));
  }

  setReduced(value: boolean) {
    this.reduced = value;
    if (value) this.suppressedThrough = this.sequence;
  }

  // Both arcs and their pixel bursts use the original server acceptance.
  // A delayed seat assignment can only show what is left of that animation.
  motion(key: string, at: number) {
    this.motionAt = Math.max(this.motionAt, at);
    const item = this.bySender.get(key);
    if (this.reduced || !item || item.sequence <= this.suppressedThrough || this.motionAt >= item.until) return;
    const age = this.sync?.snapshot.clock
      ? serverTimeAt(this.sync, this.motionAt) - Date.parse(item.serverTime) : this.motionAt - item.started;
    if (age < 0 || age >= 2 * JUMP_MS) return;
    const burst = Math.floor((age % JUMP_MS) / STEP_MS);
    const t = burst / 4;
    return { lift: 0.62 * 4 * t * (1 - t), burst };
  }

  receive(value: unknown, sync: ArenaSync, openedAt = -Infinity) {
    const event = value as CheerEvent;
    const race = sync.snapshot;
    if (!event || event.golden || race.status !== "RACING" || race.raceId !== event.raceId ||
        !Number.isSafeInteger(event.sequence) || event.sequence <= this.sequence ||
        !this.members.has(event.senderKey) ||
        (event.nickname !== undefined && !isPublicNickname(event.nickname)) ||
        !isPhrase(event.phrase) ||
        typeof event.serverTime !== "string") return false;
    const entry = race.entries.find(item => item.racerId === event.racerId);
    const now = this.now();
    const serverNow = serverTimeAt(sync, now);
    const accepted = Date.parse(event.serverTime);
    const ends = Date.parse(race.raceEndsAt);
    const age = Math.max(0, serverNow - accepted);
    if (!entry || !Number.isFinite(age) || age >= CHEER_LIFETIME_MS ||
        accepted < openedAt || accepted < Date.parse(race.raceStartsAt) || accepted >= ends || serverNow >= ends) return false;
    this.sequence = event.sequence;
    if (this.reduced) this.suppressedThrough = this.sequence;
    const started = now - age;
    this.sync = sync;
    const until = now + raceDelay(sync, Math.min(CHEER_LIFETIME_MS - age, ends - serverNow));
    this.update([...this.live(), { ...event, name: entry.name, started, until }]);
    return reactionKind(event.phrase);
  }

  reconcile(sync: ArenaSync) {
    if (!this.bubbles.length || sync.snapshot.status !== "RACING") return;
    const now = this.now();
    const serverNow = serverTimeAt(sync, now);
    const ends = Date.parse(sync.snapshot.raceEndsAt);
    this.sync = sync;
    const corrected = this.bubbles.map(item => {
      if (sync.snapshot.clock) {
        const end = Math.min(Date.parse(item.serverTime) + CHEER_LIFETIME_MS, ends);
        return { ...item, until: now + raceDelay(sync, end - serverNow) };
      }
      const started = Math.min(item.started, now - Math.max(0, serverNow - Date.parse(item.serverTime)));
      const until = Math.min(item.until, started + CHEER_LIFETIME_MS, now + ends - serverNow);
      return { ...item, started, until };
    });
    this.update(corrected.filter(item => item.until > now));
  }

  clear() {
    this.sequence = this.suppressedThrough = 0;
    this.motionAt = -Infinity;
    this.sync = undefined;
    if (this.bubbles.length) this.update([]);
  }
}
