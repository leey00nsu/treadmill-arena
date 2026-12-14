import { setTimeout as sleep } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../../shared/db/schema";
import { pulseRuntime, type Instance } from "./runtime-health";

export function runtimeConnection(connectionString: string) {
  const pool = new Pool({
    connectionString, max: 3, connectionTimeoutMillis: 2000, statement_timeout: 2000,
    query_timeout: 3000, idle_in_transaction_session_timeout: 3000, allowExitOnIdle: true,
  });
  pool.on("error", () => console.error("런타임 DB 연결이 끊어졌습니다."));
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

type Probe = (web: string, signal: AbortSignal) => Promise<void>;

export async function monitorRuntime(
  { db, close }: ReturnType<typeof runtimeConnection>, self: Instance, signal: AbortSignal,
  runner?: { probe: Probe; healthy: () => boolean },
) {
  let claimed = false;
  let previous = "";
  function report(status: string) {
    if (status !== previous) console.info("runtime", self.role, status);
    previous = status;
  }
  try {
    while (!signal.aborted) {
      try {
        if (runner && !runner.healthy()) {
          report("runner_unavailable");
          await sleep(850, undefined, { signal }).catch(() => {});
          continue;
        }
        if (!claimed) {
          claimed = await pulseRuntime(db, self, "claim") === "claimed";
          if (!claimed) report("waiting");
        }
        if (claimed) {
          // No filesystem or HTTP work while holding the deployment lock.
          let verifiedWeb = null;
          if (runner) {
            const [web] = await db.select().from(schema.runtimeSignal).where(eq(schema.runtimeSignal.role, "web"));
            if (web && !web.stoppedAt && web.version === self.version) {
              try {
                await runner.probe(web.instanceId, AbortSignal.any([signal, AbortSignal.timeout(1200)]));
                verifiedWeb = web.instanceId;
              } catch {
                if (signal.aborted) break;
              }
            }
          }
          if (signal.aborted) break;
          const status = await pulseRuntime(db, self, runner ? { verifiedWeb } : "web");
          report(status);
          if (status === "replaced") return;
        }
      } catch {
        report("db_unavailable");
      }
      await sleep(850, undefined, { signal }).catch(() => {});
    }
  } finally {
    if (claimed) await pulseRuntime(db, self, "stop").catch(() => report("stop_failed"));
    await close();
  }
}
