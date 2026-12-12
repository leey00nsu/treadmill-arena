"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EffectAudio } from "./effect-audio";
import { EffectTimeline, type EffectEvent, type EffectFrame } from "./effect-timeline";

export function usePixelEffects(now: () => number = Date.now) {
  const [timeline] = useState(() => new EffectTimeline());
  const [frame, setFrame] = useState<EffectFrame | null>(null);
  const [audioStatus, setAudioStatus] = useState<"off" | "starting" | "on" | "failed">("off");
  const audio = useRef<EffectAudio | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [systemReduced, setSystemReduced] = useState(false);
  const [manualReduced, setManualReduced] = useState(false);
  const reduced = systemReduced || manualReduced;
  const reduceMotion = useRef(false);
  useEffect(() => {
    // In-flight counters pick this up on the next tick, without rescheduling cues.
    reduceMotion.current = reduced;
  }, [reduced]);

  const mute = useCallback((failed = false) => {
    audio.current?.disable();
    audio.current = null;
    setAudioStatus(failed ? "failed" : "off");
  }, []);

  async function toggleAudio() {
    if (audio.current) return mute();
    const player = new EffectAudio();
    audio.current = player;
    setAudioStatus("starting");
    const enabled = await player.enable();
    if (audio.current !== player) return;
    if (enabled) setAudioStatus("on");
    else mute(true);
  }

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    timeline.stop();
    audio.current?.stop();
    setFrame(null);
  }, [timeline]);

  const refresh = useCallback(function tick() {
    window.clearTimeout(timer.current);
    if (document.hidden) return stop();
    const sample = timeline.sample(now(), reduceMotion.current);
    setFrame(sample.frame);
    if (sample.sound) {
      try {
        audio.current?.play(sample.sound);
      } catch {
        mute(true);
      }
    }
    if (sample.nextMs !== undefined) {
      timer.current = window.setTimeout(tick, Math.ceil(sample.nextMs));
    }
  }, [timeline, now, mute, stop]);

  const play = useCallback((event: EffectEvent) => {
    if (document.hidden || !timeline.receive(event, now())) return;
    audio.current?.stop();
    refresh();
  }, [timeline, now, refresh]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    function updateMotion() {
      setSystemReduced(media.matches);
    }
    function onVisibility() {
      if (document.hidden) stop();
    }
    updateMotion();
    media.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", stop);
    return () => {
      media.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", stop);
      window.clearTimeout(timer.current);
      timeline.stop();
      audio.current?.disable();
      audio.current = null;
    };
  }, [timeline, stop]);

  return {
    frame, play, stop, audioStatus, toggleAudio, mute,
    reduced, systemReduced, setManualReduced,
  };
}
