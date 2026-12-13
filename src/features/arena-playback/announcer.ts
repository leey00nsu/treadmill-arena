import { DISPLAY_MS, REGULATION_END_TICK, viewingSecondsAtTick } from "../../shared/replay/timing";
import { motion } from "../../shared/ui/pixel/effect-timeline";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import {
  announcerGaps, announcerLines as lines, countdownSegments, racerCalls, type AnnouncerClip,
} from "./audio-catalog";
import type { ArenaView } from "./camera";
import { impactLevel } from "./events";
import type { ArenaFrame } from "./playback";

const priority = {
  winner: 6, raceStart: 5, countdown: 5, overtime: 5,
  finalTwo: 4, group: 4, elimination: 3, finalThree: 3, impact: 2, atmosphere: 1,
  bettingOpen: 3, tenSecondsLeft: 3, bettingClosed: 3,
};
type Kind = keyof typeof priority;
type Part = { clip: AnnouncerClip; offset: number; duration: number; delay: number };

export type Announcement = {
  kind: Kind;
  key: string;
  cueIndex?: number;
  priority: number;
  /** Synchronized server ms. The entire utterance must fit before deadline. */
  at: number;
  deadline: number;
  /** Duration, buffer offsets and delays from the start of the utterance are seconds. */
  duration: number;
  parts: Part[];
};

type Sample = Pick<ArenaFrame, "raceId" | "roundNumber" | "tick" | "ended" | "complete" | "eliminations" | "collisions">;

export type AnnouncerInput = {
  race: RaceSnapshot;
  now: number;
  sample: Sample | null;
  view: ArenaView;
  goVisible: boolean;
  /** Reconnect, tab return or sound reactivation. Camera changes keep the cursor. */
  reset?: boolean;
  ready: ReadonlySet<string>;
  random: number;
  playing?: Pick<Announcement, "kind" | "priority"> | null;
};

export type AnnouncerState = {
  raceId: string | null;
  round: number;
  status: RaceSnapshot["status"];
  now: number;
  startsAt: number | null;
  nextCue: number | null;
  started: boolean;
  winner: boolean;
  tick: number | null;
  joinedTick: number | null;
  quietUntil: number;
  nextImpactAt: number;
  last: Partial<Record<Kind, string[]>>;
};

const quietMs = 8000;
const regulationMs = viewingSecondsAtTick(REGULATION_END_TICK) * 1000;

// Advance the event cursor even on failure. Only successful playback counts
// towards phrase rotation and permits the next countdown segment.
export function announcerStarted(state: AnnouncerState, speech: Announcement): AnnouncerState {
  const ids = speech.parts.map(part => part.clip.id);
  return {
    ...state,
    nextCue: speech.cueIndex === undefined ? state.nextCue : speech.cueIndex + 1,
    quietUntil: state.now + speech.duration * 1000 + quietMs,
    nextImpactAt: speech.kind === "impact" ? state.now + quietMs : state.nextImpactAt,
    last: { ...state.last, [speech.kind]: ids },
  };
}

type Out = { racerId: string; tick: number };

export function eliminationGroups(events: readonly Out[]) {
  const groups: { first: Out; last: Out; size: number; through: number }[] = [];
  for (const [index, event] of events.entries()) {
    const group = groups.at(-1);
    // One fixed window, including the endpoint even after a fractional tick conversion.
    if (!group || viewingSecondsAtTick(event.tick) - viewingSecondsAtTick(group.first.tick) > 1 + 1e-10) {
      groups.push({ first: event, last: event, size: 1, through: index + 1 });
    } else {
      group.size++;
      group.last = event;
      group.through++;
    }
  }
  return groups;
}

function latestImpact(sample: Sample, after: number) {
  const { collisions, tick } = sample;
  // External collision files can appear mid-race and contain thousands of contacts.
  let low = 0;
  let high = collisions.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (collisions[mid].tick <= tick) low = mid + 1;
    else high = mid;
  }
  for (let i = low - 1; i >= 0 && collisions[i].tick > after; i--) {
    if (impactLevel(collisions[i].strength100) === "max") return collisions[i];
  }
}

function phrase(...clips: AnnouncerClip[]) {
  let duration = 0;
  const parts = clips.map(clip => {
    const delay = duration;
    duration += clip.duration;
    if (clip.id.startsWith("intro-")) duration += announcerGaps.afterIntro;
    if (clip.id.startsWith("normal-") || clip.id.startsWith("win-")) duration += announcerGaps.afterName;
    return { clip, offset: 0, duration: clip.duration, delay };
  });
  return { parts, duration };
}

function singles(clips: readonly AnnouncerClip[]) {
  return clips.map(clip => phrase(clip));
}

function segment(index: number) {
  const { offset, duration } = countdownSegments[index];
  return [{ parts: [{ clip: lines.countdown[0], offset, duration, delay: 0 }], duration }];
}

function choose(input: AnnouncerInput, state: AnnouncerState, kind: Kind, target: string | number,
  deadline: number, options: ReturnType<typeof phrase>[]): Announcement | null {
  const { now, ready, random } = input;
  let choices = options.filter(option => now + option.duration * 1000 <= deadline &&
    option.parts.every(part => ready.has(part.clip.id)));
  if (!choices.length) return null;
  // Discard repeated variants only after checking duration and availability.
  // Fixed names and single-line roles may legitimately recur.
  for (const id of state.last[kind] ?? []) {
    const fresh = choices.filter(option => !option.parts.some(part => part.clip.id === id));
    if (fresh.length) choices = fresh;
  }
  // Prefer the explicit two-person call when available and not a repeat.
  const pair = choices.find(option => option.parts[0].clip === lines.doubleElimination[0]);
  const choice = pair ?? choices[Math.min(choices.length - 1, Math.floor(random * choices.length))];
  return { kind, key: `${state.raceId}:${kind}:${target}`, priority: priority[kind], at: now, deadline, ...choice };
}

type Published = Extract<RaceSnapshot, { raceStartsAt: string }>;

// Reserve the next survivor milestone even when a longer launch or overtime
// variation is available. Ordinary KOs may still yield to a higher-priority cue.
function milestoneDeadline(race: Published, tick: number) {
  const end = Date.parse(race.raceEndsAt);
  const next = eliminationGroups(race.eliminations).find(group => {
    const left = race.entries.length - group.through;
    return group.last.tick > tick && (left === 2 || left === 3);
  });
  return next ? Math.min(end, Date.parse(race.raceStartsAt) + viewingSecondsAtTick(next.last.tick) * 1000) : end;
}

function running(input: AnnouncerInput, state: AnnouncerState, race: Published,
  sample: Sample, previousTick: number, start: number) {
  const { now } = input;
  const end = Date.parse(race.raceEndsAt);
  const { tick, eliminations } = sample;
  const remaining = race.entries.length - eliminations.length;
  if (sample.ended || remaining < 2 || tick <= previousTick || state.joinedTick === null) return null;

  if (previousTick <= REGULATION_END_TICK && tick > REGULATION_END_TICK) {
    return choose(input, state, "overtime", REGULATION_END_TICK, milestoneDeadline(race, tick), singles(lines.overtime));
  }

  const newOut = (eliminations.at(-1)?.tick ?? 0) > previousTick;
  // Only a successfully started impact call consumes the interval. The tick
  // cursor still crosses suppressed contacts, so they never queue up.
  const hit = newOut || now < state.nextImpactAt ? undefined : latestImpact(sample, previousTick);
  if (!newOut && !hit && (now < state.quietUntil || input.playing)) return null;

  const groups = eliminationGroups(race.eliminations);
  const next = groups.find(group => group.last.tick > tick);
  const deadline = Math.min(end, tick <= REGULATION_END_TICK ? start + regulationMs : Infinity,
    next ? start + viewingSecondsAtTick(next.last.tick) * 1000 : Infinity);
  const group = groups.find(item => item.through === eliminations.length);
  if (newOut && group && group.last.tick <= tick && group.first.tick > state.joinedTick) {
    const target = `${group.last.tick}:${group.last.racerId}`;
    if (remaining === 2) return choose(input, state, "finalTwo", target, deadline, singles(lines.finalTwo));

    const name = racerCalls.get(group.first.racerId)?.normal;
    const kind = group.size === 1 ? "elimination" : "group";
    const variants = group.size === 1
      ? name ? lines.elimination.map(line => [name, line]) : []
      : (group.size === 2 ? [...lines.doubleElimination, ...lines.multiElimination] : lines.multiElimination)
        .map(line => [line]);
    // Three survivors can be announced in the same breath, never queued for later.
    if (remaining === 3) {
      const both = choose(input, state, kind, target, deadline,
        variants.map(parts => phrase(...parts, lines.finalThree[0])));
      if (both) return both;
    }
    const out = choose(input, state, kind, target, deadline, variants.map(parts => phrase(...parts)));
    if (remaining !== 3 || (group.size > 1 && out)) return out;
    return choose(input, state, "finalThree", target, deadline, singles(lines.finalThree)) ?? out;
  }

  if (newOut || (next && next.first.tick <= tick)) return null;
  if (hit) return choose(input, state, "impact", hit.tick, deadline, singles(lines.impact));
  state.quietUntil = now + quietMs;
  const mood = [...lines.atmosphere, ...lines.acceleration];
  return choose(input, state, "atmosphere", tick, deadline, singles(mood));
}

function beforeStart(input: AnnouncerInput, state: AnnouncerState, previous: AnnouncerState, changed: boolean) {
  const { race, now } = input;
  if (race.status !== "BETTING" && race.status !== "LOCKED") return null;
  const close = Date.parse(race.bettingEndsAt);
  if (race.status === "BETTING") {
    if (!race.bettingOpen || now >= close) return null;
    const warning = close - 10_000;
    if (changed) return choose(input, state, "bettingOpen", close, warning, singles(lines.bettingOpen));
    if (previous.now < warning && warning <= now && now < warning + 1000) {
      return choose(input, state, "tenSecondsLeft", warning, close, singles(lines.tenSecondsLeft));
    }
    return null;
  }

  const { startsAt, nextCue } = state;
  let deadline = startsAt ?? Infinity;
  if (startsAt !== null && nextCue !== null && nextCue < 3) {
    const due = startsAt - (3 - nextCue) * 1000;
    if (now >= due) {
      state.nextCue = null;
      const cue = choose(input, state, "countdown", due, due + 1000, segment(nextCue));
      return cue && { ...cue, cueIndex: nextCue };
    }
    deadline = due;
  }
  if (!changed && previous.status === "BETTING") {
    return choose(input, state, "bettingClosed", close, deadline, singles(lines.bettingClosed));
  }
  return null;
}

export function advanceAnnouncer(previous: AnnouncerState | null, input: AnnouncerInput) {
  const { race, now, view, playing } = input;
  const changed = previous?.raceId !== race.raceId || previous.round !== race.roundNumber;
  const prior = changed ? null : previous;
  const sample = input.sample?.raceId === race.raceId && input.sample.roundNumber === race.roundNumber
    ? input.sample : null;
  const startsAt = "raceStartsAt" in race ? Date.parse(race.raceStartsAt) : null;
  const rescheduled = prior?.startsAt != null && prior.startsAt !== startsAt;
  const reset = !previous || !!input.reset || (changed && race.status !== "BETTING");
  const baseline = reset || !prior;
  const time = Math.max(prior?.now ?? now, now);
  const tick = sample ? Math.max(prior?.tick ?? 0, sample.tick) : prior?.tick ?? null;
  // A reconnect can precede the first drawn replay sample. Preserve the high
  // water mark, but consume everything up to that sample before speaking again.
  const joining = baseline || prior.joinedTick === null;
  const state: AnnouncerState = {
    raceId: race.raceId, round: race.roundNumber, status: race.status, now: time, startsAt,
    tick, joinedTick: joining ? (sample ? tick : null) : prior.joinedTick,
    started: !!prior?.started || (baseline && startsAt !== null && time >= startsAt),
    winner: !!prior?.winner || (baseline && race.status === "RESULT"),
    nextCue: baseline || rescheduled ? null : prior.nextCue,
    quietUntil: Math.max(baseline ? time + quietMs : prior.quietUntil, (startsAt ?? -Infinity) + quietMs),
    nextImpactAt: prior?.nextImpactAt ?? -Infinity,
    last: previous?.last ?? {},
  };
  if (race.status === "LOCKED" && startsAt !== null && (baseline || prior.startsAt === null) &&
    startsAt - time >= 3000 && (!baseline || startsAt - time > 3000)) state.nextCue = 0;

  let stop = changed || reset || race.status === "CANCELLED" || (rescheduled && playing?.kind === "countdown");
  function result(speech: Announcement | null) {
    if (playing && !stop && speech) {
      if (speech.priority >= priority.raceStart && speech.priority > playing.priority) stop = true;
      else speech = null;
    }
    return { state, stop, speech };
  }

  if (reset || now < time || race.status === "WAITING" || race.status === "CANCELLED") return result(null);

  if (race.status === "RESULT") {
    if (state.winner || !sample?.complete || view.mode !== "winner" ||
      race.entries[view.lane]?.racerId !== race.winnerRacerId) return result(null);
    state.winner = true;
    stop = true;
    const name = racerCalls.get(race.winnerRacerId)?.win;
    if (!name) return result(null);
    const options = lines.winnerIntro.flatMap(intro => lines.winnerEnd.map(end => phrase(intro, name, end)));
    return result(choose(input, state, "winner", race.winnerRacerId, Date.parse(race.raceEndsAt) + DISPLAY_MS, options));
  }

  if (startsAt === null || now < startsAt) return result(beforeStart(input, state, previous, changed));
  if (!sample || !("raceStartsAt" in race)) return result(null);
  if (!state.started && input.goVisible && !sample.ended && !sample.eliminations.length && now < startsAt + motion.go) {
    state.started = true;
    const options = state.nextCue === 3 ? segment(3) : singles(lines.raceStart);
    state.nextCue = null;
    return result(choose(input, state, "raceStart", startsAt, milestoneDeadline(race, sample.tick), options));
  }
  if (now >= startsAt + motion.go) state.started = true;
  if (joining || prior.tick === null) return result(null);
  return result(running(input, state, race, sample, prior.tick, startsAt));
}
