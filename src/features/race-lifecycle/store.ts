import { randomInt, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { syncBaseRacers } from "../../entities/racer/seed";
import { ANNOUNCER_VERSION, planBetting, planRace, planResult } from "../../shared/announcer/planner";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { racers, raceEntries, races, runtimeSignal } from "../../shared/db/schema";
import { allOutTime, matchesRaceTiming, viewingMsAtTick } from "../../shared/replay/timing";
import { getTrackSettings, overtimeRate, resolveTrackSettings, trackPresets, type TrackSettings } from "../../shared/replay/track";
import type { RaceInput } from "../race-simulation/types";
import { lockRuntime, publicPending, signalsReady, type RuntimeState } from "./runtime";
import { ownsRace, type Runner } from "./runtime-owner";
import { BETTING_MS, nextTransition, type Attempt } from "./transition";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Race = typeof races.$inferSelect;
type TestOptions = { now: () => number; draw: (limit: number) => number };

export type Preparation = Attempt & { input: RaceInput; trackConfig: TrackSettings; monotonicDeadline: number };
export type Publication = {
  replayUrl: string;
  fallsUrl: string;
  result: NonNullable<Race["preparedResult"]>;
  strongCollisions?: Race["strongCollisions"];
  impactTicks?: readonly number[];
};

const revision = sql`${races.revision} + 1`;

async function databaseTime(tx: Transaction) {
  const { rows } = await tx.execute<{ ms: string }>(sql`select extract(epoch from clock_timestamp()) * 1000 as ms`);
  return Number(rows[0].ms);
}

// Only resume a compatible plan belonging to the locked round.
function storedPlan(raceId: string, plan: Race["announcerPlan"]) {
  if (plan?.version !== ANNOUNCER_VERSION || plan.raceId !== raceId ||
    !["betting", "running", "result"].includes(plan.phase)) return;
  if (!Array.isArray(plan.cues) || !plan.cues.length || !plan.cues.every(cue =>
    Number.isSafeInteger(cue?.at) && Number.isFinite(cue.duration))) return;
  if (!plan.rotation || typeof plan.rotation !== "object" || Array.isArray(plan.rotation)) return;
  for (const state of Object.values(plan.rotation)) {
    if (!Number.isSafeInteger(state?.cycle) || typeof state.last !== "string" ||
      !Array.isArray(state.remaining) || !state.remaining.every(id => typeof id === "string")) return;
  }
  return plan;
}

async function schedule(tx: Transaction, options?: TestOptions) {
  // 실행기 소유권과 편성 허가를 확인한 같은 잠금에서만 새 세대의 출전을 만든다.
  const { version } = await syncBaseRacers(tx, "schedule");
  const candidates = await tx.select().from(racers)
    .where(and(isNull(racers.creatorId), eq(racers.status, "READY"))).orderBy(asc(racers.id));
  if (candidates.length < 8) return;

  const draw = options?.draw ?? randomInt;
  const track = trackPresets[draw(trackPresets.length)];
  const size = track === "BRAWL" ? Math.min(10, candidates.length) : 8;
  const selected = Array.from({ length: size }, () => candidates.splice(draw(candidates.length), 1)[0]);
  // Read after finish: a late restart can finish and schedule in the same transaction.
  const [previous] = await tx.select({ id: races.id, plan: races.announcerPlan })
    .from(races).orderBy(desc(races.roundNumber)).limit(1);
  const rotation = previous && storedPlan(previous.id, previous.plan)?.rotation;
  const now = Math.ceil(options?.now() ?? await databaseTime(tx));
  const raceId = randomUUID();
  await tx.insert(races).values({
    id: raceId, announcerPlan: planBetting({ raceId, opensAt: now, bettingEndsAt: now + BETTING_MS }, rotation),
    createdAt: new Date(now), bettingEndsAt: new Date(now + BETTING_MS),
    status: "BETTING", resultRule: "VOID_ALL_OUT", trackCondition: track, seed: draw(2 ** 32),
    trackConfig: getTrackSettings(track, version === "base" ? "legacy" : "current"),
  });

  await tx.insert(raceEntries).values(selected.map((racer, laneIndex) => {
    const { id, name, archetype, glbUrl, thumbnailUrl, colliderData, mass, friction, restitution,
      rollingScore, stabilityScore, tags } = racer;
    if (!archetype || !glbUrl || !thumbnailUrl || !colliderData || mass === null || friction === null ||
      restitution === null || rollingScore === null || stabilityScore === null) {
      throw new Error("Incomplete READY racer.");
    }
    return {
      raceId, racerId: id, laneIndex, colliderData,
      snapshot: { name, archetype, glbUrl, thumbnailUrl, mass, friction, restitution, rollingScore, stabilityScore, tags },
    };
  }));
}

async function claim(
  tx: Transaction, raceId: string, attempt: 1 | 2, expiresAt: Date, monotonicDeadline: number, bettingClosedAt?: Date,
): Promise<Preparation> {
  const [race] = await tx.update(races).set({ status: "LOCKED", revision, attempt, attemptExpiresAt: expiresAt, bettingClosedAt })
    .where(eq(races.id, raceId)).returning({ track: races.trackCondition, trackConfig: races.trackConfig, seed: races.seed });
  const entries = await tx.select().from(raceEntries)
    .where(eq(raceEntries.raceId, raceId)).orderBy(asc(raceEntries.laneIndex));
  const entrants = entries.map(({ racerId: id, colliderData, snapshot: { mass, friction, restitution } }) =>
    ({ id, colliderData, mass, friction, restitution }));
  return {
    raceId, attempt, expiresAt, monotonicDeadline, trackConfig: race.trackConfig,
    input: { entrants, track: race.track, trackConfig: race.trackConfig, seed: race.seed },
  };
}

async function finish(tx: Transaction, raceId: string) {
  const [race] = await tx.select({
    rule: races.resultRule, result: races.preparedResult, endsAt: races.raceEndsAt, plan: races.announcerPlan,
  }).from(races).where(eq(races.id, raceId));
  if (!race.result || !race.endsAt) throw new Error("Missing prepared race.");
  const { rankings } = race.result;
  // The worker always orders the entire field for deterministic replay checks.
  // Only the scheduled rule can promote that order to an official result.
  const allOut = race.rule === "VOID_ALL_OUT" && rankings.every(entry => entry.eliminatedAtTick !== null);
  const winnerRacerId = allOut ? null : rankings[0].racerId;
  for (const { racerId, rank, eliminatedAtTick } of rankings) {
    const updated = await tx.update(raceEntries).set({
      finalRank: allOut ? null : rank, eliminatedAtTick,
      eliminatedAtMs: eliminatedAtTick === null ? null : viewingMsAtTick(eliminatedAtTick, race.result.overtimePlaybackRate),
    }).where(and(eq(raceEntries.raceId, raceId), eq(raceEntries.racerId, racerId)));
    if (updated.rowCount !== 1) throw new Error("Missing race entry.");
  }
  if (!allOut) {
    const totals = await tx.update(racers).set({
      totalRaces: sql`${racers.totalRaces} + 1`,
      totalWins: sql`${racers.totalWins} + case when ${racers.id} = ${winnerRacerId} then 1 else 0 end`,
    }).from(raceEntries).where(and(eq(raceEntries.raceId, raceId), eq(racers.id, raceEntries.racerId)));
    if (totals.rowCount !== rankings.length) throw new Error("Incomplete race totals.");
  }
  const plan = storedPlan(raceId, race.plan);
  await tx.update(races).set({
    status: "FINISHED", revision, finishedAt: race.endsAt, winnerRacerId, resultReason: allOut ? "ALL_OUT" : null,
    announcerPlan: plan && planResult(plan, {
      raceEndsAt: race.endsAt.getTime(), winnerRacerId,
      allOutAt: allOut ? allOutTime(race.endsAt.getTime(), race.result.endTick, race.result.falls) : undefined,
    }),
  }).where(eq(races.id, raceId));
}

type Response = { lease: Attempt; publication?: Publication };

async function maySchedule(tx: Transaction, state: RuntimeState, runner?: Runner) {
  if (runner === "local") return !state.deployment;
  if (state.phase !== "ACTIVE" || publicPending(state.deployment)) return false;
  if (!runner) return true;
  const signals = await tx.select().from(runtimeSignal);
  const web = signals.find(s => s.role === "web");
  return web && signalsReady(signals, { web: web.instanceId, runner: runner.instanceId },
    state.generation, runner.version, new Date(0), new Date(await databaseTime(tx)));
}

export function createRaceStore(db: Pick<Database, "transaction">, options?: TestOptions, runner?: Runner) {
  if (options && process.env.NODE_ENV !== "test") throw new Error("Race overrides require a test environment.");

  // 첫 편성에는 잠글 행이 없으므로 트랜잭션 잠금으로 편성부터 직렬화한다.
  function step(response?: Response) {
    return db.transaction(async (tx): Promise<Preparation | true | null> => {
      const runtime = await lockRuntime(tx);
      if (runner && !await ownsRace(tx, runner, runtime)) return null;
      const [race] = await tx.select({
        id: races.id, status: races.status, bettingEndsAt: races.bettingEndsAt,
        attempt: races.attempt, attemptExpiresAt: races.attemptExpiresAt,
        raceStartsAt: races.raceStartsAt, raceEndsAt: races.raceEndsAt,
        finishedAt: races.finishedAt, cancelledAt: races.cancelledAt,
        ...(response?.publication && {
          announcerPlan: races.announcerPlan, track: races.trackCondition, trackConfig: races.trackConfig,
        }),
      }).from(races).orderBy(desc(races.roundNumber)).limit(1).for("update");

      const publication = response?.publication;
      if (publication && race?.id === response.lease.raceId && race.status === "LOCKED" &&
        !race.raceStartsAt && race.attempt === response.lease.attempt) {
        const entries = await tx.select({ id: raceEntries.racerId }).from(raceEntries)
          .where(eq(raceEntries.raceId, race.id)).orderBy(asc(raceEntries.laneIndex));
        const { racerIds, rankings, endTick, eliminations } = publication.result;
        const ticks = new Map(eliminations.map(e => [e.racerId, e.tick]));
        if (!race.track || !race.trackConfig ||
          !isDeepStrictEqual(publication.result.track, resolveTrackSettings(race.track, race.trackConfig))) {
          throw new Error("Track settings changed.");
        }
        if (!matchesRaceTiming(publication.result, overtimeRate(race.trackConfig))) {
          throw new Error("Invalid prepared race timing.");
        }
        if (!publication.replayUrl || !publication.fallsUrl || racerIds.length !== entries.length ||
          entries.some(({ id }, i) => id !== racerIds[i]) || rankings.length !== entries.length ||
          ticks.size !== eliminations.length || ticks.size !== rankings.filter(r => r.eliminatedAtTick !== null).length ||
          (ticks.size === entries.length && eliminations.filter(e => e.tick === endTick).length < 2) ||
          new Set(rankings.map(({ racerId }) => racerId)).size !== entries.length ||
          rankings.some(({ rank, racerId, eliminatedAtTick }, i) => rank !== i + 1 || !racerIds.includes(racerId) ||
            eliminatedAtTick !== (ticks.get(racerId) ?? null) ||
            (eliminatedAtTick !== null && (!Number.isInteger(eliminatedAtTick) || eliminatedAtTick < 1 || eliminatedAtTick > endTick)))) {
          throw new Error("Invalid prepared race.");
        }
      }

      // 잠금 대기와 검증을 마친 직후의 DB 시각으로 기한을 판정한다.
      // 잠금 획득 후 DB 시각을 읽는 순간부터 로컬 경과 시간을 센다.
      const sampledAt = performance.now();
      const now = options?.now() ?? await databaseTime(tx);
      const action = nextTransition(race, now, response && { ...response.lease, success: !!publication });
      // Only the first transition out of BETTING can attest to closure, even on a late restart.
      const bettingClosedAt = (action.kind === "claim" || action.kind === "cancel") && race.status === "BETTING"
        ? new Date(Math.ceil(now)) : undefined;
      switch (action.kind) {
        case "wait":
          break;
        case "schedule":
          if (await maySchedule(tx, runtime, runner)) await schedule(tx, options);
          break;
        case "claim":
          return claim(tx, race.id, action.attempt, action.expiresAt,
            sampledAt + (action.expiresAt.getTime() - now), bettingClosedAt);
        case "publish": {
          if (!publication) throw new Error("Missing publication.");
          const { result, replayUrl, fallsUrl } = publication;
          const plan = storedPlan(race.id, race.announcerPlan ?? null);
          const publishedAt = Math.ceil(now);
          await tx.update(races).set({
            revision, publishedAt: new Date(publishedAt), raceStartsAt: action.startsAt,
            announcerPlan: plan && planRace(plan, {
              publishedAt, raceStartsAt: action.startsAt.getTime(), endTick: result.endTick,
              overtimePlaybackRate: result.overtimePlaybackRate, racerCount: result.racerIds.length, eliminations: result.eliminations, impactTicks: publication.impactTicks ?? [],
            }),
            raceEndsAt: new Date(action.startsAt.getTime() + viewingMsAtTick(result.endTick, result.overtimePlaybackRate)),
            replayUrl, fallsUrl, preparedResult: result, strongCollisions: publication.strongCollisions ?? null,
          }).where(eq(races.id, race.id));
          return true;
        }
        case "cancel":
          await tx.update(races).set({
            revision, status: "CANCELLED", bettingClosedAt, cancelledAt: new Date(Math.ceil(now)), cancelReason: action.reason,
          }).where(eq(races.id, race.id));
          break;
        case "start":
          await tx.update(races).set({ revision, status: "RACING", startedAt: new Date(Math.ceil(now)) }).where(eq(races.id, race.id));
          break;
        case "finish":
          await finish(tx, race.id);
          if (action.scheduleNext && await maySchedule(tx, runtime, runner)) {
            // 늦은 복구에서 다음 편성이 실패해도 이미 끝난 경기의 전적은 확정한다.
            // 편성 저장점만 되돌리면 다음 순회에서 일반 편성 경로로 재시도한다.
            await tx.transaction(next => schedule(next, options)).catch(() => {
              console.error("결과 확정 후 다음 경기 편성에 실패했습니다.");
            });
          }
          break;
      }
      return null;
    });
  }

  // 커밋된 시도 권한을 받은 호출자만 외부 작업을 시작한다.
  async function advanceOrRetry(lease?: Attempt) {
    const result = await step(lease && { lease });
    return result === true ? null : result;
  }

  return {
    advance: () => advanceOrRetry(),
    fail: (lease: Attempt) => advanceOrRetry(lease),
    publish: async (lease: Attempt, publication: Publication) => await step({ lease, publication }) === true,
  };
}

export async function getRaceOutcome(db: Database, raceId: string) {
  const [race] = await db.select({
    status: races.status, resultReason: races.resultReason, winnerRacerId: races.winnerRacerId, finishedAt: races.finishedAt,
    cancelledAt: races.cancelledAt, cancelReason: races.cancelReason,
  }).from(races).where(eq(races.id, raceId));
  if (race?.status === "CANCELLED" && race.cancelledAt && race.cancelReason) {
    return {
      raceId, status: race.status, cancelledAt: race.cancelledAt, reason: race.cancelReason, refund: "FULL" as const,
    };
  }
  if (race?.status !== "FINISHED" || !race.finishedAt) return null;
  if (race.resultReason === "ALL_OUT") {
    return { raceId, status: race.status, finishedAt: race.finishedAt, resultReason: race.resultReason, refund: "FULL" as const };
  }
  if (!race.winnerRacerId) throw new Error("Missing official winner.");
  const entries = await db.select({
    entryId: raceEntries.id, racerId: raceEntries.racerId, finalRank: raceEntries.finalRank,
    eliminatedAtTick: raceEntries.eliminatedAtTick, eliminatedAtMs: raceEntries.eliminatedAtMs,
  }).from(raceEntries).where(eq(raceEntries.raceId, raceId)).orderBy(asc(raceEntries.finalRank));
  return { raceId, status: race.status, finishedAt: race.finishedAt, winnerRacerId: race.winnerRacerId, entries };
}
