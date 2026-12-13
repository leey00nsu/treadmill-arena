import type { Cue } from "./effect-timeline";

const IMPACT_GAIN = 0.65;
const clips = [
  "click", "select", "countdown", "go", "motor", "eliminated", "winner", "cheer",
  "impact-light", "impact-medium", "impact-heavy", "impact-max",
] as const;
type CrowdClip = "crowd-short" | "crowd-swell";
type Clip = typeof clips[number] | CrowdClip;
export type PixelSound = Cue | Exclude<typeof clips[number], "motor" | "go" | "countdown">;
export type AudioStatus = "off" | "starting" | "on" | "failed";

export class EffectAudio {
  private context?: AudioContext;
  private output?: GainNode;
  private pending?: AbortController;
  private buffers = new Map<Clip, AudioBuffer>();
  private voices = new Set<AudioBufferSourceNode>();
  private impacts = new Set<AudioBufferSourceNode>();
  private impactMix?: GainNode;
  private motor?: AudioBufferSourceNode;
  private crowdTimer?: ReturnType<typeof setTimeout>;
  private group = false;
  private cheering?: AudioBufferSourceNode;
  private lastVolume = 50;
  private volume = 0;

  constructor(
    private notify: (volume: number, status: AudioStatus) => void,
    private mode?: "showcase" | "arena" | "home",
  ) {}

  toggle() {
    this.setVolume(this.volume ? 0 : this.lastVolume);
  }

  setVolume(value: number) {
    const volume = Math.max(0, Math.min(100, Math.round(value)));
    if (!volume) {
      this.dispose();
      this.notify(0, "off");
      return;
    }
    this.volume = this.lastVolume = volume;
    if (this.output) {
      this.output.gain.value = volume / 100;
      this.notify(volume, this.context?.state === "running" ? "on" : "starting");
      return;
    }
    this.notify(volume, "starting");
    void this.enable();
  }

  private async enable() {
    const pending = new AbortController();
    this.pending = pending;
    try {
      const context = new AudioContext();
      this.context = context;
      const output = context.createGain();
      output.gain.value = this.volume / 100;
      output.connect(context.destination);
      this.output = output;
      await context.resume();
      if (pending.signal.aborted) return;
      if (context.state !== "running") throw new Error("Audio suspended");
      this.notify(this.volume, "on");
      const sounds: readonly Clip[] = this.mode === "home" ? ["click"]
        : this.mode === "arena" ? [...clips, "crowd-short", "crowd-swell"] : clips;
      for (const clip of sounds) {
        if (clip === "cheer" && this.mode !== "showcase") continue;
        if (!this.buffers.has(clip)) void this.load(context, clip, pending.signal);
      }
    } catch {
      if (pending.signal.aborted) return;
      this.dispose();
      this.notify(0, "failed");
    }
  }

  private async load(context: AudioContext, clip: Clip, signal: AbortSignal) {
    try {
      const response = await fetch("/pixel/audio/" + clip + (clip.startsWith("crowd-") ? ".mp3" : ".wav"), { signal, redirect: "error" });
      if (!response.ok) return;
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      // Decoding never triggers playback. Only a subsequent live cue can use this buffer.
      if (!signal.aborted) this.buffers.set(clip, buffer);
    } catch {
      // A missing or invalid clip stays silent and can be retried on unmute.
    }
  }

  play(cue: PixelSound) {
    this.start(typeof cue === "number" ? "countdown" : cue === "GO!" ? "go" : cue);
  }

  crowd() {
    if (this.context?.state !== "running" || this.cheering) return;
    if (this.crowdTimer !== undefined) {
      this.group = true;
      return;
    }
    this.group = false;
    this.crowdTimer = setTimeout(() => {
      this.crowdTimer = undefined;
      this.cheering = this.start(this.group ? "crowd-swell" : "crowd-short");
    }, 150);
  }

  stopCrowd() {
    clearTimeout(this.crowdTimer);
    this.crowdTimer = undefined;
    if (this.cheering) this.release(this.cheering);
  }

  // Sampled on each drawn frame, including after unmute or a late download.
  setMotor(running: boolean) {
    if (running && !this.motor) this.start("motor");
    if (!running && this.motor) this.release(this.motor);
  }

  private start(clip: Clip) {
    const buffer = this.buffers.get(clip);
    if (!buffer || !this.output || this.context?.state !== "running") return;
    try {
      const voice = this.context.createBufferSource();
      voice.buffer = buffer;
      voice.loop = clip === "motor";
      const impact = clip.startsWith("impact-");
      if (impact) {
        if (!this.impactMix) {
          this.impactMix = this.context.createGain();
          this.impactMix.connect(this.output);
        }
        voice.connect(this.impactMix);
        // Even coincident max hits (peak 0.51 each) leave headroom for
        // the motor and a foreground cue. Never drop a crossed tick.
        this.impactMix.gain.value = IMPACT_GAIN / (this.impacts.size + 1);
      } else {
        voice.connect(this.output);
      }
      voice.onended = () => this.release(voice, true);
      voice.start();
      this.voices.add(voice);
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
    this.stopCrowd();
    for (const voice of this.voices) this.release(voice);
  }

  dispose() {
    this.volume = 0;
    this.stop();
    this.pending?.abort();
    this.impactMix?.disconnect();
    this.impactMix = undefined;
    this.output?.disconnect();
    this.output = undefined;
    void this.context?.close().catch(() => {});
    this.context = undefined;
  }
}
