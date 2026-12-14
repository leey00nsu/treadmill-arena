import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import type { OperationRecorder } from "../../shared/operation-events";
import type { createPublisher } from "./publication";
import type { createRaceStore, Preparation, Publication } from "./store";

type Store = ReturnType<typeof createRaceStore>;
type Prepare = ReturnType<typeof createPublisher>["prepare"];

async function attempt(job: Preparation, prepare: Prepare, budget: number, stop: AbortSignal) {
  const controller = new AbortController();
  const signal = AbortSignal.any([stop, controller.signal]);
  const timer = setTimeout(() => controller.abort(), budget);
  try {
    // 외부 작업이 중단 요청을 무시해도 기한이 지나면 DB 전이를 재개한다.
    const aborted = once(signal, "abort").then(() => undefined);
    return await Promise.race([prepare(job, budget, signal), aborted]);
  } catch {
    if (signal.aborted) return;
    console.error("경주 준비에 실패했습니다.");
    return null;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function runRaceLoop(
  store: Store, prepare: Prepare, stop: AbortSignal, now = () => performance.now(), log?: OperationRecorder, onAdvance?: () => void,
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
      const publication: Publication | null | undefined = await attempt(job, prepare, budget, stop);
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
