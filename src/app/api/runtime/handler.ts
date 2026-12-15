import type { RuntimeReadiness } from "@/features/race-lifecycle/runtime-config";
import { publicPending } from "@/features/race-lifecycle/runtime";
import { inspectRuntime } from "@/features/race-lifecycle/runtime-health";
import type { RuntimeWeb } from "@/features/race-lifecycle/runtime-web";

function json(status: number, body: RuntimeReadiness) {
  return Response.json(body, { status, headers: {
    "Cache-Control": "private, no-store", ...(status === 503 && { "Retry-After": "1" }),
  } });
}

export async function readiness(web?: RuntimeWeb) {
  const version = web?.self.version ?? null;
  const unavailable = (status: string) => json(503, { status, version, active: false, generation: null });
  if (!web) return unavailable("unconfigured");
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    // DB 응답과 트랜잭션 정리가 지연돼도 프록시 검사 제한 안에 실패를 알린다.
    const result = await Promise.race([
      web.db.transaction(tx => inspectRuntime(tx, web.self)),
      new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 2500); }),
    ]);
    if (!result) return unavailable("db_unavailable");
    const { status, state } = result;
    const active = state.phase !== "SWITCHING" && state.currentVersion === version;
    const ready = status === "ready" && active;
    // 같은 트랜잭션에서 세션 잠금·시드와 직전 소유자를 확인한다.
    // 원복 시에는 이전 쌍의 신호를 다시 만드는 동안에도 공개 조회만 유지한다.
    const d = state.deployment;
    const handoff = !active && d?.previousVersion === version && d.targetVersion !== version &&
      ((status === "version_mismatch" && (d.status === "SWITCHING" || d.status === "SUCCEEDED")) ||
        (d.status === "ROLLING_BACK" &&
          ["web_unavailable", "runner_unavailable", "storage_unavailable", "ready"].includes(status)));
    return json(ready ? 200 : 503, {
      ...(ready && { publicPending: publicPending(d) }),
      ...(handoff && { handoff: true }),
      status: status === "ready" && !active ? "waiting" : status, version, active, generation: state.generation,
    });
  } catch {
    return unavailable("db_unavailable");
  } finally {
    clearTimeout(timeout);
  }
}
