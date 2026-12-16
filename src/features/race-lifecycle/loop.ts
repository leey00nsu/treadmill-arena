import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import type { OperationRecorder } from "../../shared/operation-events";
import type { createPublisher } from "./publication";
import type { createRaceStore, Preparation } from "./store";

type RaceStore = ReturnType<typeof createRaceStore>;
type Store = Pick<RaceStore, "advance" | "fail" | "publish"> & Partial<Pick<RaceStore, "active" | "complete">>;
type Publisher = Pick<ReturnType<typeof createPublisher>, "compute" | "prepare">;
type Prepare = Publisher["prepare"];

async function attempt<T>(
  job: Preparation, prepare: (job: Preparation, budget: number, signal: AbortSignal) => Promise<T>,
  budget: number, stop: AbortSignal, active?: () => Promise<boolean>,
) {
  const controller = new AbortController();
  const signal = AbortSignal.any([stop, controller.signal]);
  const timer = setTimeout(() => controller.abort(), budget);
  try {
    // 외부 작업이 중단 요청을 무시해도 기한이 지나면 DB 전이를 재개한다.
    const aborted = once(signal, "abort").then(() => undefined);
    const work = async () => {
      try {
        return await prepare(job, budget, signal);
      } catch {
        if (signal.aborted) return;
        console.error("경주 준비에 실패했습니다.");
        return null;
      }
    };
    const result = Promise.race([work(), aborted]);
    if (!active) return await result;
    // Only the loop touches the runner's sequential DB connection. No heartbeat
    // transaction may outlive this attempt or overlap saving its result.
    const poll = Symbol();
    for (;;) {
      const tick = sleep(500, poll, { signal }).catch(() => undefined);
      const value = await Promise.race([result, tick]);
      if (value !== poll) return value;
      if (!await active()) return;
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function runRaceLoop(
  store: Store, publisher: Publisher | Prepare, stop: AbortSignal, now = () => performance.now(), log?: OperationRecorder, onAdvance?: () => void,
) {
  while (!stop.aborted) {
    let job = await store.advance();
    onAdvance?.();
    log?.database("RACE", true);
    if (!job) {
      await sleep(100, undefined, { signal: stop }).catch(() => {});
      continue;
    }

    while (job && !stop.aborted) {
      const budget = Math.floor(job.monotonicDeadline - now());
      if (budget < 1) {
        log?.preparationFailed(job.raceId, job.attempt, true);
        break;
      }
      if (job.token) {
        if (typeof publisher === "function" || !store.complete || !store.active) {
          throw new Error("Missing private preparation support.");
        }
        const lease = job;
        const active = store.active;
        const data = await attempt(job, publisher.compute, budget, stop, async () => {
          const valid = await active(lease);
          onAdvance?.();
          return valid;
        });
        if (stop.aborted) break;
        if (data === undefined || now() > job.monotonicDeadline) {
          log?.preparationFailed(job.raceId, job.attempt, true);
          break;
        }
        if (!data) log?.preparationFailed(job.raceId, job.attempt, false);
        await store.complete(job, data);
        break;
      }
      const prepare = typeof publisher === "function" ? publisher : publisher.prepare;
      const publication = await attempt(job, prepare, budget, stop);
      if (stop.aborted) break;
      if (publication === undefined || now() > job.monotonicDeadline) {
        log?.preparationFailed(job.raceId, job.attempt, true);
        break;
      }
      if (publication) {
        await store.publish(job, publication);
        break;
      }
      // 실패와 재시도 권한 획득은 한 트랜잭션이다. 만료나 종료는 실패로 기록하지 않는다.
      log?.preparationFailed(job.raceId, job.attempt, false);
      job = await store.fail(job);
    }
  }
}
