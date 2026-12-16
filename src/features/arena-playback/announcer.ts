import { ANNOUNCER_VERSION, announcementPriority, matchesGroupSize, type AnnouncerCue } from "../../shared/announcer/planner";
import { ALL_OUT_MS, DISPLAY_MS, tickCap, REGULATION_END_TICK, viewingSecondsAtTick } from "../../shared/replay/timing";
import { motion, type Cue } from "../../shared/ui/pixel/effect-timeline";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import { announcerGaps, announcerLines as lines, countdownSegments, racerCalls, type AnnouncerClip } from "./audio-catalog";
import type { ArenaView } from "./camera";
import type { ArenaFrame } from "./playback";

type Sample = Pick<ArenaFrame, "raceId" | "roundNumber" | "tick" | "ended" | "complete" | "eliminations" | "allOut">;

export type AnnouncerInput = {
  race: RaceSnapshot;
  now: number;
  sample: Sample | null;
  view: ArenaView;
  visibleCue: Cue | null;
  reset?: boolean;
  playing?: AnnouncerCue;
};

export type AnnouncerState = {
  race: RaceSnapshot;
  cues: readonly AnnouncerCue[];
  consumed: ReadonlySet<string>;
  through: number;
  now: number;
  sampled: boolean;
};

const catalog = new Map([
  ...Object.values(lines).flat(),
  ...[...racerCalls.values()].flatMap(pair => [pair.normal, pair.win]),
].map(clip => [clip.id, clip]));

// Only accept local clips and their original normal-speed timing. A broken
// schedule must not schedule arbitrary parts or invalidate the race itself.
function validAudio({ parts, duration, kind, cueIndex }: AnnouncerCue, race: RaceSnapshot) {
  if (!Array.isArray(parts) || !parts.length || parts.length > 3) return false;
  if (cueIndex !== undefined) {
    const segment = countdownSegments[cueIndex];
    const length = cueIndex === 3 && "raceStartsAt" in race
      ? Math.min(countdownSegments[3].duration, (Date.parse(race.raceEndsAt) - Date.parse(race.raceStartsAt)) / 1000)
      : segment?.duration;
    return Number.isInteger(cueIndex) && !!segment && length > 0 && (cueIndex === 3 ? kind === "raceStart" : kind === "countdown") &&
      parts.length === 1 && parts[0]?.clipId === lines.countdown[0].id && parts[0].delay === 0 &&
      parts[0].offset === segment.offset && parts[0].duration === length && duration === length;
  }
  let elapsed = 0;
  for (const part of parts) {
    const clip = catalog.get(part?.clipId);
    if (!clip || part.offset !== 0 || part.duration !== clip.duration || !Number.isFinite(part.delay) ||
      Math.abs(part.delay - elapsed) > 1e-8) return false;
    elapsed += clip.duration;
    if (clip.id.startsWith("intro-")) elapsed += announcerGaps.afterIntro;
    if (clip.id.startsWith("normal-") || clip.id.startsWith("win-")) elapsed += announcerGaps.afterName;
  }
  return Math.abs(elapsed - duration) < 1e-8;
}

function matchesEvent(race: Exclude<RaceSnapshot, { status: "WAITING" | "CANCELLED" }>, cue: AnnouncerCue) {
  const { kind, at, parts, tick, cueIndex } = cue;
  const matches = (i: number, pool: readonly AnnouncerClip[]) => pool.some(c => c.id === parts[i]?.clipId);
  const single = (pool: readonly AnnouncerClip[]) => parts.length === 1 && matches(0, pool);
  const close = Date.parse(race.bettingEndsAt);
  if (kind === "bettingOpen") return at < close - 10_000 && single(lines.bettingOpen);
  if (kind === "tenSecondsLeft") return at === close - 10_000 && single(lines.tenSecondsLeft);
  if (kind === "bettingClosed") return at === close && single(lines.bettingClosed);
  if (!("raceStartsAt" in race)) {
    return race.sequence === 2 && kind === "countdown" && cueIndex === 0 && tick === undefined &&
      at === close + 1000 && cue.deadline === close + 2000;
  }
  const start = Date.parse(race.raceStartsAt);
  if (kind === "countdown") return cueIndex !== undefined && at === start - (3 - cueIndex) * 1000;
  if (kind === "raceStart") return at === start && (cueIndex === 3 || single(lines.raceStart));
  if (kind === "allOut" || kind === "refund") {
    if (race.status !== "RESULT" || !("resultReason" in race) || tick !== undefined || !single(lines[kind])) return false;
    const end = Date.parse(race.raceEndsAt);
    return at >= end && cue.deadline === (kind === "allOut" ? at + ALL_OUT_MS : end + DISPLAY_MS);
  }
  if (kind === "winner") return race.status === "RESULT" && "winnerRacerId" in race && at === Date.parse(race.raceEndsAt) &&
    race.rankings[0]?.rank === 1 && race.rankings[0].racerId === race.winnerRacerId &&
    parts.length === 3 && matches(0, lines.winnerIntro) && matches(2, lines.winnerEnd) &&
    parts[1].clipId === racerCalls.get(race.winnerRacerId)?.win.id;
  if (at < start || at >= Date.parse(race.raceEndsAt)) return false;
  if (kind === "atmosphere") return single(lines.atmosphere) || single(lines.acceleration);
  if (!tick || !Number.isSafeInteger(tick) || tick < 0 || !race.timing || tick > tickCap(race.timing.overtimePlaybackRate) || tick >= race.timing.endTick ||
    Math.abs(at - start - viewingSecondsAtTick(tick, race.timing.overtimePlaybackRate) * 1000) >= 1) return false;
  if (kind === "impact") return single(lines.impact);
  if (kind === "overtime") return tick === REGULATION_END_TICK + 1 && single(lines.overtime);
  if (!Array.isArray(race.eliminations)) return false;
  const out = race.eliminations.findLastIndex(event => event?.tick === tick);
  if (out < 0) return false;
  const left = race.entries.length - out - 1;
  if (kind === "finalTwo") return left === 2 && single(lines.finalTwo);
  if (kind === "finalThree") return left === 3 && single(lines.finalThree);
  const size = kind === "group" ? 1 : 2;
  if (left < 3 || (parts.length !== size && !(left === 3 && parts.length === size + 1 && matches(size, lines.finalThree)))) return false;
  if (kind === "group") return matchesGroupSize(race.eliminations, tick, parts[0].clipId, race.timing.overtimePlaybackRate) &&
    (matches(0, lines.doubleElimination) || matches(0, lines.multiElimination));
  return parts[0].clipId === racerCalls.get(race.eliminations[out].racerId)?.normal.id && matches(1, lines.elimination);
}

function schedule(race: RaceSnapshot): readonly AnnouncerCue[] {
  if (race.status === "WAITING" || race.status === "CANCELLED") return [];
  const plan = race.announcerSchedule;
  if (plan?.version !== ANNOUNCER_VERSION || plan.raceId !== race.raceId || !Array.isArray(plan.cues)) return [];
  let end = -Infinity;
  for (const cue of plan.cues) {
    if (typeof cue?.kind !== "string" || !Object.hasOwn(announcementPriority, cue.kind) ||
      cue.key !== `${race.raceId}:${cue.kind}:${cue.at}` || cue.priority !== announcementPriority[cue.kind] ||
      !Number.isSafeInteger(cue.at) || !Number.isSafeInteger(cue.deadline) || !Number.isFinite(cue.duration) ||
      cue.at < end || !validAudio(cue, race) || !matchesEvent(race, cue)) return [];
    end = cue.at + Math.round(cue.duration * 1e6) / 1000;
    if (end > cue.deadline) return [];
  }
  const result = plan.cues.filter(cue => cue.kind === "allOut" || cue.kind === "refund");
  if (result.length && (result.length !== 2 || result[0].kind !== "allOut" || result[1].kind !== "refund" ||
    result[0].deadline !== result[1].at)) return [];
  return plan.cues;
}

// The pending stage authorizes one segment, never an inferred start time.
export function pendingThree(race: RaceSnapshot) {
  if (race.sequence === 2) return schedule(race).find(cue => cue.kind === "countdown");
}

// A sync without a picture can precede the corresponding draw. Wait for
// that frame, including the first paint of GO and the official podium.
function visible(cue: AnnouncerCue, { race, view, visibleCue }: AnnouncerInput, sample: Sample | null) {
  switch (cue.kind) {
    case "bettingOpen":
    case "tenSecondsLeft": return race.status === "BETTING" && race.bettingOpen;
    case "bettingClosed": return race.status === "LOCKED";
    case "countdown": return race.status === "LOCKED" && cue.cueIndex !== undefined && visibleCue === 3 - cue.cueIndex;
    case "allOut":
    case "refund": return sample?.complete && sample.allOut?.kind === cue.kind && sample.allOut.at === cue.at;
    case "winner": return race.status === "RESULT" && "winnerRacerId" in race && sample?.complete && view.mode === "winner" &&
      race.entries[view.lane]?.racerId === race.winnerRacerId;
    case "raceStart": return sample && !sample.ended && visibleCue === "GO!" && (cue.cueIndex === 3 || !sample.eliminations.length);
    default:
      if (!sample || sample.ended || sample.tick < (cue.tick ?? 0)) return false;
      if (cue.kind === "impact" || cue.kind === "overtime" || cue.kind === "atmosphere") return true;
      return sample.eliminations.some(event => event.tick === cue.tick);
  }
}

export function advanceAnnouncer(previous: AnnouncerState | null, input: AnnouncerInput) {
  const { race, now, playing } = input;
  const same = previous?.race.raceId === race.raceId && previous.race.roundNumber === race.roundNumber;
  const prior = same ? previous : null;
  const reset = !previous || input.reset || (!same && race.status !== "BETTING");
  const sample = input.sample?.raceId === race.raceId && input.sample.roundNumber === race.roundNumber
    ? input.sample : null;
  const cues = prior?.race === race ? prior.cues : schedule(race);
  const time = Math.max(prior?.now ?? now, now);
  const state: AnnouncerState = {
    race, cues, now: time, through: reset ? time : prior?.through ?? -Infinity,
    consumed: prior?.consumed ?? new Set(),
    sampled: !!sample || (!reset && !!prior?.sampled),
  };
  let stop = !!reset || !same || !cues.length || (!!playing && !cues.some(cue => cue.key === playing.key));
  if ("resultReason" in race && playing && playing.kind !== "allOut" && playing.kind !== "refund") stop = true;
  let speech: AnnouncerCue | null = null;
  if (reset || now < state.now) return { state, stop, speech };

  // Keep keys across stage extensions: publication can replace the close
  // call with THREE, and the official result can arrive after the end tick.
  for (const cue of cues) {
    if (cue.at > now) break;
    if (cue.at <= state.through || state.consumed.has(cue.key)) continue;
    // Allow a short rendering delay even on low-refresh displays. The next
    // cue interrupts any tail; never start an already expired announcement.
    const missedDeadline = now + cue.duration * 1000 > cue.deadline && now - cue.at > 100;
    const expired = now >= cue.deadline || missedDeadline ||
      (cue.kind !== "winner" && now - cue.at >= (cue.kind === "raceStart" ? motion.go : 1000));
    const joining = sample && !prior?.sampled && cue.kind !== "raceStart" && cue.kind !== "winner" &&
      (cue.tick !== undefined || cue.kind === "atmosphere");
    if (!expired && !joining && !visible(cue, input, sample)) continue;
    state.consumed = new Set(state.consumed).add(cue.key);
    if (expired || joining) continue;
    speech = cue;
    // Frame rounding or a clock correction can leave a tail on the audio
    // clock. Cut it (including scheduled parts) before starting the next cue.
    stop = stop || !!playing;
  }
  return { state, stop, speech };
}
