import { useEffect, useState } from "react";
import { pendingThree } from "./announcer";
import { raceStatus, serverTimeAt, type ArenaSync } from "./sync";

export function RaceStatus({ sync }: { sync: ArenaSync }) {
  const { snapshot: race } = sync;
  const [at, setAt] = useState(sync.receivedAt);
  useEffect(() => {
    // Only the text clock needs a timer. Wake on the next displayed second
    // or the exact deadline, even for races that end on a fractional second.
    let timer: number;
    function update() {
      const at = performance.now();
      const now = serverTimeAt(sync, at);
      setAt(at);
      let remaining = 0;
      if (race.status === "BETTING") remaining = Date.parse(race.bettingEndsAt) - now;
      const three = pendingThree(race);
      if (three) remaining = three.deadline - now;
      if (race.sequence === 3) remaining = Date.parse(race.raceStartsAt) - now;
      let delay = remaining > 0 ? remaining % 1000 || 1000 : 0;
      if (race.status === "RACING") {
        const start = Date.parse(race.raceStartsAt);
        delay = Math.min(Date.parse(race.raceEndsAt) - now, 1000 - (now - start) % 1000);
      }
      if (delay > 0) timer = window.setTimeout(update, Math.ceil(delay));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [race, sync]);

  return <h2>{raceStatus(race, serverTimeAt(sync, Math.max(sync.receivedAt, at)))}</h2>;
}
