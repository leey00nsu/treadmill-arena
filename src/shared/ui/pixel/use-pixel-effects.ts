"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { reactionKind, type ReactionKind } from "../../cheers";
import {
  arenaSoundDefaults, EffectAudio, type ArenaSound, type AudioChannel, type AudioStatus, type InteractionSound, type PixelSound,
} from "./effect-audio";
import { EffectTimeline, type EffectEvent, type EffectFrame } from "./effect-timeline";

// A layout notice borrows the public shell's feedback without opening another audio context.
export type PixelFeedbackRef = RefObject<{ audio: EffectAudio; reduced: boolean } | null>;
export const PixelFeedbackTarget = createContext<PixelFeedbackRef | null>(null);

export const PixelFeedback = createContext<ReturnType<typeof useFeedbackOwner> | null>(null);

export function usePixelFeedback(initialReduced = false) {
  const feedback = useContext(PixelFeedback);
  if (!feedback?.arenaSound) throw new Error("Public feedback requires the public shell");
  // Keep the server cookie value for the first render of animated pages.
  const reduced = feedback.motionReady ? feedback.reduced : initialReduced;
  return { ...feedback, arenaSound: feedback.arenaSound, reduced };
}

export function useFeedbackOwner(mode: "home" | "showcase") {
  const [{ volume, audioStatus, arenaSound }, setAudio] = useState<{
    volume: number; audioStatus: AudioStatus; arenaSound?: ArenaSound;
  }>(() => ({
    volume: 0, audioStatus: "off", arenaSound: mode === "home" ? arenaSoundDefaults() : undefined,
  }));
  const [audio] = useState(() => new EffectAudio(
    (volume, audioStatus, arenaSound) => setAudio({ volume, audioStatus, arenaSound }), mode,
  ));
  const [systemReduced, setSystemReduced] = useState(false);
  const [manualReduced, setManual] = useState<boolean>();
  const reduced = systemReduced || !!manualReduced;

  const targetRef = useContext(PixelFeedbackTarget);
  useEffect(() => {
    if (!targetRef || mode === "showcase") return;
    const feedback = { audio, reduced };
    targetRef.current = feedback;
    return () => {
      if (targetRef.current === feedback) targetRef.current = null;
    };
  }, [audio, mode, reduced, targetRef]);

  function setManualReduced(value: boolean) {
    setManual(value);
    if (mode !== "showcase") {
      document.cookie = `arena-reduced-motion=${value ? "1" : "0; Max-Age=0"}; Path=/; SameSite=Lax`;
    }
  }

  const crowd = useCallback((kind: ReactionKind, sequence?: number) => {
    if (!document.hidden) audio.crowd(kind, sequence);
  }, [audio]);
  const retainCrowd = useCallback((active: ReadonlySet<number>) => audio.retainCrowd(active), [audio]);
  const stopCrowd = useCallback(() => audio.stopCrowd(), [audio]);
  const getMixer = useCallback(() => audio.mixer, [audio]);
  const stopEffects = useCallback(() => audio.stopEffects(), [audio]);
  const stopAudio = useCallback(() => audio.stop(), [audio]);
  const sound = useCallback((cue: PixelSound) => {
    if (!document.hidden) audio.play(cue);
  }, [audio]);
  const setMotor = useCallback((running: boolean) => {
    audio.setMotor(running && !document.hidden);
  }, [audio]);

  const enterArena = useCallback(() => audio.enterArena(), [audio]);
  const blockPlayback = useCallback((blocked: boolean) => audio.blockPlayback(blocked), [audio]);
  const stopArena = useCallback(() => audio.stopArena(), [audio]);
  const interact = useCallback((clip?: InteractionSound) => {
    if (!document.hidden) audio.interact(clip);
  }, [audio]);

  useLayoutEffect(() => {
    if (mode === "home") audio.restoreSettings();
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    function updateMotion() {
      setSystemReduced(media.matches);
      if (mode !== "showcase") setManual(document.cookie.split("; ").includes("arena-reduced-motion=1"));
    }
    updateMotion();
    media.addEventListener("change", updateMotion);
    function onVisibility() {
      if (document.hidden) audio.stop();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stopAudio);
    return () => {
      media.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stopAudio);
      audio.dispose();
    };
  }, [audio, mode, stopAudio]);

  return {
    enterArena, stopArena, interact, activate: () => audio.activate(), motionReady: manualReduced !== undefined,
    arenaSound, getMixer, setChannel: (key: AudioChannel, value: number) => audio.setChannel(key, value),
    blockPlayback, confirmSound: (enabled: boolean) => audio.confirmSound(enabled),
    retryAudio: () => audio.activate(true),
    volume, audioStatus, toggleAudio: () => audio.toggle(), setVolume: (value: number) => audio.setVolume(value),
    sound, crowd, stopCrowd, retainCrowd, setMotor, stopEffects, stopAudio, reduced, systemReduced, setManualReduced,
  };
}

export function usePixelEffects(now: () => number = Date.now) {
  const [timeline] = useState(() => new EffectTimeline());
  const [frame, setFrame] = useState<EffectFrame | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const feedback = useFeedbackOwner("showcase");
  const { sound, crowd, stopAudio, reduced } = feedback;
  const reduceMotion = useRef(false);
  useEffect(() => {
    // In-flight counters pick this up on the next tick, without rescheduling cues.
    reduceMotion.current = reduced;
  }, [reduced]);

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timeline.stop();
    stopAudio();
    setFrame(null);
  }, [timeline, stopAudio]);

  const refresh = useCallback(function tick() {
    window.clearTimeout(timer.current);
    if (document.hidden) return stop();
    const sample = timeline.sample(now(), reduceMotion.current);
    setFrame(sample.frame);
    if (sample.sound) sound(sample.sound);
    if (sample.nextMs !== undefined) {
      timer.current = window.setTimeout(tick, Math.ceil(sample.nextMs));
    }
  }, [timeline, now, sound, stop]);

  const play = useCallback((event: EffectEvent) => {
    if (document.hidden || !timeline.receive(event, now())) return;
    stopAudio();
    if (event.kind === "cheer") crowd(reactionKind(event.phrase));
    if (event.kind === "knockout") sound("eliminated");
    refresh();
  }, [timeline, now, refresh, stopAudio, sound, crowd]);

  useEffect(() => {
    function onVisibility() {
      if (document.hidden) stop();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stop);
      window.clearTimeout(timer.current);
      timeline.stop();
    };
  }, [timeline, stop]);

  return { frame, play, stop, ...feedback };
}
