import { announcerLines as lines, type AnnouncerClip } from "./catalog";

const pools = {
  bettingOpen: lines.bettingOpen,
  tenSecondsLeft: lines.tenSecondsLeft,
  raceStart: lines.raceStart,
  overtime: lines.overtime,
  impact: lines.impact,
  atmosphere: [...lines.atmosphere, ...lines.acceleration],
  elimination: lines.elimination,
  group: [...lines.doubleElimination, ...lines.multiElimination],
  allOut: lines.allOut,
  refund: lines.refund,
  winnerIntro: lines.winnerIntro,
  winnerEnd: lines.winnerEnd,
};

type Role = keyof typeof pools;
type Cycle = { cycle: number; remaining: string[]; last: string };
export type AnnouncerRotation = Partial<Record<Role, Cycle>>;

// A local FNV-1a seed and xorshift32 keep the shuffle independent of the simulation.
function shuffle(ids: string[], seed: string) {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
  if (!state) state = 1;
  for (let i = ids.length - 1; i > 0; i--) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const j = (state >>> 0) % (i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

export function createRotation(raceId: string, prior: AnnouncerRotation) {
  const rotation = { ...prior };

  function pick(role: Role, fits: (clip: AnnouncerClip) => boolean = () => true) {
    const pool: readonly AnnouncerClip[] = pools[role];
    const eligible = pool.filter(fits);
    if (!eligible.length) return;
    const previous = rotation[role];
    let cycle = previous?.cycle ?? 0;
    let remaining = previous?.remaining ?? [];
    const available = eligible.filter(clip => eligible.length === 1 || clip.id !== previous?.last);
    const find = () => {
      const pair = lines.doubleElimination[0];
      if (available.includes(pair) && remaining.includes(pair.id)) return pair;
      for (const id of remaining) {
        const clip = available.find(candidate => candidate.id === id);
        if (clip) return clip;
      }
    };
    let selected = find();
    if (!selected) {
      // Keep deferred lines at the front. Only refill the exhausted subset.
      const refill = (remaining.length ? eligible : pool).map(clip => clip.id);
      remaining = [...remaining, ...shuffle(refill, `${raceId}:${role}:${++cycle}`)];
      selected = find()!;
    }
    const last = selected.id;
    rotation[role] = { cycle, remaining: remaining.filter(id => id !== last), last };
    return selected;
  }
  return { rotation, pick };
}
