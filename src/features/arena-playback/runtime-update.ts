import { runtimeId } from "../race-lifecycle/runtime-config";
import { readEnvelope } from "./sync";

// A candidate can be ready before activation. Only the serving version may
// reopen a tab, including when the previous release has been restored.
export async function readyVersion(signal: AbortSignal) {
  const options = { signal, cache: "no-store", redirect: "error" } as const;
  const response = await fetch("/api/runtime/ready", options);
  if (!response.ok) return;
  const ready = await response.json();
  if (signal.aborted || ready?.status !== "ready" || !runtimeId(ready.version)) return;
  const current = await fetch("/api/races/current", options);
  if (!current.ok) return;
  const { runtime } = readEnvelope(await current.json());
  if (runtime && runtime.phase !== "SWITCHING" && runtime.version === ready.version) return runtime.version;
}

// Persist before navigating. With blocked storage a manual load is safer than
// an unguarded reload loop if an intermediary serves an old document.
export function claimReload(version: string) {
  const key = "arena:reloaded:" + version;
  try {
    if (window.sessionStorage.getItem(key)) return false;
    window.sessionStorage.setItem(key, "1");
    return true;
  } catch {
    return false;
  }
}
