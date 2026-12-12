import type { Cue } from "./effect-timeline";

const fanfare = [523, 659, 784, 1047, 784, 1047, 1319];

export class EffectAudio {
  private context?: AudioContext;
  private voices = new Set<OscillatorNode>();
  private enabled = false;

  async enable() {
    try {
      const context = new AudioContext();
      this.context = context;
      await context.resume();
      if (this.context !== context) return false;
      if (context.state !== "running") throw new Error("Audio suspended");
      this.enabled = true;
      return true;
    } catch {
      this.disable();
      return false;
    }
  }

  stop() {
    for (const voice of this.voices) {
      voice.disconnect();
      voice.stop();
    }
    this.voices.clear();
  }

  disable() {
    this.enabled = false;
    this.stop();
    void this.context?.close?.()?.catch(() => {});
    this.context = undefined;
  }

  play(cue: Cue | "winner") {
    const context = this.context;
    if (!context || !this.enabled) return;
    this.stop();
    const notes = cue === "winner" ? fanfare : [cue === "GO!" ? 1047 : 523];
    const origin = context.currentTime;
    notes.forEach((frequency, index) => {
      const voice = context.createOscillator();
      const gain = context.createGain();
      const start = origin + index * 0.115;
      const end = start + (frequency > 1000 && index === notes.length - 1 ? 0.29 : 0.09);
      voice.type = "square";
      voice.frequency.value = frequency;
      gain.gain.setValueAtTime(0.045, start);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      voice.connect(gain).connect(context.destination);
      voice.onended = () => {
        voice.disconnect();
        gain.disconnect();
        this.voices.delete(voice);
      };
      voice.start(start);
      this.voices.add(voice);
      voice.stop(end);
    });
  }
}
