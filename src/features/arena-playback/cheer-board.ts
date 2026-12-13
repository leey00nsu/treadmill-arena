import { CHEER_COMBO_MS, CHEER_PHRASES, type CheerEvent } from "../../shared/cheers";
import { serverTimeAt, type ArenaSync } from "./sync";

export const COMPACT_ARENA = "(max-width: 760px), (max-height: 510px)";
type Bubble = CheerEvent & { slot: number; until: number; name: string };

// Keep receipt order separate from screen position, even for equal timestamps.
export class CheerBoard {
  private sequence = 0;
  private bubbles: Bubble[] = [];
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private limit: 3 | 4, private now = () => performance.now()) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = () => this.bubbles;

  private update(next: Bubble[]) {
    clearTimeout(this.timer);
    this.bubbles = next;
    if (next.length) {
      const until = Math.min(...next.map(item => item.until));
      this.timer = setTimeout(() => this.update(this.live()), Math.ceil(until - this.now()));
    }
    for (const listener of this.listeners) listener();
  }

  private live() {
    const now = this.now();
    return this.bubbles.filter(item => item.until > now);
  }

  resize(limit: 3 | 4) {
    this.limit = limit;
    const next = this.live().slice(-limit);
    this.update(next.map(item => item.slot < limit ? item : { ...item, slot: this.freeSlot(next) }));
  }

  private freeSlot(items: Bubble[]) {
    let slot = 0;
    while (items.some(item => item.slot === slot)) slot++;
    return slot;
  }

  receive(value: unknown, sync: ArenaSync) {
    const event = value as CheerEvent;
    const race = sync.snapshot;
    if (!event || !race.raceId || race.raceId !== event.raceId ||
        !Number.isSafeInteger(event.sequence) || event.sequence <= this.sequence ||
        !Number.isSafeInteger(event.combo) || event.combo < 1 ||
        typeof event.phrase !== "string" || !Object.hasOwn(CHEER_PHRASES, event.phrase) ||
        typeof event.serverTime !== "string") return false;
    const entry = race.entries.find(item => item.racerId === event.racerId);
    const now = this.now();
    const age = serverTimeAt(sync, now) - Date.parse(event.serverTime);
    if (!entry || !Number.isFinite(age) || age >= CHEER_COMBO_MS) return false;
    this.sequence = event.sequence;
    const next = this.live();
    const index = next.findIndex(item => item.racerId === event.racerId && item.phrase === event.phrase);
    const previous = index >= 0 ? next.splice(index, 1)[0] : next.length === this.limit ? next.shift() : null;
    const slot = previous?.slot ?? this.freeSlot(next);
    next.push({ ...event, name: entry.name, slot, until: now + CHEER_COMBO_MS - Math.max(0, age) });
    this.update(next);
    return true;
  }

  clear() {
    this.sequence = 0;
    this.update([]);
  }
}
