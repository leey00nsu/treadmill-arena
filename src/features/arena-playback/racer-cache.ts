import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { getBaseRacerSeedRows, modelVersion, type RacerAssetVersion } from "../../entities/racer/base-racers";
import { disposeMeshes, loadRacer } from "../../entities/racer/model";

type Entry = { racerId: string; glbUrl: string; name: string };
type Racer = Awaited<ReturnType<typeof loadRacer>>;
type Slot = {
  key: string;
  controller: AbortController;
  promise: Promise<Racer>;
  ready?: Racer;
  users: number;
};

function cacheKey(entry: Entry) {
  return JSON.stringify([entry.racerId, entry.glbUrl]);
}

function idle(run: () => void) {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run);
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 50);
  return () => window.clearTimeout(id);
}

// The page owns parsed assets. A round only owns its transforms, never the
// geometry, materials or textures shared by the static GLB clones.
export class RacerCache {
  private slots = new Map<string, Slot>();
  private version?: RacerAssetVersion;
  private remaining?: Entry[];
  private cancelIdle?: () => void;
  private warming = false;
  private canWarm = false;
  private readonly page = new AbortController();

  constructor(private loader: Pick<GLTFLoader, "parseAsync"> = new GLTFLoader(), private schedule = idle) {}

  private get(entry: Entry) {
    const key = cacheKey(entry);
    const existing = this.slots.get(key);
    if (existing) return existing;

    const controller = new AbortController();
    const slot: Slot = {
      key, users: 0, controller,
      promise: loadRacer(entry, this.loader, null, controller.signal).then(racer => {
        if (controller.signal.aborted) {
          disposeMeshes(racer.model);
          controller.signal.throwIfAborted();
        }
        slot.ready = racer;
        return racer;
      }).catch(error => {
        if (this.slots.get(key) === slot) this.slots.delete(key);
        throw error;
      }),
    };
    this.slots.set(key, slot);
    return slot;
  }

  async prepare(entries: readonly Entry[], round: AbortSignal) {
    const signal = AbortSignal.any([this.page.signal, round]);
    signal.throwIfAborted();
    this.canWarm = false;
    this.cancelIdle?.();
    this.cancelIdle = undefined;
    // 편성이 바뀌면 같은 세대의 미사용 모델만 예열한다. 이미 읽은 두 세대의 캐시는 유지한다.
    const version = entries.length ? modelVersion(entries[0].glbUrl) : undefined;
    if (version !== this.version) {
      this.version = version;
      this.remaining = undefined;
    }
    const slots = entries.map(entry => {
      const slot = this.get(entry);
      slot.users++;
      return slot;
    });

    const cancelled = Promise.withResolvers<never>();
    const cancel = () => cancelled.reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    try {
      const racers = await Promise.race([Promise.all(slots.map(slot => slot.promise)), cancelled.promise]);
      signal.throwIfAborted();
      return racers.map(racer => ({ ...racer, model: racer.model.clone() }));
    } finally {
      signal.removeEventListener("abort", cancel);
      for (const slot of slots) {
        if (--slot.users || slot.ready) continue;
        slot.controller.abort();
        if (this.slots.get(slot.key) === slot) this.slots.delete(slot.key);
      }
    }
  }

  // Start only after the first successful draw. A new lineup can join an
  // in-flight warmup without waiting behind the rest of the catalog.
  warm() {
    this.canWarm = true;
    this.scheduleNext();
  }

  private scheduleNext() {
    if (this.page.signal.aborted || !this.canWarm || this.cancelIdle || this.warming || this.remaining?.length === 0) return;
    this.cancelIdle = this.schedule(() => {
      this.cancelIdle = undefined;
      this.remaining ??= getBaseRacerSeedRows(this.version).map(({ id, name, glbUrl }) => ({ racerId: id, name, glbUrl }));
      let next = this.remaining.shift();
      while (next && this.slots.has(cacheKey(next))) next = this.remaining.shift();
      if (!next) return;
      this.warming = true;
      void this.get(next).promise.catch(() => {
        // Foreground requests retry failed slots and own the error UI.
      }).finally(() => {
        this.warming = false;
        this.scheduleNext();
      });
    });
  }

  dispose() {
    if (this.page.signal.aborted) return;
    this.page.abort();
    this.cancelIdle?.();
    for (const { controller, ready } of this.slots.values()) {
      controller.abort();
      if (ready) disposeMeshes(ready.model);
    }
    this.slots.clear();
  }
}
