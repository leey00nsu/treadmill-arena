import type { CollisionRow } from "../replay/collisions";
import { ALL_OUT_MS, DISPLAY_MS, REGULATION_END_TICK, viewingMsAtTick, viewingSecondsAtTick } from "../replay/timing";
import { announcerGaps, announcerLines as lines, countdownSegments, racerCalls, type AnnouncerClip } from "./catalog";
import { createRotation, type AnnouncerRotation } from "./rotation";

export const ANNOUNCER_VERSION = 1;
export const announcementPriority = {
  allOut: 6, refund: 6, winner: 6, raceStart: 5, countdown: 5, overtime: 5,
  finalTwo: 4, group: 4, elimination: 3, finalThree: 3, impact: 2, atmosphere: 1,
  bettingOpen: 3, tenSecondsLeft: 3, bettingClosed: 3,
} as const;
type Kind = keyof typeof announcementPriority;

export type AnnouncerCue = {
  kind: Kind;
  key: string;
  priority: number;
  /** Server clock in ms. No part may extend past the deadline. */
  at: number;
  deadline: number;
  tick?: number;
  cueIndex?: number;
  /** Normal-speed audio seconds, including gaps, even during overtime. */
  duration: number;
  parts: { clipId: string; offset: number; duration: number; delay: number }[];
};

export type AnnouncerSchedule = {
  version: typeof ANNOUNCER_VERSION;
  raceId: string;
  cues: AnnouncerCue[];
};

export type AnnouncerPlan = AnnouncerSchedule & {
  phase: "betting" | "running" | "result";
  rotation: AnnouncerRotation;
};

type Out = { racerId: string; tick: number };
type PublishedRace = {
  fixedStart?: boolean;
  publishedAt: number;
  raceStartsAt: number;
  endTick: number;
  overtimePlaybackRate: number;
  racerCount: number;
  eliminations: readonly Out[];
  impactTicks: readonly number[];
};

export function maxImpactTicks(rows: readonly CollisionRow[] = []) {
  const ticks = new Set<number>();
  for (const row of rows) if (row[6] >= 600) ticks.add(row[0]);
  return [...ticks].sort((a, b) => a - b);
}

export function eliminationGroups(events: readonly Out[], rate: number) {
  const groups: { first: Out; last: Out; size: number; through: number }[] = [];
  for (const [index, event] of events.entries()) {
    const group = groups.at(-1);
    // The window stays anchored at the first event and includes the full second.
    if (!group || viewingSecondsAtTick(event.tick, rate) - viewingSecondsAtTick(group.first.tick, rate) > 1 + 1e-10) {
      groups.push({ first: event, last: event, size: 1, through: index + 1 });
    } else {
      group.size++;
      group.last = event;
      group.through++;
    }
  }
  return groups;
}

export function matchesGroupSize(events: readonly Out[], tick: number | undefined, clipId: string, rate: number) {
  const group = eliminationGroups(events, rate).find(item => item.last.tick === tick);
  return !!group && group.size >= 2 && (group.size === 2 || clipId !== lines.doubleElimination[0].id);
}

function phrase(...clips: AnnouncerClip[]) {
  let duration = 0;
  const parts = clips.map(clip => {
    const delay = duration;
    duration += clip.duration;
    if (clip.id.startsWith("intro-")) duration += announcerGaps.afterIntro;
    if (clip.id.startsWith("normal-") || clip.id.startsWith("win-")) duration += announcerGaps.afterName;
    return { clipId: clip.id, offset: 0, duration: clip.duration, delay };
  });
  return { parts, duration };
}

function segment(cueIndex: number, availableMs = Infinity) {
  const { offset, duration: full } = countdownSegments[cueIndex];
  const duration = Math.min(full, availableMs / 1000);
  return { cueIndex, duration, parts: [{ clipId: lines.countdown[0].id, offset, duration, delay: 0 }] };
}

function durationMs({ duration }: { duration: number }) {
  // Catalog precision is microseconds. Round up only after adding all gaps.
  return Math.ceil(Math.round(duration * 1e6) / 1000);
}

function extend(plan: AnnouncerPlan, phase: AnnouncerPlan["phase"]) {
  const { rotation, pick } = createRotation(plan.raceId, plan.rotation);
  const cues = [...plan.cues];
  function add(kind: Kind, at: number, deadline: number, audio: ReturnType<typeof phrase>, tick?: number) {
    cues.push({
      kind, key: `${plan.raceId}:${kind}:${at}`, priority: announcementPriority[kind],
      at, deadline, ...audio, ...(tick !== undefined && { tick }),
    });
  }
  function single(kind: "allOut" | "refund" | "bettingOpen" | "tenSecondsLeft" | "raceStart" | "overtime" | "impact" | "atmosphere",
    at: number, deadline: number, tick?: number) {
    const line = pick(kind, clip => durationMs(clip) <= deadline - at);
    if (!line) return;
    add(kind, at, deadline, phrase(line), tick);
    return line;
  }
  return { plan: { ...plan, phase, rotation, cues }, add, single, pick };
}

export function planBetting(
  { raceId, opensAt, bettingEndsAt }: { raceId: string; opensAt: number; bettingEndsAt: number },
  rotation: AnnouncerRotation = {},
): AnnouncerPlan {
  const { plan, single, add } = extend({
    version: ANNOUNCER_VERSION, raceId, phase: "betting", rotation, cues: [],
  }, "betting");
  const warning = bettingEndsAt - 10_000;
  single("bettingOpen", opensAt, warning);
  if (warning >= opensAt) single("tenSecondsLeft", warning, bettingEndsAt);
  // Publication may replace this provisional call with the countdown.
  add("bettingClosed", bettingEndsAt, bettingEndsAt + 3000, phrase(lines.bettingClosed[0]));
  return plan;
}

// Use the same key and clip before and after publication. Only THREE is
// authorized by the close time alone, even if the file check takes two seconds.
export function appendThree(cues: AnnouncerCue[], raceId: string, at: number) {
  const close = cues.at(-1);
  if (close?.kind === "bettingClosed" && close.at + durationMs(close) > at) cues.pop();
  cues.push({
    kind: "countdown", key: `${raceId}:countdown:${at}`, priority: announcementPriority.countdown,
    at, deadline: at + 1000, ...segment(0),
  });
}

const quietMs = 8000;

export function planRace(previous: AnnouncerPlan, race: PublishedRace): AnnouncerPlan {
  if (previous.phase !== "betting") return previous;
  const { raceStartsAt: start, endTick, racerCount } = race;
  const { plan, add, single, pick } = extend(previous, "running");
  const { cues } = plan;
  const atTick = (tick: number) => start + viewingMsAtTick(tick, race.overtimePlaybackRate);
  const regulationEnd = atTick(REGULATION_END_TICK);
  const end = atTick(endTick);
  const groups = eliminationGroups(race.eliminations, race.overtimePlaybackRate);
  const milestone = (tick: number) => {
    const next = groups.find(group => group.last.tick > tick && [2, 3].includes(racerCount - group.through));
    return next ? atTick(next.last.tick) : end;
  };

  if (race.fixedStart || start - race.publishedAt >= 3000) {
    appendThree(cues, plan.raceId, start - 3000);
    for (let index = 1; index < 3; index++) {
      const at = start - (3 - index) * 1000;
      add("countdown", at, at + 1000, segment(index));
    }
    // Truncate GO only at the official end, never for an early impact or KO.
    add("raceStart", start, end, segment(3, end - start), 0);
  } else {
    single("raceStart", start, milestone(0), 0);
  }

  function announceOut(group: typeof groups[number], at: number, deadline: number) {
    const left = racerCount - group.through;
    const tick = group.last.tick;
    const fits = (audio: ReturnType<typeof phrase>) => durationMs(audio) <= deadline - at;
    if (left === 2) {
      const two = phrase(lines.finalTwo[0]);
      if (fits(two)) add("finalTwo", at, deadline, two, tick);
      return;
    }

    const name = racerCalls.get(group.first.racerId)?.normal;
    const kind = group.size === 1 ? "elimination" : "group";
    const three = lines.finalThree[0];
    function attempt(suffix: AnnouncerClip[]) {
      if (kind === "elimination" && !name) return;
      const prefix = kind === "elimination" && name ? [name] : [];
      const line = pick(kind, clip => (group.size === 2 || clip !== lines.doubleElimination[0]) &&
        fits(phrase(...prefix, clip, ...suffix)));
      if (line) {
        add(kind, at, deadline, phrase(...prefix, line, ...suffix), tick);
        return true;
      }
    }
    // A pair/group outranks a separate three-survivor call. A single name yields to it.
    if (left === 3) {
      if (attempt([three])) return;
      if (kind === "elimination" && fits(phrase(three))) {
        add("finalThree", at, deadline, phrase(three), tick);
        return;
      }
    }
    attempt([]);
  }

  const overtimeTick = REGULATION_END_TICK + 1;
  const ticks = new Set(groups.map(group => group.last.tick));
  for (const tick of race.impactTicks) if (tick > 0 && tick < endTick) ticks.add(tick);
  if (endTick > REGULATION_END_TICK) ticks.add(overtimeTick);
  ticks.add(endTick);
  let nextImpactAt = start;
  let quietUntil = start + quietMs;

  function freeAt() {
    const last = cues.at(-1)!;
    return last.at + durationMs(last);
  }

  // Between real events the only possible new cue is eight seconds after silence began.
  for (const tick of [...ticks].sort((a, b) => a - b)) {
    const at = atTick(tick);
    const next = groups.find(group => group.last.tick >= tick);
    const boundary = (time: number, group: typeof next) => Math.min(end,
      group ? atTick(group.last.tick) : end, time <= regulationEnd ? regulationEnd : end);
    quietUntil = Math.max(quietUntil, freeAt() + quietMs);
    while (quietUntil < at && (!next || quietUntil < atTick(next.first.tick))) {
      const mood = single("atmosphere", quietUntil, boundary(quietUntil, next));
      quietUntil += quietMs + (mood ? durationMs(mood) : 0);
    }
    // Never backfill a missed opportunity inside a group or at a higher priority event.
    quietUntil = Math.max(quietUntil, at + 1);
    if (tick === endTick || (next?.last.tick === tick && racerCount - next.through < 2)) break;
    if (at < freeAt()) continue;
    if (tick === overtimeTick) {
      single("overtime", at, milestone(tick), tick);
    } else if (next?.last.tick === tick) {
      const following = groups[groups.indexOf(next) + 1];
      announceOut(next, at, boundary(at, following));
    } else if (at >= nextImpactAt && (!next || next.first.tick > tick)) {
      if (single("impact", at, boundary(at, next), tick)) nextImpactAt = at + quietMs;
    }
  }
  return plan;
}

export function planResult(previous: AnnouncerPlan, { raceEndsAt, winnerRacerId, allOutAt }: {
  raceEndsAt: number; winnerRacerId: string | null; allOutAt?: number;
}): AnnouncerPlan {
  if (previous.phase !== "running") return previous;
  // A missing winner by itself never authorizes a refund announcement.
  if (!winnerRacerId) {
    if (allOutAt === undefined) return previous;
    const { plan, single } = extend(previous, "result");
    const refundAt = allOutAt + ALL_OUT_MS;
    single("allOut", allOutAt, refundAt);
    single("refund", refundAt, raceEndsAt + DISPLAY_MS);
    return plan;
  }
  const name = racerCalls.get(winnerRacerId)?.win;
  if (!name) return previous;
  const { plan, add, pick } = extend(previous, "result");
  const audio = phrase(pick("winnerIntro")!, name, pick("winnerEnd")!);
  add("winner", raceEndsAt, raceEndsAt + DISPLAY_MS, audio);
  return plan;
}
