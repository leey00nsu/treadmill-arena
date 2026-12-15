import type { ReactionKind } from "../../shared/cheers";
import { LEGACY_TICK_CAP, PHYSICS_TICKS_PER_SECOND, REGULATION_END_TICK, tickCap } from "../../shared/replay/timing";
import type { TrackPreset } from "../../shared/replay/track";
import { nextBetRecord, settleBet, type BetRecord } from "../betting/rules";
import type { CollectionItem, Equipment, Grade } from "../collection/types";
import { ACHIEVEMENT_VERSION, ALL_OUT_AWARD_VERSION, achievements, fanClubs, rewardById, type Achievement } from "./catalog.server";

// One official, non-refunded settlement per account and race. Entry IDs are
// race-local. Racer IDs (used for fandom and consecutive picks) are permanent.
export type SettledPrediction = {
  type: "settlement";
  entryId: string;
  entries: readonly {
    id: string;
    racerId: string;
    finalRank: number;
    userBetPool: number;
    eliminatedAtTick: number | null;
    strongCollisions: number | null;
  }[];
  track: TrackPreset;
  endTick: number;
  overtimePlaybackRate: 2 | 3;
  amount: number;
  receipts: readonly { allIn: boolean; amount: number }[];
  firstEquipment: Equipment | null;
  balanceAfter: number;
  hasPendingBet: boolean;
};

export type ReactionResult = {
  type: "reaction-result";
  winnerRacerId: string | null;
  betRacerId: string | null;
  reactions: readonly {
    kind: ReactionKind;
    racerId: string;
    viewingMs: number;
    eliminatedAtMs: number | null;
  }[];
};

// Inputs are verified server facts. The source ledger deduplicates successful
// requests and emits a single result and a single qualifying view per race.
export type AchievementActivity =
  | SettledPrediction
  | ReactionResult
  | { type: "reaction"; raceId: string; kind: ReactionKind; golden?: boolean }
  | { type: "marquee" }
  | { type: "view" }
  | { type: "all-out-view" }
  | { type: "all-out-refund"; allIn: boolean }
  | { type: "refund"; balanceAfter: number; allOut?: { raceId: string; amount: number; allIn: boolean } }
  | { type: "daily"; kstDate: string; balanceAfter: number }
  | { type: "relief"; balanceAfter: number }
  | { type: "purchase"; grade: Grade; balanceAfter: number }
  | { type: "equipment"; equipped: Equipment };

export type AchievementProgress = {
  sequence: string;
  values: Record<string, number>;
  record: BetRecord;
  ranks: number[];
  lastRacer: string | null;
  samePicks: number;
  sameLosses: number;
  lastDay: number | null;
  reactionRace: string | null;
  raceCheers: number;
};

export function initialAchievementProgress(): AchievementProgress {
  return {
    sequence: "0", values: {},
    record: { betWins: 0, betLosses: 0, currentStreak: 0, maxWinStreak: 0 },
    ranks: [], lastRacer: null, samePicks: 0, sameLosses: 0, lastDay: null,
    reactionRace: null, raceCheers: 0,
  };
}

const trackKeys: Record<TrackPreset, string> = {
  HIGH_SPEED: "speed", STEEP_INCLINE: "climber", SLIPPERY: "ice", BRAWL: "brawl", STANDARD: "classic",
};

function increment(values: Record<string, number>, key: string) {
  values[key] = (values[key] ?? 0) + 1;
}

function newtonThreshold(bet: SettledPrediction, activityVersion: number) {
  // V1–4 settlements have no stored playback rate and retain the 5,400-tick rule.
  if (activityVersion < 5) return LEGACY_TICK_CAP;
  const { endTick, overtimePlaybackRate } = bet;
  if (!Number.isInteger(endTick) || endTick < 1 || endTick > tickCap(overtimePlaybackRate)) {
    throw new Error("Invalid settlement timing");
  }
  return REGULATION_END_TICK + 9 * PHYSICS_TICKS_PER_SECOND * overtimePlaybackRate;
}

function predict(state: AchievementProgress, bet: SettledPrediction, activityVersion: number) {
  const v = state.values;
  const entry = bet.entries.find(e => e.id === bet.entryId);
  const winner = bet.entries.find(e => e.finalRank === 1);
  if (!entry || !winner) throw new Error("Incomplete achievement settlement");
  const { finalRank: rank, racerId, eliminatedAtTick: tick } = entry;
  const { status, payout } = settleBet(bet.amount, rank);
  state.record = nextBetRecord(state.record, status);
  if (status === "WON") v.intuition = v["win-collector"] = state.record.betWins;
  if (status !== "DRAW") {
    v.prophet = v["burning-dice"] = v.future = v["golden-dice"] = Math.max(0, state.record.currentStreak);
    v.indicator = v["broken-wallet"] = Math.max(0, -state.record.currentStreak);
  }
  if (status === "WON" && bet.receipts.some(r => r.allIn && r.amount >= 100)) v["all-in"] = 1;
  if (status === "LOST" && bet.balanceAfter === 0 && !bet.hasPendingBet) increment(v, "life-jacket");
  if (rank === 4) v["break-even"] = 1;
  if (rank === 2) increment(v, "runner-up");
  if (rank === 5) increment(v, "fifth");
  v.silver = rank === 2 ? (v.silver ?? 0) + 1 : 0;
  const steps = v.stairs ?? 0;
  v.stairs = rank === 4 ? 1 : rank === 4 - steps ? steps + 1 : 0;
  if (rank <= 8 && !state.ranks.includes(rank)) state.ranks.push(rank);
  if (rank <= 8) v.ranks = state.ranks.length;

  const same = state.lastRacer === racerId;
  if (same && state.sameLosses >= 5 && rank === 1) v.loyal = 1;
  if (!same && state.samePicks >= 5 && winner.racerId === state.lastRacer) v.traitor = 1;
  state.samePicks = same ? state.samePicks + 1 : 1;
  state.sameLosses = status === "LOST" ? (same ? state.sameLosses : 0) + 1 : 0;
  state.lastRacer = racerId;

  if (tick !== null) {
    if (tick <= PHYSICS_TICKS_PER_SECOND) v["one-second"] = 1;
    if (racerId === "instant-noodle-cup" && tick <= 3 * PHYSICS_TICKS_PER_SECOND) v["noodle-time"] = 1;
    if (racerId === "smartphone" && bet.track === "SLIPPERY" &&
      !bet.entries.some(e => e.eliminatedAtTick !== null && e.eliminatedAtTick < tick)) v.waterproof = 1;
  }

  const club = fanClubs.find(c => c.racerId === racerId);
  if (club) increment(v, club.fan.id);
  if (rank !== 1) return payout;

  const pools = bet.entries.map(e => e.userBetPool).filter(n => n > 0);
  if (pools.length >= 2 && entry.userBetPool === Math.min(...pools)) v.underdog = 1;
  if (bet.amount === 1) v.penny = 1;
  if (club) {
    increment(v, club.regular.id);
    increment(v, club.master.id);
    v.completionist = fanClubs.filter(c => v[c.regular.id] > 0).length;
    const outfit = bet.firstEquipment;
    if (outfit?.avatar === club.regular.rewards[0].id &&
      (outfit.title === club.fan.rewards[0].id || outfit.title === club.master.rewards[0].id)) v.taste = 1;
  }
  increment(v, trackKeys[bet.track]);
  v.terrain = Object.values(trackKeys).filter(k => v[k] > 0).length;
  if (bet.endTick > REGULATION_END_TICK) {
    v.overtime = 1;
    increment(v, "survivor");
  }
  if (bet.endTick >= newtonThreshold(bet, activityVersion)) v["newton-limit"] = 1;
  const collisions = entry.strongCollisions ?? 0;
  if (collisions >= 5) v.bulldozer = 1;
  if (racerId === "tennis-ball" && collisions >= 10) v.rolling = 1;
  if (racerId === "egg" && bet.entries.some(e => e.racerId === "brick")) v["egg-rock"] = 1;
  if (racerId === "banana" && bet.track === "SLIPPERY") v.sliding = 1;
  if (racerId === "rubber-duck" && bet.track === "SLIPPERY") v.swimmer = 1;
  if (racerId === "brick" && bet.track === "BRAWL") v.heavy = 1;
  if (racerId === "toy-car" && bet.track === "HIGH_SPEED") v.speeding = 1;
  return payout;
}

function reactionResult(v: Record<string, number>, result: ReactionResult) {
  const { reactions, winnerRacerId, betRacerId } = result;
  if (reactions.some(r => r.kind === "boo" && r.eliminatedAtMs !== null &&
    r.eliminatedAtMs >= r.viewingMs && r.eliminatedAtMs - r.viewingMs <= 3000)) increment(v, "curse");
  if (winnerRacerId === null) return;
  const winners = reactions.filter(r => r.racerId === winnerRacerId);
  if (winners.some(r => r.kind === "cheer")) increment(v, "cheer-power");
  if (winners.some(r => r.kind === "boo")) v.backfire = 1;
  if (betRacerId === winnerRacerId && winners.some(r => r.kind === "cheer" &&
    r.viewingMs >= REGULATION_END_TICK * 1000 / PHYSICS_TICKS_PER_SECOND)) v.together = 1;
}

function returnedBet(values: Record<string, number>, allIn: boolean) {
  values["close-call"] = 1;
  if (allIn) values["divine-aid"] = 1;
}

function applyActivity(state: AchievementProgress, event: AchievementActivity, version: number) {
  const v = state.values;
  let credit = false;
  switch (event.type) {
    case "settlement":
      credit = predict(state, event, version) > 0;
      break;
    case "all-out-view":
      v["empty-track"] = 1;
      break;
    case "all-out-refund":
      // Older settlements contribute only the missing facts, never a second credit.
      returnedBet(v, event.allIn);
      break;
    case "refund":
      credit = true;
      if (version >= ALL_OUT_AWARD_VERSION && event.allOut) returnedBet(v, event.allOut.allIn);
      break;
    case "daily": {
      const day = Date.parse(event.kstDate + "T00:00:00Z") / 86400000;
      if (!Number.isInteger(day)) throw new Error("Invalid KST claim date");
      if (state.lastDay !== null && day <= state.lastDay) return;
      v.attendance = state.lastDay === day - 1 ? v.attendance + 1 : 1;
      state.lastDay = day;
      v.newcomer = 1;
      increment(v, "weekly");
      increment(v, "hundred-days");
      credit = true;
      break;
    }
    case "relief":
      increment(v, "bankruptcy");
      break;
    case "purchase":
      v.shopper = 1;
      if (event.grade === "legendary") v["vip-customer"] = 1;
      break;
    case "equipment":
      if (rewardById.get(event.equipped.avatar)?.kind === "avatar" &&
        rewardById.get(event.equipped.title ?? "")?.kind === "title") v["full-set"] = 1;
      break;
    case "reaction":
      if (state.reactionRace !== event.raceId) {
        state.reactionRace = event.raceId;
        v.loudspeaker = state.raceCheers = 0;
        increment(v, "regular");
      }
      increment(v, "mood-maker");
      if (event.kind === "cheer") {
        v["first-cheer"] = 1;
        if (event.golden === true) increment(v, "golden-voice");
        // Completed counters are capped. Continue from the longest milestone,
        // or the saved 500-cheer counter on a pre-split account.
        const cheers = (v.megaphone ?? v["cheer-captain"] ?? 0) + 1;
        v["big-voice"] = v["cheer-captain"] = v.megaphone = cheers;
        v.loudspeaker = ++state.raceCheers;
      } else {
        v["first-boo"] = 1;
      }
      break;
    case "reaction-result":
      reactionResult(v, event);
      break;
    case "marquee":
      increment(v, "broadcaster");
      break;
    case "view":
      increment(v, "witness");
      v["view-rookie"] = v.resident = v.ghost = v.witness;
      break;
  }
  if ("balanceAfter" in event) {
    v.saver = v.bank = v["golden-pig"] = event.balanceAfter;
    // A debit can lower progress but never satisfy the recovery condition.
    if (v.bankruptcy) {
      if (credit || event.balanceAfter < 100) v.phoenix = event.balanceAfter;
      if (credit || event.balanceAfter < 250) v["pixel-phoenix"] = event.balanceAfter;
    }
  }
}

export type AchievementContext = {
  // Positive, increasing activity row ID in account processing order (JSON-safe bigint).
  sequence: string;
  activityVersion?: number;
  completed: readonly string[];
  disabledAt?: ReadonlyMap<string, Date>;
  occurredAt?: Date;
  purchaseId?: string;
  // Verified inventory as of this activity, including the four free avatars.
  owned: readonly Pick<CollectionItem, "id" | "kind">[];
};

export function advanceAchievements(
  previous: AchievementProgress, event: AchievementActivity, context: AchievementContext,
): { progress: AchievementProgress; unlocked: Achievement[] } {
  const { sequence, owned } = context;
  if (BigInt(sequence) <= BigInt(previous.sequence)) return { progress: previous, unlocked: [] };
  const progress = structuredClone(previous);
  progress.sequence = sequence;
  // Read prior counters through the prototype. Only this event's writes are
  // own keys, even when a qualifying condition sets the same value again.
  const v = progress.values;
  progress.values = Object.create(v);
  applyActivity(progress, event, context.activityVersion ?? ACHIEVEMENT_VERSION);
  const related = new Set(Object.keys(progress.values));
  progress.values = Object.assign(v, progress.values);

  const completed = new Set(context.completed);
  const unlocked: Achievement[] = [];
  const inventory = new Map(owned.map(item => [item.id, item.kind]));
  function acquired(kind: CollectionItem["kind"]) {
    related.add(kind === "avatar" ? "collector" : "fashionista");
  }
  const purchase = context.purchaseId && inventory.get(context.purchaseId);
  if (purchase) acquired(purchase);
  // New rewards affect ownership and completion counts in the same transaction.
  // Every nonterminal pass consumes at least one previously unearned achievement.
  for (;;) {
    const before = completed.size;
    v.collector = v.fashionista = 0;
    for (const kind of inventory.values()) {
      if (kind === "avatar") v.collector++;
      else v.fashionista++;
    }
    v.arcade = achievements.filter(a => a.id !== "arcade" && completed.has(a.id)).length;
    v.secret = achievements.filter(a => a.category === "hidden" && a.id !== "secret" && completed.has(a.id)).length;
    for (const achievement of achievements) {
      const { id, target, rewards: [item] } = achievement;
      const off = context.disabledAt?.get(id);
      if (off && (!related.has(id) || !context.occurredAt || context.occurredAt < off)) continue;
      if (!completed.has(id) && (v[id] ?? 0) >= target) {
        unlocked.push(achievement);
        completed.add(id);
        related.add("arcade");
        if (achievement.category === "hidden") related.add("secret");
        if (!inventory.has(item.id)) acquired(item.kind);
        inventory.set(item.id, item.kind);
      }
      // A manual ON is not evidence that the counter reached its target.
      if (completed.has(id) && v[id] > target) v[id] = target;
    }
    if (completed.size === before) break;
  }
  return { progress, unlocked };
}
