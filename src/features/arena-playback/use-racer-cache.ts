import { useEffect, useRef } from "react";
import type { RacerCache } from "./racer-cache";

// Keep Three and GLTFLoader behind the scene's dynamic import.
export function useRacerCache() {
  const ref = useRef<RacerCache | null>(null);
  useEffect(() => {
    function dispose() {
      ref.current?.dispose();
      ref.current = null;
    }
    function leave(event: PageTransitionEvent) {
      if (!event.persisted) dispose();
    }
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      dispose();
    };
  }, []);
  return ref;
}

export type RacerCacheRef = ReturnType<typeof useRacerCache>;
