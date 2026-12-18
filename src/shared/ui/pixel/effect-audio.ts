import type { ReactionKind } from "../../cheers";
import type { Cue } from "./effect-timeline";

const IMPACT_GAIN = 0.65;
const clips = [
  "click", "select", "countdown", "go", "motor", "eliminated", "winner",
  "impact-light", "impact-medium", "impact-heavy", "impact-max",
] as const;
const winnerClips = ["crowd-swell", "crowd-roar"] as const;
const crowdClips = {
  cheer: ["crowd-short", ...winnerClips],
  boo: ["crowd-jeer", "crowd-whistle"],
} as const;
const goldenClips = [
  { id: "crowd-golden-fanfare", gain: 0.5754399373371568 },
  { id: "crowd-golden-airhorn", gain: 0.5248074602497725 },
  { id: "crowd-golden-drum", gain: 1.0115794542598986 },
] as const;
type GoldenClip = typeof goldenClips[number]["id"];
type GoldenSounds = {
  getBuffer: (id: GoldenClip) => AudioBuffer | undefined;
  last?: GoldenClip;
  interruptCrowd: () => boolean;
};
const CROWD_WINDOW_MS = 150;
type CrowdClip = typeof crowdClips[ReactionKind][number];
const marqueeClip = "marquee-c2";
const resultClips = ["all-out", "refund-coin"] as const;
const arenaClips = [...resultClips, ...goldenClips.map(clip => clip.id), marqueeClip] as const;
type Clip = typeof resultClips[number] | typeof clips[number] | CrowdClip | GoldenClip | typeof marqueeClip;
export type InteractionSound = "click" | "select";
export type PixelSound = Cue | typeof resultClips[number] | typeof marqueeClip | Exclude<typeof clips[number], "motor" | "go" | "countdown">;
export type AudioStatus = "off" | "starting" | "on" | "failed";

const SETTINGS_KEY = "treadmill-arena.audio.v1";
const channels = ["bgm", "effects", "crowd", "announcer"] as const;
export type AudioChannel = typeof channels[number];
export type ArenaSound = Readonly<Record<AudioChannel, number> & { muted: boolean }>;

export function arenaSoundDefaults(volume = 0, lastVolume = 50): ArenaSound {
  const level = volume || lastVolume || 50;
  return { muted: !volume, bgm: 40, effects: level, crowd: level, announcer: 90 };
}

function readArenaSound(): ArenaSound {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (typeof saved?.muted === "boolean" && channels.every(key =>
      Number.isInteger(saved[key]) && saved[key] >= 0 && saved[key] <= 100)) {
      const { muted, bgm, effects, crowd, announcer } = saved;
      return { muted, bgm, effects, crowd, announcer };
    }
  } catch {
    // Storage can be blocked or contain malformed JSON.
  }
  return arenaSoundDefaults();
}

// Keep automation separate from slider gains. A late end callback cannot
// release a newer announcement's attenuation.
export class ArenaMixer {
  readonly inputs: Record<AudioChannel, GainNode>;
  private readonly duckGain: GainNode;
  private speech?: symbol;
  private goldenVoice?: { ids: readonly string[]; stop: () => void };

  constructor(readonly context: AudioContext, output: GainNode, settings: ArenaSound,
    private readonly golden?: GoldenSounds) {
    this.duckGain = context.createGain();
    this.duckGain.gain.value = 1;
    this.duckGain.connect(output);
    const input = (key: AudioChannel) => {
      const gain = context.createGain();
      gain.gain.value = settings[key] / 100;
      gain.connect(key === "announcer" ? output : this.duckGain);
      return gain;
    };
    this.inputs = {
      bgm: input("bgm"), effects: input("effects"), crowd: input("crowd"), announcer: input("announcer"),
    };
  }

  setLevel(key: AudioChannel, volume: number) {
    this.inputs[key].gain.value = volume / 100;
    if (key === "announcer" && !volume) this.restore();
    if (key === "crowd" && !volume) this.goldenVoice?.stop();
  }

  get playingGolden() { return !!this.goldenVoice; }

  // One cue for the whole start group. A missed start is never queued.
  goldenCrowd(started: readonly string[], visible: readonly string[]) {
    const { context, golden } = this;
    if (this.goldenVoice && !this.goldenVoice.ids.some(id => visible.includes(id))) this.goldenVoice.stop();
    if (!started.length || this.goldenVoice || !golden || !this.inputs.crowd.gain.value || context.state !== "running") return;
    const candidates = goldenClips.flatMap(({ id, gain }) => {
      const buffer = id !== golden.last && golden.getBuffer(id);
      return buffer ? [{ id, gain, buffer }] : [];
    });
    if (!candidates.length || !golden.interruptCrowd()) return;
    const { id, gain, buffer } = candidates[Math.floor(Math.random() * candidates.length)];
    let source: AudioBufferSourceNode | undefined;
    let level: GainNode | undefined;
    const stop = () => {
      if (this.goldenVoice?.stop === stop) this.goldenVoice = undefined;
      if (source) {
        source.onended = null;
        source.disconnect();
        try { source.stop(); } catch { /* Creation may have failed before start. */ }
      }
      level?.disconnect();
    };
    try {
      source = context.createBufferSource();
      source.buffer = buffer;
      level = context.createGain();
      level.gain.value = gain;
      source.connect(level);
      level.connect(this.inputs.crowd);
      source.onended = stop;
      source.start();
      this.goldenVoice = { ids: started, stop };
      golden.last = id;
    } catch {
      stop();
    }
  }

  private fade(target: number, seconds: number) {
    const gain = this.duckGain.gain;
    const now = this.context.currentTime;
    const current = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(current, now);
    gain.linearRampToValueAtTime(target, now + seconds);
  }

  duck() {
    if (this.context.state !== "running" || !this.inputs.announcer.gain.value) return;
    const id = Symbol();
    this.speech = id;
    this.fade(0.46, 0.06);
    return () => {
      if (this.speech === id) this.restore();
    };
  }

  restore() {
    if (!this.speech) return;
    this.speech = undefined;
    this.fade(1, 0.12);
  }

  disconnect() {
    this.goldenVoice?.stop();
    this.restore();
    for (const input of Object.values(this.inputs)) input.disconnect();
    this.duckGain.disconnect();
  }
}

export class EffectAudio {
  private context?: AudioContext;
  private output?: GainNode;
  private pending?: AbortController;
  private racePending?: AbortController;
  private activation?: Promise<void>;
  private loading = new Map<InteractionSound, Promise<void>>();
  private feedbackGeneration = 0;
  private playbackBlocked = false;
  private settings?: ArenaSound;
  private arenaMixer?: ArenaMixer;
  private status: AudioStatus = "off";
  private buffers = new Map<Clip, AudioBuffer>();
  // Keep the last successful choice across mixer recreation on unmute.
  private readonly golden: GoldenSounds = {
    getBuffer: id => this.buffers.get(id),
    interruptCrowd: () => {
      if (this.winnerCrowd) return false;
      this.stopCrowd();
      return true;
    },
  };
  private voices = new Map<AudioBufferSourceNode, Clip>();
  private impacts = new Set<AudioBufferSourceNode>();
  private impactMix?: GainNode;
  private motor?: AudioBufferSourceNode;
  private reactions?: {
    events: { kind: ReactionKind; sequence?: number }[];
    until: number;
    timer: ReturnType<typeof setTimeout>;
  };
  private lastCrowd: Partial<Record<ReactionKind, CrowdClip>> = {};
  private contributors: number[] = [];
  private cheering?: AudioBufferSourceNode;
  private winnerCrowd?: AudioBufferSourceNode;
  private lastVolume = 50;
  private volume = 0;

  constructor(
    private notify: (volume: number, status: AudioStatus, settings?: ArenaSound) => void,
    private mode?: "showcase" | "arena" | "home",
  ) {
    if (mode === "arena" || mode === "home") this.settings = arenaSoundDefaults();
  }

  get mixer() {
    return this.context?.state === "running" ? this.arenaMixer : undefined;
  }

  private publish(status: AudioStatus) {
    this.status = status;
    this.notify(this.volume, status, this.settings);
  }

  // Restore preferences after hydration, without creating a context.
  restoreSettings() {
    if (!this.settings) return;
    this.settings = readArenaSound();
    this.publish("off");
  }

  // Silence an existing mixer and invalidate pending resume/decode callbacks
  // without persisting a mute over the user's saved preference.
  blockPlayback(blocked: boolean) {
    if (this.playbackBlocked === blocked) return;
    this.playbackBlocked = blocked;
    if (blocked) {
      this.dispose();
      this.publish("off");
    } else {
      // Another tab may have confirmed a different preference during the guide.
      this.restoreSettings();
    }
  }

  confirmSound(enabled: boolean) {
    if (!this.settings) return;
    this.playbackBlocked = false;
    this.updateSettings({ ...this.settings, muted: !enabled }, true);
  }

  private updateSettings(settings: ArenaSound, confirm = false) {
    const previous = this.settings;
    this.settings = settings;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Keep the current in-memory choice even when writes are denied.
    }
    if (settings.muted) {
      if (!previous?.muted) this.dispose();
      this.publish("off");
      return;
    }
    // An already unmuted preference may still have no running context.
    if (previous?.muted || confirm) return this.activate(confirm);
    for (const key of channels) {
      if (previous?.[key] !== settings[key]) this.arenaMixer?.setLevel(key, settings[key]);
    }
    if (!settings.crowd) this.stopCrowd();
    if (!settings.effects) {
      this.feedbackGeneration++;
      for (const voice of this.voices.keys()) {
        if (voice !== this.cheering) this.release(voice);
      }
    }
    this.publish(this.status);
  }

  setChannel(key: AudioChannel, value: number) {
    if (!this.settings || !Number.isFinite(value)) return;
    const level = Math.max(0, Math.min(100, Math.round(value)));
    this.updateSettings({ ...this.settings, [key]: level });
  }

  // Called synchronously from a user gesture, never from a render or timer.
  activate(retry = false) {
    if (this.playbackBlocked || !this.settings || this.settings.muted || this.status === "starting") return;
    if (this.status === "failed" && !retry) return;
    if (this.context?.state === "running") return;
    this.volume = 100;
    this.publish("starting");
    this.activation = this.enable();
  }

  toggle() {
    if (!this.settings) return this.setVolume(this.volume ? 0 : this.lastVolume);
    this.updateSettings({ ...this.settings, muted: !this.settings.muted });
  }

  setVolume(value: number) {
    if (!Number.isFinite(value)) return;
    const volume = Math.max(0, Math.min(100, Math.round(value)));
    if (this.settings) {
      // Legacy positive levels apply to both original groups. Zero is global mute.
      this.updateSettings(volume
        ? { ...this.settings, effects: volume, crowd: volume, muted: false }
        : { ...this.settings, muted: true });
      return;
    }
    if (!volume) {
      this.dispose();
      this.publish("off");
      return;
    }
    this.volume = this.lastVolume = volume;
    if (this.output) {
      this.output.gain.value = volume / 100;
      this.publish(this.context?.state === "running" ? "on" : "starting");
      return;
    }
    this.publish("starting");
    this.activation = this.enable();
  }

  private async enable() {
    const pending = this.pending ?? new AbortController();
    this.pending = pending;
    try {
      const context = this.context ?? new AudioContext();
      const initial = !this.context;
      if (initial) {
        this.context = context;
        const output = context.createGain();
        output.gain.value = this.volume / 100;
        output.connect(context.destination);
        this.output = output;
        if (this.settings) this.arenaMixer = new ArenaMixer(context, output, this.settings, this.golden);
      }
      await context.resume();
      if (pending.signal.aborted) return;
      if (context.state !== "running") throw new Error("Audio suspended");
      this.publish("on");
      if (this.settings) {
        this.prepareFeedback("click");
        if (this.mode === "arena") this.prepareArena();
      } else if (initial) {
        const sounds = this.mode === "showcase" ? [...clips, ...Object.values(crowdClips).flat()] : clips;
        for (const clip of sounds) {
          if (!this.buffers.has(clip)) void this.load(context, clip, pending.signal);
        }
      }
    } catch {
      if (pending.signal.aborted) return;
      this.dispose();
      this.publish("failed");
    }
  }

  // The public shell owns the context. Load race clips only while the arena is mounted.
  enterArena() {
    this.mode = "arena";
    if (this.status === "on") this.prepareArena();
    return () => {
      this.mode = "home";
      this.stopArena();
      this.racePending?.abort();
      this.racePending = undefined;
      for (const clip of this.buffers.keys()) {
        if (clip !== "click" && clip !== "select") this.buffers.delete(clip);
      }
    };
  }

  private prepareArena() {
    if (!this.context || this.racePending) return;
    this.racePending = new AbortController();
    this.prepareFeedback("select");
    for (const clip of [...clips, ...Object.values(crowdClips).flat(), ...arenaClips]) {
      if (clip !== "click" && clip !== "select" && !this.buffers.has(clip)) {
        void this.load(this.context, clip, this.racePending.signal);
      }
    }
  }

  private prepareFeedback(clip: InteractionSound) {
    if (!this.context || !this.pending || this.buffers.has(clip)) return;
    if (!this.loading.has(clip)) {
      this.loading.set(clip, this.load(this.context, clip, this.pending.signal));
    }
    return this.loading.get(clip);
  }

  private async load(context: AudioContext, clip: Clip, signal: AbortSignal) {
    try {
      const extension = clip.startsWith("crowd-") || clip === marqueeClip ? ".mp3" : ".wav";
      const response = await fetch("/pixel/audio/" + clip + extension, { signal, redirect: "error" });
      if (!response.ok) return;
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (!signal.aborted) this.buffers.set(clip, buffer);
    } catch {
      // A missing or invalid clip stays silent and can be retried on unmute.
    }
  }

  // Only deliberate UI actions may wait for activation and decoding. Race
  // events still sample their buffer once and never replay a missed cue.
  interact(clip: InteractionSound = "click") {
    this.activate();
    if (this.status === "on" || this.status === "starting") this.feedback(clip);
  }

  playNotice() {
    if (this.mixer) return this.feedback("select");
  }

  private feedback(clip: InteractionSound) {
    if (!this.settings?.effects || this.settings.muted) return;
    const generation = this.feedbackGeneration;
    let cancelled = false;
    let voice: AudioBufferSourceNode | undefined;
    const current = () => !cancelled && generation === this.feedbackGeneration && !globalThis.document?.hidden;
    const play = async () => {
      if (this.status === "starting") await this.activation;
      if (!current()) return;
      const loading = this.prepareFeedback(clip);
      if (loading) await loading;
      if (current()) voice = this.start(clip);
    };
    void play();
    return () => {
      cancelled = true;
      if (voice && this.voices.has(voice)) this.release(voice);
    };
  }

  play(cue: PixelSound) {
    this.start(typeof cue === "number" ? "countdown" : cue === "GO!" ? "go" : cue);
    // The live winner cue already runs once after the final landing.
    if (cue === "winner" && this.mode === "arena" && !this.cheering && !this.reactions) {
      this.arenaMixer?.goldenCrowd([], []);
      this.playCrowd("winner");
      this.winnerCrowd = this.cheering;
    }
  }

  crowd(kind: ReactionKind, sequence?: number) {
    if (this.mode === "home" || this.settings?.crowd === 0 || this.context?.state !== "running" || this.cheering || this.arenaMixer?.playingGolden) return;
    const now = performance.now();
    if (!this.reactions) {
      this.reactions = {
        events: [], until: now + CROWD_WINDOW_MS,
        timer: setTimeout(() => {
          const batch = this.reactions!;
          this.reactions = undefined;
          const boos = batch.events.filter(event => event.kind === "boo");
          const cheers = batch.events.length - boos.length;
          const boo = boos.length > cheers || (boos.length === cheers && batch.events[0].kind === "boo");
          const winners = boo ? boos : batch.events.filter(event => event.kind === "cheer");
          this.playCrowd(boo ? "boo" : "cheer",
            winners.flatMap(event => event.sequence === undefined ? [] : [event.sequence]));
        }, CROWD_WINDOW_MS),
      };
    }
    // A late timer must not extend the half-open voting window.
    if (now < this.reactions.until) this.reactions.events.push({ kind, sequence });
  }

  // Only reactions that actually contributed to a cue can keep it playing.
  retainCrowd(active: ReadonlySet<number>) {
    if (this.reactions) {
      this.reactions.events = this.reactions.events.filter(e => e.sequence === undefined || active.has(e.sequence));
      if (!this.reactions.events.length) this.stopCrowd();
    }
    if (this.cheering && this.contributors.length && !this.contributors.some(id => active.has(id))) {
      this.stopCrowd();
    }
  }

  private playCrowd(cue: ReactionKind | "winner", contributors: number[] = []) {
    const kind = cue === "winner" ? "cheer" : cue;
    const pool = cue === "winner" ? winnerClips : crowdClips[cue];
    const candidates = pool.filter(clip =>
      clip !== this.lastCrowd[kind] && this.buffers.has(clip));
    if (!candidates.length) return;
    const clip = candidates[Math.floor(Math.random() * candidates.length)];
    this.contributors = contributors;
    this.cheering = this.start(clip);
    if (this.cheering) this.lastCrowd[kind] = clip;
  }

  stopCrowd() {
    clearTimeout(this.reactions?.timer);
    this.reactions = undefined;
    if (this.cheering) this.release(this.cheering);
  }

  // Sampled on each drawn frame, including after unmute or a late download.
  setMotor(running: boolean) {
    if (running && !this.motor) this.start("motor");
    if (!running && this.motor) this.release(this.motor);
  }

  private start(clip: Clip) {
    const buffer = this.buffers.get(clip);
    const key = clip.startsWith("crowd-") ? "crowd" : "effects";
    const input = this.arenaMixer?.inputs[key] ?? this.output;
    if (!buffer || !input || this.settings?.[key] === 0 || this.context?.state !== "running") return;
    try {
      const voice = this.context.createBufferSource();
      voice.buffer = buffer;
      voice.loop = clip === "motor";
      const impact = clip.startsWith("impact-");
      if (impact) {
        if (!this.impactMix) {
          this.impactMix = this.context.createGain();
          this.impactMix.connect(input);
        }
        voice.connect(this.impactMix);
        // Even coincident max hits (peak 0.51 each) leave headroom for
        // the motor and a foreground cue. Never drop a crossed tick.
        this.impactMix.gain.value = IMPACT_GAIN / (this.impacts.size + 1);
      } else {
        voice.connect(input);
      }
      voice.onended = () => this.release(voice, true);
      voice.start();
      this.voices.set(voice, clip);
      if (impact) this.impacts.add(voice);
      if (voice.loop) this.motor = voice;
      return voice;
    } catch {
      // Audio is optional. A failed source must not interrupt the render loop.
      this.buffers.delete(clip);
    }
  }

  private release(voice: AudioBufferSourceNode, ended = false) {
    voice.onended = null;
    if (this.winnerCrowd === voice) this.winnerCrowd = undefined;
    if (this.cheering === voice) this.cheering = undefined;
    if (this.motor === voice) this.motor = undefined;
    this.voices.delete(voice);
    if (this.impacts.delete(voice) && this.impactMix && this.impacts.size) {
      this.impactMix.gain.value = IMPACT_GAIN / this.impacts.size;
    }
    voice.disconnect();
    if (!ended) voice.stop();
  }

  stop() {
    this.feedbackGeneration++;
    this.stopArena();
    for (const voice of this.voices.keys()) this.release(voice);
  }

  stopArena() {
    this.arenaMixer?.goldenCrowd([], []);
    this.arenaMixer?.restore();
    this.stopEffects(false);
  }

  // A scene can unmount after the next round's announcement has begun.
  stopEffects(keepMarquee = true) {
    this.stopCrowd();
    // The ad spans round changes. Full stop, mute and disposal still cut the cue.
    for (const [voice, clip] of this.voices) {
      if (clip === "click" || clip === "select" || (keepMarquee && clip === marqueeClip)) continue;
      this.release(voice);
    }
  }

  dispose() {
    this.volume = 0;
    this.stop();
    this.racePending?.abort();
    this.racePending = undefined;
    this.activation = undefined;
    this.loading.clear();
    this.pending?.abort();
    this.pending = undefined;
    this.status = "off";
    this.arenaMixer?.disconnect();
    this.arenaMixer = undefined;
    this.impactMix?.disconnect();
    this.impactMix = undefined;
    this.output?.disconnect();
    this.output = undefined;
    void this.context?.close().catch(() => {});
    this.context = undefined;
  }
}
