"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EffectAudio, type AudioStatus, type PixelSound } from "./effect-audio";
import { EffectTimeline, type EffectEvent, type EffectFrame } from "./effect-timeline";

export function usePixelFeedback(showcase = false) {
  const [{ volume, audioStatus }, setAudio] = useState<{ volume: number; audioStatus: AudioStatus }>({
    volume: 0, audioStatus: "off",
  });
  const [audio] = useState(() => new EffectAudio((volume, audioStatus) => setAudio({ volume, audioStatus }), showcase ? "showcase" : "arena"));
  const [systemReduced, setSystemReduced] = useState(false);
  const [manualReduced, setManualReduced] = useState(false);
  const reduced = systemReduced || manualReduced;

  const crowd = useCallback(() => audio.crowd(), [audio]);
  const stopCrowd = useCallback(() => audio.stopCrowd(), [audio]);
  const stopAudio = useCallback(() => audio.stop(), [audio]);
  const sound = useCallback((cue: PixelSound) => {
    if (!document.hidden) audio.play(cue);
  }, [audio]);
  const setMotor = useCallback((running: boolean) => {
    audio.setMotor(running && !document.hidden);
  }, [audio]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    function updateMotion() {
      setSystemReduced(media.matches);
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
  }, [audio, stopAudio]);

  return {
    volume, audioStatus, toggleAudio: () => audio.toggle(), setVolume: (value: number) => audio.setVolume(value),
    sound, crowd, stopCrowd, setMotor, stopAudio, reduced, systemReduced, setManualReduced,
  };
}

export function usePixelEffects(now: () => number = Date.now) {
  const [timeline] = useState(() => new EffectTimeline());
  const [frame, setFrame] = useState<EffectFrame | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const feedback = usePixelFeedback(true);
  const { sound, stopAudio, reduced } = feedback;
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
    if (event.kind === "cheer") sound("cheer");
    if (event.kind === "knockout") sound("eliminated");
    refresh();
  }, [timeline, now, refresh, stopAudio, sound]);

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
