import { randomInt, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { syncBaseRacers } from "../../entities/racer/seed";
import { ANNOUNCER_VERSION, planBetting, planRace, planResult } from "../../shared/announcer/planner";
import type { createDatabaseConnection } from "../../shared/db/connection";
import { type EntrySnapshot, racers, raceEntries, racePreparations, races, runtimeSignal } from "../../shared/db/schema";
import { assertClockOwner, raceTimestamp } from "../../shared/local-dev/clock-db";
import { fieldSize, orderedField, type Reservation } from "../../shared/local-dev/lineup";
import { toolsConfig } from "../../shared/local-dev/database";
import { advanceClock, completeMove, publicationBudget } from "./local-clock";
import { allOutTime, matchesRaceTiming, viewingMsAtTick } from "../../shared/replay/timing";
import { getTrackSettings, overtimeRate, resolveTrackSettings, trackPresets, type TrackSettings } from "../../shared/replay/track";
import type { RaceInput } from "../race-simulation/types";
import { inputHash, packRace, unpackRace, type VerifiedRace } from "./preparation";
import { lockRuntime, publicPending, signalsReady, type RuntimeState } from "./runtime";
import { ownsRace, type Runner } from "./runtime-owner";
import { BETTING_MS, nextTransition, type Attempt } from "./transition";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Race = typeof races.$inferSelect;
type TestOptions = { now: () => number; draw: (limit: number) => number };

export type Preparation = Attempt & {
  input: RaceInput;
  trackConfig: TrackSettings;
  monotonicDeadline: number;
  token?: string;
  verified?: VerifiedRace;
};
export type Publication = {
  replayUrl: string;
  fallsUrl: string;
  result: NonNullable<Race["preparedResult"]>;
  strongCollisions?: Race["strongCollisions"];
  impactTicks?: readonly number[];
};

const revision = sql`${races.revision} + 1`;

async function databaseTime(tx: Transaction, real = false) {
  const { rows } = await tx.execute<{ ms: string }>(sql`select extract(epoch from ${real ? sql`clock_timestamp()` : raceTimestamp()}) * 1000 as ms`);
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

export async function schedule(tx: Transaction, options?: TestOptions, move?: { earliestMs: number }) {
  // 실행기 소유권과 편성 허가를 확인한 같은 잠금에서만 새 세대의 출전을 만든다.
  const { version } = await syncBaseRacers(tx, "schedule");
  const candidates = await tx.select().from(racers)
    .where(and(isNull(racers.creatorId), eq(racers.status, "READY"))).orderBy(asc(racers.id));
  if (candidates.length < 8) return;

  // Read after finish: a late restart can finish and schedule in the same transaction.
  const [previous] = await tx.select({ id: races.id, round: races.roundNumber, plan: races.announcerPlan })
    .from(races).orderBy(desc(races.roundNumber)).limit(1);
  const raceId = randomUUID();
  const revision = version === "base" ? "legacy" : "current";
  const draw = options?.draw ?? randomInt;
  let override;
  if (toolsConfig()) {
    // advanceClock already locked this launch. Rollback must also restore the reservation.
    const { rows: [{ pending }] } = await tx.execute<{ pending: Reservation | null }>(
      sql`select next_race as pending from devtools.clock where id=1`);
    if (pending && previous?.id === pending.raceId) {
      const { lineup, trackVersion } = pending;
      const field = orderedField(lineup, candidates);
      if (field && (getTrackSettings(lineup.track, revision).version ?? 1) === trackVersion) {
        override = { ...lineup, field };
      }
    }
    const scenario = override && override.scenario !== "normal" ? override.scenario : null;
    await tx.execute(sql`update devtools.clock set next_race=null,
      scenario_race=${scenario ? raceId : null},scenario=${scenario} where id=1`);
  }
  const track = override?.track ?? trackPresets[draw(trackPresets.length)];
  const selected = override?.field ?? Array.from({ length: fieldSize(track, candidates.length) },
    () => candidates.splice(draw(candidates.length), 1)[0]);
  const rotation = previous && storedPlan(previous.id, previous.plan)?.rotation;
  const now = move
    ? await completeMove(tx, previous.id, raceId, move.earliestMs)
    : Math.ceil(options?.now() ?? await databaseTime(tx));
  // nextval survives rollback. A retried move must reuse the number reserved
  // under the runtime lock, even if the prior insert died before COMMIT.
  const roundNumber = move ? previous.round + 1 : undefined;
  if (roundNumber !== undefined) {
    await tx.execute(sql`select nextval('public.races_round_number_seq')
      from public.races_round_number_seq where last_value < ${roundNumber}`);
  }
  await tx.insert(races).values({
    id: raceId, roundNumber, privatePreparation: true, fixedStart: true,
    announcerPlan: planBetting({ raceId, opensAt: now, bettingEndsAt: now + BETTING_MS }, rotation),
    createdAt: new Date(now), bettingEndsAt: new Date(now + BETTING_MS),
    status: "BETTING", resultRule: "VOID_ALL_OUT", trackCondition: track, seed: override?.seed ?? draw(2 ** 32),
    trackConfig: getTrackSettings(track, revision),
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
  const input = await readInput(tx, raceId);
  await tx.insert(racePreparations).values({ raceId, inputHash: inputHash(raceId, input) });
}

async function readInput(tx: Transaction, raceId: string): Promise<RaceInput & { trackConfig: TrackSettings }> {
  const [race] = await tx.select({ track: races.trackCondition, trackConfig: races.trackConfig, seed: races.seed })
    .from(races).where(eq(races.id, raceId));
  // The detail FK prevents a compacted entry in any open race.
  const entries = await tx.select({
    racerId: raceEntries.racerId, colliderData: raceEntries.colliderData,
    snapshot: sql<EntrySnapshot>`${raceEntries.snapshot}`,
  }).from(raceEntries).where(and(eq(raceEntries.raceId, raceId), eq(raceEntries.compacted, false)))
    .orderBy(asc(raceEntries.laneIndex));
  const entrants = entries.map(({ racerId: id, colliderData, snapshot }) => {
    if (!colliderData) throw new Error("Incomplete race input.");
    const { mass, friction, restitution } = snapshot;
    return { id, colliderData, mass, friction, restitution };
  });
  if (toolsConfig()) {
    const { rows: [forced] } = await tx.execute<{ scenario: "cancel" | "allOut" }>(
      sql`select scenario from devtools.clock where scenario_race=${raceId} and scenario is not null`);
    if (forced) return { ...race, entrants, localScenario: forced.scenario };
  }
  return { ...race, entrants };
}

async function claimPrivate(tx: Transaction, raceId: string, close: number, now: number, sampledAt: number) {
  const [work] = await tx.select({
    attempt: racePreparations.attempt, token: racePreparations.token, expiresAt: racePreparations.expiresAt,
    completedAt: racePreparations.completedAt, inputHash: racePreparations.inputHash,
  }).from(racePreparations).where(eq(racePreparations.raceId, raceId)).for("update");
  if (!work || work.completedAt || work.attempt >= 2 ||
    (work.token && work.expiresAt && now <= +work.expiresAt)) return null;
  const input = await readInput(tx, raceId);
  if (inputHash(raceId, input) !== work.inputHash) return null;
  const attempt = work.attempt === 0 ? 1 : 2;
  const token = randomUUID();
  const expiresAt = new Date(attempt === 1 ? Math.min(Math.floor(now) + 30_000, close) : close);
  await tx.update(racePreparations).set({ attempt, token, expiresAt }).where(eq(racePreparations.raceId, raceId));
  return { raceId, attempt, token, expiresAt, input, trackConfig: input.trackConfig,
    monotonicDeadline: sampledAt + (+expiresAt - now) } satisfies Preparation;
}

async function restore(tx: Transaction, raceId: string, close: number) {
  const [work] = await tx.select().from(racePreparations).where(eq(racePreparations.raceId, raceId)).for("update");
  if (!work?.completedAt || +work.completedAt > close || !work.payload || !work.checksum) return;
  const input = await readInput(tx, raceId);
  const hash = inputHash(raceId, input);
  if (work.inputHash !== hash) return;
  const verified = unpackRace(hash, work.payload, work.checksum);
  if (verified) return { input, verified };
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
    state.generation, runner.version, new Date(0), new Date(await databaseTime(tx, true)));
}

export function createRaceStore(db: Pick<Database, "transaction">, options?: TestOptions, runner?: Runner) {
  if (options && process.env.NODE_ENV !== "test") throw new Error("Race overrides require a test environment.");

  const tools = toolsConfig();

  // 첫 편성에는 잠글 행이 없으므로 트랜잭션 잠금으로 편성부터 직렬화한다.
  function step(response?: Response) {
    return db.transaction(async (tx): Promise<Preparation | true | null> => {
      const runtime = await lockRuntime(tx);
      if (runner && !await ownsRace(tx, runner, runtime)) return null;
      const [race] = await tx.select({
        id: races.id, status: races.status, privatePreparation: races.privatePreparation,
        fixedStart: races.fixedStart, bettingEndsAt: races.bettingEndsAt,
        attempt: races.attempt, attemptExpiresAt: races.attemptExpiresAt,
        raceStartsAt: races.raceStartsAt, raceEndsAt: races.raceEndsAt,
        finishedAt: races.finishedAt, cancelledAt: races.cancelledAt,
        ...(response?.publication && {
          announcerPlan: races.announcerPlan, track: races.trackCondition, trackConfig: races.trackConfig,
        }),
      }).from(races).orderBy(desc(races.roundNumber)).limit(1).for("update");

      if (tools) {
        const next = await advanceClock(tx, tools, race);
        if (next === "wait") return null;
        if (next) {
          if (await maySchedule(tx, runtime, runner)) await schedule(tx, options, next);
          return null;
        }
      }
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

      // Avoid fetching the payload on every betting poll. Recheck it both before
      // granting a publication attempt and when accepting its response.
      const close = race?.bettingEndsAt.getTime();
      const privateRound = race?.privatePreparation && !race.raceStartsAt &&
        (race.status === "BETTING" || race.status === "LOCKED");
      if (privateRound && !response && race.status === "BETTING") {
        const sample = performance.now();
        const time = options?.now() ?? await databaseTime(tx);
        if (time < close) {
          if (!tools) return claimPrivate(tx, race.id, close, time, sample);
          // I/O leases expire in wall time, even when the betting clock is stopped.
          const real = await databaseTime(tx, true);
          return claimPrivate(tx, race.id, Math.floor(real) + 30_000, real, sample);
        }
      }
      const restored = privateRound && (race.status === "BETTING" || response)
        ? await restore(tx, race.id, close) : undefined;
      if (privateRound && publication && restored) {
        const { result, impactTicks, strongCollisions } = restored.verified;
        if (!isDeepStrictEqual(publication.result, result) || !isDeepStrictEqual(publication.impactTicks, impactTicks)
          || !isDeepStrictEqual(publication.strongCollisions, strongCollisions)) return null;
      }

      // 잠금 대기와 검증을 마친 직후의 DB 시각으로 기한을 판정한다.
      // 잠금 획득 후 DB 시각을 읽는 순간부터 로컬 경과 시간을 센다.
      const sampledAt = performance.now();
      const now = options?.now() ?? await databaseTime(tx);
      let action = nextTransition(race, now, response && { ...response.lease, success: !!publication });
      let budget = action.kind === "claim" ? +action.expiresAt - now : 0;
      if (tools && privateRound && (action.kind === "claim" || race.status === "LOCKED")) {
        const first = race.status === "BETTING";
        budget = await publicationBudget(tx, first, first ? budget : +race.attemptExpiresAt! - now);
        if (budget <= 0) action = { kind: "cancel", reason: "PREPARATION_TIMEOUT" };
      }
      // A local cancellation takes the existing preparation-failure path at close.
      if (privateRound && (!restored || restored.input.localScenario === "cancel") &&
        (action.kind === "claim" || action.kind === "publish")) {
        action = { kind: "cancel", reason: "PREPARATION_FAILED" };
      }
      if (privateRound && (action.kind === "publish" || action.kind === "cancel")) {
        await tx.delete(racePreparations).where(eq(racePreparations.raceId, race.id));
      }
      // Only the first transition out of BETTING can attest to closure, even on a late restart.
      const bettingClosedAt = (action.kind === "claim" || action.kind === "cancel") && race.status === "BETTING"
        ? new Date(Math.ceil(now)) : undefined;
      switch (action.kind) {
        case "wait":
          break;
        case "schedule":
          if (await maySchedule(tx, runtime, runner)) await schedule(tx, options);
          break;
        case "claim": {
          const { attempt, expiresAt } = action;
          await tx.update(races).set({ status: "LOCKED", revision, attempt, attemptExpiresAt: expiresAt, bettingClosedAt })
            .where(eq(races.id, race.id));
          const input = restored?.input ?? await readInput(tx, race.id);
          return { raceId: race.id, attempt, expiresAt, input, trackConfig: input.trackConfig,
            verified: restored?.verified, monotonicDeadline: sampledAt + budget };
        }
        case "publish": {
          if (!publication) throw new Error("Missing publication.");
          const { result, replayUrl, fallsUrl } = publication;
          const plan = storedPlan(race.id, race.announcerPlan ?? null);
          const { publishedAt } = action;
          await tx.update(races).set({
            revision, publishedAt: new Date(publishedAt), raceStartsAt: action.startsAt,
            announcerPlan: plan && planRace(plan, {
              publishedAt, fixedStart: race.fixedStart, raceStartsAt: action.startsAt.getTime(), endTick: result.endTick,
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
          if (!tools && action.scheduleNext && await maySchedule(tx, runtime, runner)) {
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

  async function active(job: Preparation) {
    const { token } = job;
    if (!token) return false;
    return db.transaction(async tx => {
      if (runner && !await ownsRace(tx, runner)) return false;
      const [row] = await tx.select({ close: races.bettingEndsAt, expires: racePreparations.expiresAt })
        .from(racePreparations).innerJoin(races, eq(races.id, racePreparations.raceId))
        .where(and(eq(races.id, job.raceId), eq(races.status, "BETTING"), eq(racePreparations.token, token)));
      if (!row?.expires) return false;
      if (tools && await databaseTime(tx, true) > +row.expires) return false;
      return (options?.now() ?? await databaseTime(tx)) <= (tools ? +row.close : Math.min(+row.close, +row.expires));
    });
  }

  async function complete(job: Preparation, data: VerifiedRace | null) {
    const { token } = job;
    if (!token) return false;
    const hash = inputHash(job.raceId, job.input);
    const packed = data && packRace(hash, data);
    const stale = new Error("Preparation no longer valid.");
    try {
      return await db.transaction(async tx => {
        const runtime = await lockRuntime(tx);
        if (runner && !await ownsRace(tx, runner, runtime)) return false;
        if (tools && !runner) await assertClockOwner(tx);
        // All runner transitions hold lockRuntime. Transfer the large payload
        // before taking the race row lock shared with the betting endpoint.
        const updated = await tx.update(racePreparations).set({
          token: null, ...packed, completedAt: packed ? job.expiresAt : null,
        }).where(and(eq(racePreparations.raceId, job.raceId), eq(racePreparations.token, token),
          eq(racePreparations.attempt, job.attempt), eq(racePreparations.inputHash, hash),
          eq(racePreparations.expiresAt, job.expiresAt)));
        if (!updated.rowCount) return false;
        const [race] = await tx.select({ close: races.bettingEndsAt }).from(races)
          .where(and(eq(races.id, job.raceId), eq(races.status, "BETTING"), eq(races.privatePreparation, true)))
          .for("update");
        if (!race || inputHash(job.raceId, await readInput(tx, job.raceId)) !== hash) throw stale;
        const deadline = tools ? +race.close : Math.min(+race.close, +job.expiresAt);
        const saved = options?.now() ?? await databaseTime(tx);
        if (saved > deadline || (tools && await databaseTime(tx, true) > +job.expiresAt)) throw stale;
        if (packed) {
          await tx.update(racePreparations).set({ completedAt: new Date(Math.ceil(saved)), ...(tools && { expiresAt: race.close }) })
            .where(eq(racePreparations.raceId, job.raceId));
          if ((options?.now() ?? await databaseTime(tx)) > deadline) throw stale;
        }
        return true;
      });
    } catch (error) {
      if (error === stale) return false;
      throw error;
    }
  }

  // 커밋된 시도 권한을 받은 호출자만 외부 작업을 시작한다.
  async function advanceOrRetry(lease?: Attempt) {
    const result = await step(lease && { lease });
    return result === true ? null : result;
  }

  return {
    active, complete,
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
