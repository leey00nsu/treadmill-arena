import { runtimeId } from "../race-lifecycle/runtime-config";
import { reloadPrefix } from "./recovery-script";
import { readEnvelope } from "./sync";

// 준비 조회와 현재 경기 조회 사이에 다시 배포될 수 있으므로 버전을 대조한다.
export async function readyVersion(signal: AbortSignal) {
  const options = { signal, cache: "no-store", redirect: "error", credentials: "omit" } as const;
  const response = await fetch("/api/runtime/ready", options);
  if (!response.ok) return;
  const ready = await response.json();
  if (signal.aborted || ready?.status !== "ready" || ready.active !== true || ready.publicPending || !runtimeId(ready.version)) return;
  const current = await fetch("/api/races/current", options);
  if (!current.ok) return;
  const { runtime } = readEnvelope(await current.json());
  if (!signal.aborted && runtime && runtime.phase !== "SWITCHING" && runtime.version === ready.version) return runtime.version;
}

// Persist before navigating. With blocked storage a manual load is safer than
// an unguarded reload loop if an intermediary serves an old document.
export function claimReload(version: string) {
  const key = reloadPrefix + version;
  try {
    if (window.sessionStorage.getItem(key)) return false;
    window.sessionStorage.setItem(key, "1");
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
