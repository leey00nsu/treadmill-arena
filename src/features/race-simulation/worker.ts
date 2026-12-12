import { parentPort, workerData } from "node:worker_threads";
import { encodeReplayGzip } from "./encode-replay.js";
import type { RaceOutput } from "./server.js";
import { initializeRacePhysics, simulateRace } from "./simulate-race.js";
import type { RaceInput } from "./types.js";

async function run(input: RaceInput) {
  if (!parentPort) throw new Error("Race simulation requires a worker thread.");

  const start = performance.now();
  await initializeRacePhysics();
  const initialized = performance.now();
  const { frames, ...result } = await simulateRace(input);
  const simulated = performance.now();
  const replayGzip = encodeReplayGzip({ ...result, frames });
  const encoded = performance.now();

  // 프레임은 압축 파일로만 전송한다. 인코딩이 끝나기 전에는 순위도 공개하지 않는다.
  const output: RaceOutput = {
    result,
    replayGzip,
    timings: {
      initializationMs: initialized - start,
      physicsMs: simulated - initialized,
      encodingMs: encoded - simulated,
    },
  };
  parentPort.postMessage(output, [replayGzip.buffer]);
}

void run(workerData);
