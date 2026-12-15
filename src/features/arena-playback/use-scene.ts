import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { nameplates } from "./labels";
import type { RacerCacheRef } from "./use-racer-cache";
import type { mountScene, RenderedFrame, SceneInput } from "./scene";

type Plates = ReturnType<typeof nameplates>;

// Layout effects switch the label nodes and the requested race before the
// next paint. Only a graphics retry replaces the renderer.
export function useScene(cache: RacerCacheRef, input: SceneInput,
  draw: (frame: RenderedFrame, first: boolean, plates: Plates) => void,
  onFailure?: () => void) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountScene> | null>(null);
  const plates = useRef<Plates | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{ raceId?: string }>();
  const [delayed, setDelayed] = useState(false);
  const [displayed, setDisplayed] = useState<string | null>(null);
  const { race } = input;
  const raceId = race?.raceId;
  const [started, setStarted] = useState(!!race);
  if (!started && race) setStarted(true);
  const read = useEffectEvent(() => input);
  const drawn = useEffectEvent((frame: RenderedFrame, first: boolean) => {
    if (!race || !plates.current) return;
    if (first) {
      setDisplayed(race.raceId);
      setDelayed(frame.delayed);
    }
    draw(frame, first, plates.current);
  });
  const fail = useEffectEvent((id?: string) => {
    if (!id) setDisplayed(null);
    setFailure({ raceId: id });
    onFailure?.();
  });

  useLayoutEffect(() => {
    scene.current?.prepare(race);
  }, [race]);
  useLayoutEffect(() => {
    const next = nameplates(overlay.current!);
    plates.current = next;
    return () => {
      next.dispose();
      plates.current = null;
    };
  }, [raceId]);

  useEffect(() => {
    if (!started) return;
    let disposed = false;
    void import("./scene").then(({ mountScene }) => {
      if (disposed || !host.current) return;
      scene.current = mountScene(host.current, cache, () => read(), (frame, first) => {
        // Commit labels, controls and effects before the browser presents
        // the first frame of the new lineup. Ordinary frames stay batched.
        if (first) flushSync(() => drawn(frame, true));
        else drawn(frame, false);
      }, id => { if (!disposed) fail(id); });
    }).catch(() => { if (!disposed) fail(); });
    return () => {
      disposed = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [cache, attempt, started]);

  const graphics = !!failure && failure.raceId === undefined;
  const failed = graphics || (!!failure && failure.raceId === raceId);
  function retry() {
    setFailure(undefined);
    if (graphics) setAttempt(n => n + 1);
    else scene.current?.prepare(race, true);
  }
  const snapshot = input.sync.snapshot;
  const cancelled = snapshot.status === "CANCELLED" && displayed === snapshot.raceId;
  return {
    host, overlay, failed, graphics, retry, visible: displayed !== null,
    delayed: delayed && displayed === raceId && !input.frozen && input.playback.status !== "error",
    matches: displayed === raceId,
    previousLabel: displayed !== null && displayed !== raceId
      ? (cancelled ? "취소된 경기 화면" : "이전 경기 화면") : null,
  };
}
