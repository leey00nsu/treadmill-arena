import { reportPlayback } from "../../shared/local-dev/telemetry";
import type { AnnouncerCue } from "../../shared/announcer/planner";
import { DISPLAY_MS } from "../../shared/replay/timing";
import type { ArenaMixer } from "../../shared/ui/pixel/effect-audio";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import {
  advanceAnnouncer, type AnnouncerInput, type AnnouncerState,
} from "./announcer";
import { announcerLines as lines, arenaBgm, racerCalls } from "./audio-catalog";

type Track = typeof arenaBgm.waiting | typeof arenaBgm.racing |
  (typeof arenaBgm.victory & { key: string; startTime: number });
type Clip = { id: string; url: string };
type Picture = Pick<AnnouncerInput, "sample" | "view" | "visibleCue">;
type Music = { source: AudioBufferSourceNode; gain: GainNode };
type Speech = { cue: AnnouncerCue; sources: AudioBufferSourceNode[]; end: number; restore: () => void };

const fadeSeconds = 0.3;
const victoryFadeSeconds = 0.6;
const noFrame: Picture = { sample: null, view: { mode: "front" }, visibleCue: null };

function resultMusic(race: Extract<RaceSnapshot, { status: "RESULT" }>, now: number,
  audioTime: number, finished?: string): Track | undefined {
  if (!("winnerRacerId" in race)) return arenaBgm.waiting;
  const winner = race.winnerRacerId;
  if (!winner || race.rankings[0]?.racerId !== winner || race.rankings[0].rank !== 1 ||
    !race.entries.some(entry => entry.racerId === winner)) return arenaBgm.waiting;

  const key = `${race.roundNumber}:${race.raceId}`;
  const elapsed = now - Date.parse(race.raceEndsAt);
  if (key === finished || !Number.isFinite(elapsed) || elapsed < 0 || elapsed >= DISPLAY_MS) return;
  // Anchor the result to Web Audio time so a late decode skips the elapsed bars.
  return { ...arenaBgm.victory, key, startTime: audioTime - elapsed / 1000 / (race.clock?.rate ?? 1) };
}

function prepare(race: RaceSnapshot, music: Track | undefined, voice: boolean) {
  const calls = "entries" in race ? race.entries.flatMap(({ racerId }) => {
    const pair = racerCalls.get(racerId);
    return pair ? [pair.normal, pair.win] : [];
  }) : [];
  const imminent = "resultReason" in race ? [...lines.allOut, ...lines.refund]
    : race.status === "BETTING" ? [...lines.tenSecondsLeft, ...lines.bettingClosed]
    : race.status === "LOCKED" ? [...lines.countdown, ...lines.raceStart]
    : race.status === "RACING" ? [...lines.overtime, ...lines.finalTwo] : lines.bettingOpen;
  return [
    ...(music ? [music] : []),
    ...(music && race.status === "RACING" ? [arenaBgm.victory] : []),
    ...(voice ? imminent : []),
    ...(music ? [music === arenaBgm.waiting ? arenaBgm.racing : arenaBgm.waiting] : []),
    ...(voice ? [...calls, ...Object.values(lines).flat()] : []),
  ];
}

function release(source: AudioBufferSourceNode) {
  source.onended = null;
  source.disconnect();
  // start() itself may have failed on a partially prepared combination.
  try { source.stop(); } catch { /* No scheduled audio. */ }
}

// Owned by Arena, independent of camera changes and the per-round 3D scene.
export class ArenaAudio {
  private mixer?: ArenaMixer;
  private race?: RaceSnapshot;
  private cursor: AnnouncerState | null = null;
  private voice = false;
  private music = false;
  private speech?: Speech;
  private target?: Track;
  private finishedVictory?: string;
  private playing?: Music;
  private fading?: Music;
  private buffers = new Map<string, AudioBuffer>();
  private pending = new AbortController();
  private loading = new Set<string>();
  private queue: Clip[] = [];

  private recovering = false;
  private hasPicture = false;

  sceneFailed() {
    this.stopSpeech();
    this.recovering = true;
    this.hasPicture = false;
  }

  goldenCrowd(started: readonly string[], visible: readonly string[]) {
    this.mixer?.goldenCrowd(started, visible);
  }

  pause = () => {
    this.goldenCrowd([], []);
    this.pending.abort();
    this.loading.clear();
    this.queue = [];
    this.stopSpeech();
    this.stopMusic();
    this.mixer = undefined;
    this.race = undefined;
    this.hasPicture = false;
    this.voice = false;
    this.music = false;
    this.target = undefined;
  };

  // Includes WAITING and CANCELLED, where there is no mounted stage.
  sync(mixer: ArenaMixer | undefined, race: RaceSnapshot, now: number) {
    if (race.clock?.rate === 0) return this.pause();
    if (mixer !== this.mixer || this.race?.clock?.version !== race.clock?.version) this.pause();
    if (!mixer) return;
    this.mixer = mixer;
    const previous = this.race;
    if (previous?.raceId !== race.raceId) this.goldenCrowd([], []);
    this.race = race;
    const wasSpeakingEnabled = this.voice;
    this.voice = mixer.inputs.announcer.gain.value > 0;
    if (!this.voice) this.stopSpeech();

    const running = "raceStartsAt" in race && race.status !== "RESULT" && now >= Date.parse(race.raceStartsAt);
    const sameRace = previous && previous.raceId === race.raceId && previous.roundNumber === race.roundNumber;
    if (!sameRace) this.hasPicture = false;
    // A published start time alone doesn't mean the race has been drawn.
    const music = mixer.inputs.bgm.gain.value > 0;
    const next = !music ? undefined
      : race.status === "RESULT" ? resultMusic(race, now, mixer.context.currentTime, this.finishedVictory)
      : running ? (sameRace ? this.target : undefined) : arenaBgm.waiting;
    const changed = previous !== race || music !== this.music || this.voice !== wasSpeakingEnabled ||
      next?.id !== this.target?.id;
    this.music = music;
    this.select(next);
    if (changed) {
      if (!sameRace || this.pending.signal.aborted) {
        this.pending.abort();
        this.pending = new AbortController();
        this.loading.clear();
      }
      const priority = music ? (running ? arenaBgm.racing : next) : undefined;
      this.queue = [...new Set(prepare(race, priority, this.voice))];
      this.pump();
    }
    if (this.voice) {
      this.read(race, now, noFrame, !wasSpeakingEnabled);
      // Restoring volume does not rejoin the race. The reset above already
      // discarded events up to now, so the first future event is eligible.
      if (!wasSpeakingEnabled && this.hasPicture && this.cursor) this.cursor.sampled = true;
    }
  }

  drawn(race: RaceSnapshot, now: number, picture: Picture) {
    if (!this.mixer || this.race !== race) return;
    const { sample } = picture;
    this.hasPicture = !!sample && sample.raceId === race.raceId && sample.roundNumber === race.roundNumber;
    if (sample && sample.raceId === race.raceId && sample.roundNumber === race.roundNumber &&
      "raceStartsAt" in race && race.status !== "RESULT" && now >= Date.parse(race.raceStartsAt) &&
      this.music) this.select(arenaBgm.racing);
    if (this.voice) this.read(race, now, picture, this.recovering);
    this.recovering = false;
  }

  private pump() {
    while (this.queue.length && this.loading.size < 4) {
      const clip = this.queue.shift()!;
      if (this.loading.has(clip.id) || this.buffers.has(clip.id)) continue;
      this.loading.add(clip.id);
      void this.load(clip, this.mixer!.context, this.pending.signal);
    }
  }

  private async load(clip: Clip, context: AudioContext, signal: AbortSignal) {
    try {
      const response = await fetch(clip.url, { signal, redirect: "error" });
      if (!response.ok) {
        if (process.env.NODE_ENV === "development" && !signal.aborted) reportPlayback("audioError");
        return;
      }
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (signal.aborted) return;
      this.buffers.set(clip.id, buffer);
      // Music follows the current stage. A missed voice cue stays missed.
      if (this.target?.id === clip.id) this.startMusic(this.target, buffer);
    } catch {
      if (process.env.NODE_ENV === "development" && !signal.aborted) reportPlayback("audioError");
      // Retry a missing clip on a later stage or activation.
    } finally {
      if (!signal.aborted) {
        this.loading.delete(clip.id);
        this.pump();
      }
    }
  }

  private read(race: RaceSnapshot, now: number, picture: Picture, reset: boolean) {
    const mixer = this.mixer!;
    if (mixer.context.state !== "running") return this.pause();
    if (this.speech && mixer.context.currentTime >= this.speech.end) this.stopSpeech();
    const { state, stop, speech } = advanceAnnouncer(this.cursor, {
      ...picture, race, now, reset, playing: this.speech?.cue,
    });
    this.cursor = state;
    if (stop) this.stopSpeech();
    if (speech) this.speak(mixer, speech);
  }

  private speak(mixer: ArenaMixer, cue: AnnouncerCue) {
    if (!cue.parts.every(part => this.buffers.has(part.clipId))) return;
    const rate = this.race?.clock?.rate ?? 1;
    const sources: AudioBufferSourceNode[] = [];
    const { context } = mixer;
    try {
      for (const { clipId } of cue.parts) {
        const source = context.createBufferSource();
        sources.push(source);
        source.buffer = this.buffers.get(clipId)!;
        source.playbackRate.value = rate;
        source.connect(mixer.inputs.announcer);
      }
      const start = context.currentTime;
      cue.parts.forEach(({ delay, offset, duration }, index) => {
        sources[index].start(start + delay / rate, offset, duration);
      });
      const restore = mixer.duck();
      if (restore) {
        if (process.env.NODE_ENV === "development") reportPlayback("speech");
        this.speech = { cue, sources, end: start + cue.duration / rate, restore };
        sources.at(-1)!.onended = () => {
          if (this.speech?.sources === sources) this.stopSpeech();
        };
        return;
      }
    } catch {
      // A source may fail after earlier parts have been scheduled.
    }
    sources.forEach(release);
  }

  private stopSpeech() {
    if (!this.speech) return;
    const { sources, restore } = this.speech;
    this.speech = undefined;
    sources.forEach(release);
    restore();
  }

  private select(track?: Track) {
    const previous = this.target;
    this.target = track;
    if (previous === track || (track && "key" in track && previous && "key" in previous &&
      previous.key === track.key)) return;
    if (!track) return this.stopMusic();
    const buffer = this.buffers.get(track.id);
    this.fadeOut();
    if (buffer) this.startMusic(track, buffer);
  }

  private fadeOut() {
    const playing = this.playing;
    if (!playing) return;
    this.playing = undefined;
    if (this.fading) this.releaseMusic(this.fading);
    this.fading = playing;
    const now = this.mixer!.context.currentTime;
    const level = playing.gain.gain;
    const current = level.value;
    level.cancelScheduledValues(now);
    level.setValueAtTime(current, now);
    level.linearRampToValueAtTime(0, now + fadeSeconds);
    playing.source.onended = () => {
      if (this.fading === playing) {
        this.releaseMusic(playing);
        this.fading = undefined;
      }
    };
    playing.source.stop(now + fadeSeconds);
  }

  private startMusic(track: Track, buffer: AudioBuffer) {
    const { context, inputs } = this.mixer!;
    if (context.state !== "running" || !inputs.bgm.gain.value || this.playing) return;
    let source: AudioBufferSourceNode | undefined;
    let gain: GainNode | undefined;
    try {
      source = context.createBufferSource();
      gain = context.createGain();
      source.buffer = buffer;
      const rate = this.race?.clock?.rate ?? 1;
      if (rate !== 1) source.playbackRate.value = rate;
      source.connect(gain);
      gain.connect(inputs.bgm);
      const now = context.currentTime;
      gain.gain.setValueAtTime(0, now);
      const playing = { source, gain };
      if ("loopStart" in track) {
        source.loop = true;
        source.loopStart = track.loopStart;
        source.loopEnd = track.loopEnd;
        gain.gain.linearRampToValueAtTime(track.gain, now + fadeSeconds);
        source.start(now);
      } else {
        source.loop = false;
        const { key, startTime } = track;
        const offset = (now - startTime) * rate;
        const remaining = (Math.min(DISPLAY_MS / 1000, buffer.duration, track.duration) - offset) / rate;
        if (offset < 0 || remaining <= 0) return this.releaseMusic(playing);
        // Joining during the final fade must never bring the music back to full volume.
        const attack = Math.min(fadeSeconds, remaining / 2);
        const peak = track.gain * Math.min(1, (remaining - attack) / victoryFadeSeconds);
        gain.gain.linearRampToValueAtTime(peak, now + attack);
        if (remaining - attack > victoryFadeSeconds) {
          gain.gain.setValueAtTime(track.gain, now + remaining - victoryFadeSeconds);
        }
        gain.gain.linearRampToValueAtTime(0, now + remaining);
        source.onended = () => {
          if (this.playing !== playing) return;
          this.playing = undefined;
          this.finishedVictory = key;
          this.releaseMusic(playing);
        };
        source.start(now, offset, remaining * rate);
      }
      this.playing = playing;
      if (process.env.NODE_ENV === "development") reportPlayback("music");
    } catch {
      if (process.env.NODE_ENV === "development") reportPlayback("audioError");
      if (source) release(source);
      gain?.disconnect();
    }
  }

  private releaseMusic(playing: Music) {
    release(playing.source);
    playing.gain.disconnect();
  }

  private stopMusic() {
    if (process.env.NODE_ENV === "development" && this.playing) reportPlayback("mute");
    if (this.playing) this.releaseMusic(this.playing);
    if (this.fading) this.releaseMusic(this.fading);
    this.playing = this.fading = undefined;
  }
}
