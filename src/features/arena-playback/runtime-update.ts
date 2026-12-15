import { runtimeId } from "../race-lifecycle/runtime-config";
import { reloadPrefix } from "./recovery-script";
import { readEnvelope } from "./sync";

// Only supervisor versions encode a source revision. The UUID identifies the
// container, while BUILD_ID distinguishes separate builds of the same source.
export function directSource(version: string) {
  return /^direct\.([a-f0-9]{40}(?:[a-f0-9]{24})?)\.[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.exec(version)?.[1];
}

export type RuntimeBuild = { version: string; buildId?: string };

export function compatibleBuild(page: RuntimeBuild, target: RuntimeBuild) {
  if (page.version === target.version) return !page.buildId || !target.buildId || page.buildId === target.buildId;
  const source = directSource(page.version);
  return !!source && source === directSource(target.version) &&
    !!page.buildId && page.buildId === target.buildId;
}

export async function readReady(signal: AbortSignal): Promise<RuntimeBuild | undefined> {
  const response = await fetch("/api/runtime/ready", {
    signal, cache: "no-store", redirect: "error", credentials: "omit",
  });
  if (!response.ok) return;
  const ready = await response.json();
  if (signal.aborted || ready?.status !== "ready" || ready.active !== true ||
      ready.publicPending !== false || !runtimeId(ready.version)) return;
  const buildId = typeof ready.buildId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(ready.buildId)
    ? ready.buildId : undefined;
  return { version: ready.version, buildId };
}

// A route can change between probes. Keep the validated sample and its
// measured round trip so the recovering stream can use the same clock.
export async function readyVersion(signal: AbortSignal) {
  const ready = await readReady(signal);
  if (!ready) return;
  const sentAt = performance.now();
  const current = await fetch("/api/races/current", {
    signal, cache: "no-store", redirect: "error", credentials: "omit",
  });
  if (!current.ok) return;
  const snapshot = readEnvelope(await current.json());
  const { runtime } = snapshot;
  if (!signal.aborted && runtime && runtime.phase !== "SWITCHING" && runtime.version === ready.version) {
    return { ...ready, snapshot, sentAt, receivedAt: performance.now() };
  }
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
