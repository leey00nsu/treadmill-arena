import { inspectRuntime } from "@/features/race-lifecycle/runtime-health";
import type { RuntimeWeb } from "@/features/race-lifecycle/runtime-web";

function json(status: number, body: unknown) {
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
    return json(ready ? 200 : 503, {
      status: status === "ready" && !active ? "waiting" : status, version, active, generation: state.generation,
    });
  } catch {
    return unavailable("db_unavailable");
  } finally {
    clearTimeout(timeout);
  }
}
