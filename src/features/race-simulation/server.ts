import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { RaceInput, RaceSimulationResult } from "./types.js";

export type { RaceEntrant, RaceInput } from "./types.js";

export type RaceOutput = {
  result: Omit<RaceSimulationResult, "frames">;
  replayGzip: Uint8Array<ArrayBuffer>;
  timings: { initializationMs: number; physicsMs: number; encodingMs: number };
};

/** 한 경주마다 새 워커를 만들고 종료까지 기다린다. 제한 시간은 워커 시작부터 응답까지다. */
export async function runRace(input: RaceInput, timeoutMs = 10_000, signal?: AbortSignal): Promise<RaceOutput> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 0x7fffffff) {
    throw new RangeError("Invalid race worker timeout.");
  }

  signal?.throwIfAborted();
  const worker = new Worker(join(__dirname, "worker.js"), { workerData: input, execArgv: [] });
  let onAbort: (() => void) | undefined;
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<RaceOutput>((resolve, reject) => {
      onAbort = () => reject(signal?.reason);
      signal?.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(() => reject(new Error("Race worker timed out.")), timeoutMs);
      worker.once("message", resolve);
      worker.once("messageerror", reject);
      worker.once("error", reject);
      worker.once("exit", (code) => reject(new Error(`Race worker exited before responding (code ${code}).`)));
    });
  } finally {
    // 첫 응답이 확정된 뒤에도 종료 중 발생하는 오류는 처리해야 한다.
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    clearTimeout(timer);
    await worker.terminate();
    worker.removeAllListeners();
  }
}
