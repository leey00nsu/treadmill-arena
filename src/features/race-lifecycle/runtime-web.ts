import { runtimeId } from "./runtime-config";
import type { Instance } from "./runtime-health";
import { monitorRuntime, runtimeConnection } from "./runtime-monitor";

export type RuntimeWeb = { self: Instance; db: ReturnType<typeof runtimeConnection>["db"] };
const server = globalThis as typeof globalThis & { arenaWeb?: RuntimeWeb };

export function runtimeWeb() {
  return server.arenaWeb;
}

export function startRuntimeWeb() {
  const { DATABASE_URL, RUNTIME_VERSION } = process.env;
  if (server.arenaWeb || !DATABASE_URL || !runtimeId(RUNTIME_VERSION)) return;
  const connection = runtimeConnection(DATABASE_URL);
  const self: Instance = {
    role: "web", version: RUNTIME_VERSION, instanceId: process.env.RUNTIME_WEB!,
    session: Number(process.env.RUNTIME_SESSION),
  };
  server.arenaWeb = { self, db: connection.db };
  const shutdown = new AbortController();
  const monitor = monitorRuntime(connection, self, shutdown.signal);
  function stop() {
    shutdown.abort();
    if (process.env.NEXT_MANUAL_SIG_HANDLE) {
      setTimeout(() => process.exit(1), 5000).unref();
      void monitor.then(() => process.exit(0));
    }
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
