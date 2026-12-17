import { isPositivePhrase, type GoldenCheerEvent } from "../../shared/cheers";
import { isPublicNickname } from "../../shared/nickname/policy";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import type { AudienceSeat } from "./audience";
import type { SeatedAudience } from "./seating";
import { goldenPlacements, goldenPointer, type GoldenSize, type GoldenTarget } from "./golden-layout";
import type { GoldenAttempt } from "./golden-send";
import type { Rect } from "./labels";
import type { RenderedFrame } from "./scene";
import { serverTimeAt, type ArenaSync } from "./sync";
import type { SeatProjection } from "./spectators";

export const GOLDEN_LIFETIME_MS = 4000;
type Appearance = Pick<GoldenCheerEvent, "nickname" | "avatar" | "title">;
type Identity = Pick<GoldenCheerEvent, "publicId" | "senderKey">;
export type GoldenBubble = Pick<GoldenCheerEvent, "racerId" | "phrase"> & Identity & Appearance & {
  id: string; name: string; self: boolean; section: AudienceSeat["section"];
};
type Entry = { item: GoldenBubble; remainingMs: number; arrival: number; started: number; acceptedAt: number };
type Frame = Pick<RenderedFrame, "width" | "height" | "projectSeat" | "at"> & {
  blocked: readonly Rect[];
  allowDock?: boolean;
  reactionSize?: GoldenSize;
  measure: (id: string, edge: SeatProjection["edge"]) => GoldenSize | undefined;
};

function key({ senderKey, publicId }: Identity) {
  return publicId + ":" + senderKey;
}

function isGolden(value: unknown): value is GoldenCheerEvent {
  const event = value as GoldenCheerEvent;
  return event?.golden === true && typeof event.senderKey === "string" && !!event.senderKey &&
    typeof event.publicId === "string" && /^[\da-f]{64}$/.test(event.publicId) &&
    Number.isSafeInteger(event.sequence) && event.sequence > 0 && typeof event.serverTime === "string" &&
    isPositivePhrase(event.phrase) && isPublicNickname(event.nickname) &&
    typeof event.avatar === "string" && (event.title === null || typeof event.title === "string");
}

// One board per arena subscription, independent of the free CheerBoard.
// Only the head of each section needs a DOM node for measurement.
export class GoldenBoard {
  private race?: RaceSnapshot;
  private clock?: ArenaSync;
  private pendingAnchor?: number;
  private seen = new Set<string>();
  private sectionFor?: SeatedAudience["getSection"];
  private queues = new Map<GoldenBubble["section"], Entry[]>();
  private heads: Entry[] = [];
  private startOrder = 0;
  private visible: Entry[] = [];
  private lastAt = -Infinity;
  private items: readonly GoldenBubble[] = [];
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.items;

  setAudience(audience: Pick<SeatedAudience, "getSection">) {
    this.sectionFor = audience.getSection;
  }

  private publish() {
    this.heads = Array.from(this.queues.values(), queue => queue[0]).sort((a, b) =>
      Number(b.item.self) - Number(a.item.self) || a.arrival - b.arrival);
    const next = this.heads.map(e => e.item);
    if (next.length === this.items.length && next.every((item, i) => this.items[i] === item)) return;
    this.items = next;
    for (const listener of this.listeners) listener();
  }

  sync(race: RaceSnapshot, sync?: ArenaSync) {
    if (race.clock?.version !== this.race?.clock?.version) this.pendingAnchor = race.clock?.raceMs;
    this.clock = race.clock ? sync : undefined;
    const changed = this.race?.raceId !== race.raceId;
    this.race = race;
    if (changed) this.seen.clear();
    if (changed || (race.status !== "RACING" && race.status !== "RESULT")) return this.clear();
    return [];
  }

  // Disconnect discards the queue but remembers seen IDs until the next race.
  clear() {
    const stopped = this.visible.map(e => e.item.id);
    this.visible = [];
    this.queues.clear();
    this.startOrder = 0;
    this.lastAt = -Infinity;
    this.pendingAnchor = undefined;
    this.publish();
    return stopped;
  }

  private enqueue(input: Identity & Appearance & Pick<GoldenCheerEvent, "phrase" | "racerId">, self: boolean, acceptedAt = -Infinity) {
    const id = key(input);
    const race = this.race;
    if (!race || !("entries" in race) || this.seen.has(id)) return false;
    const target = race.entries.find(e => e.racerId === input.racerId);
    if (!target) return false;
    const { senderKey, publicId, nickname, avatar, title, racerId, phrase } = input;
    // Freeze the logical section now. Later camera and roster changes affect only the pointer.
    const section = this.sectionFor?.(senderKey) ?? "front";
    const item = { id, section, senderKey, publicId, nickname, avatar, title, racerId, phrase, self, name: target.name };
    const entry = { item, acceptedAt, remainingMs: GOLDEN_LIFETIME_MS, arrival: this.seen.size, started: 0 };
    const queue = this.queues.get(section) ?? [];
    this.seen.add(id);
    if (self) queue.unshift(entry);
    else queue.push(entry);
    this.queues.set(section, queue);
    if (queue[0] === entry) this.publish();
    return true;
  }

  optimistic({ request, publicId, senderKey }: GoldenAttempt, appearance: Appearance) {
    if (this.race?.status !== "RACING" || this.race.raceId !== request.raceId) return false;
    return this.enqueue({ ...appearance, senderKey, publicId, racerId: request.racerId, phrase: request.phrase }, true);
  }

  receive(value: unknown, openedAt: number) {
    const race = this.race;
    if (!race || (race.status !== "RACING" && race.status !== "RESULT") ||
        !isGolden(value) || value.raceId !== race.raceId) return false;
    const at = Date.parse(value.serverTime);
    if (!(at >= openedAt && at >= Date.parse(race.raceStartsAt) && at < Date.parse(race.raceEndsAt))) return false;
    // Reconcile a live preview without changing its position, clock or audio.
    const own = this.heads.find(e => e.item.self && e.item.id === key(value));
    if (own) {
      const { nickname, avatar, title } = value;
      if (nickname !== own.item.nickname || avatar !== own.item.avatar || title !== own.item.title) {
        own.item = { ...own.item, nickname, avatar, title };
        this.publish();
      }
      return false;
    }
    if (race.clock && at < race.clock.raceMs) {
      if (at + GOLDEN_LIFETIME_MS <= race.clock.raceMs) return false;
      this.pendingAnchor = race.clock.raceMs;
    }
    return this.enqueue(value, false, at);
  }

  private remove(entry: Entry) {
    const { section } = entry.item;
    const queue = this.queues.get(section)!;
    // The previous frame may still be visible when a preview takes the lead.
    queue.splice(queue.indexOf(entry), 1);
    if (!queue.length) this.queues.delete(section);
  }

  cancel(attempt: GoldenAttempt) {
    const id = key(attempt);
    if (attempt.request.raceId !== this.race?.raceId) return;
    const entry = this.heads.find(e => e.item.self && e.item.id === id);
    if (!entry) return;
    this.remove(entry);
    this.visible = this.visible.filter(e => e !== entry);
    this.publish();
    return id;
  }

  // Normal rendering charges only visible heads. A game jump may cross
  // several slots in that section. Skip past starts without emitting cues.
  private advance(at: number) {
    const now = Math.max(this.lastAt, this.clock ? serverTimeAt(this.clock, at) : at);
    let changed = false;
    const anchor = this.pendingAnchor;
    this.pendingAnchor = undefined;
    // A jump may also arrive between the SSE delivery and the first paint.
    const missed = anchor === undefined ? [] : this.heads.filter(e =>
      !e.started && Number.isFinite(e.acceptedAt) && e.acceptedAt < anchor);
    for (const entry of missed.length ? [...this.visible, ...missed] : this.visible) {
      let head: Entry | undefined = entry;
      let from = entry.started ? this.lastAt : entry.acceptedAt;
      while (head) {
        const start = this.clock ? Math.max(from, head.acceptedAt) : from;
        head.remainingMs -= Math.max(0, now - start);
        if (head.remainingMs > 0) {
          if (start < now && !head.started) head.started = ++this.startOrder;
          break;
        }
        from = now + head.remainingMs;
        const queue = this.queues.get(head.item.section);
        const jumped = anchor !== undefined && anchor > from;
        const next: Entry | undefined = jumped && queue?.[0] === head ? queue[1] : undefined;
        this.remove(head);
        changed = true;
        head = next;
      }
    }
    this.lastAt = now;
    if (changed) this.publish();
  }

  pause(at: number) {
    this.advance(at);
    const stopped = this.visible.map(e => e.item.id);
    this.visible = [];
    return stopped;
  }

  draw(frame: Frame) {
    this.advance(frame.at);
    const targets: (GoldenTarget & { entry: Entry })[] = [];
    for (const entry of this.heads) {
      const { id, senderKey } = entry.item;
      const point = frame.projectSeat(senderKey);
      const size = frame.measure(id, point ? point.edge : "waiting");
      if (!size || !(size.width > 0 && size.height > 0)) continue;
      targets.push({ entry, ...size, point });
    }
    // A previously displayed head resumes ahead of a new one, even when the
    // latter arrived earlier but did not fit. Preserve arrival order for ties.
    targets.sort(({ entry: a }, { entry: b }) => Number(b.item.self) - Number(a.item.self) ||
      (a.started || Number.MAX_SAFE_INTEGER) - (b.started || Number.MAX_SAFE_INTEGER) || a.arrival - b.arrival);
    const first = targets[0]?.entry;
    const placed = goldenPlacements(frame, frame.blocked, targets, first?.item.self ? "self" : first?.started ? "started" : "new", frame.reactionSize);
    // A tall self preview can use the extra row without pausing other sections.
    if (!placed.length && frame.allowDock && first?.item.self && targets[0].width <= frame.width) {
      const [own, ...others] = targets;
      // A docked preview points off-screen. Its font and wrapping can change.
      const point = own.point?.edge ? own.point : undefined;
      const dock = frame.measure(own.entry.item.id, point?.edge ?? "waiting");
      if (dock && dock.width <= frame.width && dock.width > 0 && dock.height > 0) {
        const left = Math.floor((frame.width - dock.width) / 2);
        placed.push({ target: { entry: own.entry, point, ...dock }, rect: {
          left, right: left + dock.width, top: frame.height, bottom: frame.height + dock.height,
        } });
      }
      placed.push(...goldenPlacements(frame, frame.blocked, others, others[0]?.entry.started ? "started" : "new", frame.reactionSize));
    }
    const next = placed.map(({ target }) => target.entry);
    const stopped = this.visible.filter(e => !next.includes(e)).map(e => e.item.id);
    this.visible = next;
    const started: string[] = [];
    const visible = placed.map(({ target: { entry, point }, rect }) => {
      if (!entry.started) {
        started.push(entry.item.id);
        entry.started = ++this.startOrder;
      }
      return { item: entry.item, remainingMs: entry.remainingMs, rect, pointer: goldenPointer(rect, point) };
    });
    // One crowd cue per non-empty start group. Resumed lights follow visible.
    return { visible, stopped, started };
  }
}
