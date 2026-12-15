import { createHmac, randomBytes } from "node:crypto";
import { handoffDocument } from "../../src/features/arena-playback/recovery-script";
import type { PublicTarget } from "../../src/features/race-lifecycle/runtime-direct";

// 감독자와 외부 게이트웨이가 같은 프로세스에서만 공유한다. 이전 버전이 DB에서
// 새 버전을 읽거나 캐시가 과거의 정상 문서를 돌려줘도 현재 검사와 일치하지 않는다.
const key = randomBytes(32);
export function publicProof(path: string, version: string, generation: number, nonce: string) {
  return createHmac("sha256", key).update(JSON.stringify([path, version, generation, nonce])).digest("hex");
}

const current = "/api/races/current";
export async function probePublic(origin: string, target: PublicTarget, stop: AbortSignal, get = fetch) {
  const controller = new AbortController();
  const signal = AbortSignal.any([stop, controller.signal, AbortSignal.timeout(3500)]);
  try {
    const checks = await Promise.all(["/", "/arena", current].map(async path => {
      const nonce = randomBytes(24).toString("hex");
      const response = await get(origin + path, {
        headers: { "x-arena-probe": nonce }, cache: "no-store", redirect: "error", credentials: "omit", signal,
      });
      if (response.status !== 200 || response.redirected ||
          response.headers.get("x-arena-proof") !== publicProof(path, target.version, target.generation, nonce)) return false;
      const type = response.headers.get("content-type")?.split(";")[0];
      if (path !== current) return type === "text/html" && await response.text() === handoffDocument;
      if (type !== "application/json") return false;
      const race = await response.json();
      return race?.runtime?.phase === "ACTIVE" && race.runtime.version === target.version &&
        Number.isFinite(Date.parse(race.serverTime)) && Number.isSafeInteger(race.roundNumber) && race.roundNumber >= 0 &&
        Number.isSafeInteger(race.sequence) && ["WAITING", "BETTING", "LOCKED", "RACING", "RESULT", "CANCELLED"].includes(race.status);
    }));
    return !signal.aborted && checks.every(Boolean);
  } catch {
    return false;
  } finally {
    controller.abort();
  }
}
