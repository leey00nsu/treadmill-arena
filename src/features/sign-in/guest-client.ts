export type Comparison = {
  id: string;
  expiresAt: string;
  guestPoints: number;
  memberPoints: number;
};

export type GuestStatus =
  | { kind: "anonymous" | "held" }
  | { kind: "member"; scope: string; expiresAt: string }
  | { kind: "guest"; scope: string; pending?: Comparison };

export class GuestLimit extends Error {
  constructor(readonly retryAtMs: number) { super("GUEST_LIMIT"); }
}

type Action = { action: "prepare" | "prepare-resume" | "touch" | "resume" | "google" }
  | { action: "start"; requestId: string }
  | { action: "confirm" | "cancel"; id: string };

async function send<T>(body?: Action, scope?: string, signal?: AbortSignal): Promise<T> {
  const headers = new Headers();
  if (body) headers.set("Content-Type", "application/json");
  if (scope) headers.set("X-Wallet-Scope", scope);
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetch("/api/guest", {
    method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin", redirect: "error",
    headers, body: body && JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  const data = await response.json();
  if (response.status === 429 && data.code === "GUEST_LIMIT" && Number.isSafeInteger(data.retryAtMs)) {
    throw new GuestLimit(data.retryAtMs);
  }
  if (!response.ok) throw new Error(data.code);
  return data;
}

export function renewGuest(scope: string) {
  return send({ action: "touch" }, scope);
}

export function guestStatus(signal?: AbortSignal) {
  return send<GuestStatus>(undefined, undefined, signal);
}

export async function guestGoogleURL(scope: string, signal: AbortSignal) {
  const { url } = await send<{ url: string }>({ action: "google" }, scope, signal);
  const target = URL.parse(url);
  if (target?.origin !== "https://accounts.google.com") throw new Error("Google unavailable");
  return target.href;
}

const requestKey = "arena.guest.request";
const lock = "arena.guest";

export async function enterArena(signal: AbortSignal, issued: () => void) {
  if (!navigator.locks) {
    const current = await guestStatus(signal);
    if (current.kind !== "anonymous") return current;
    throw new Error("STORAGE_REQUIRED");
  }
  return navigator.locks.request(lock, { signal }, async () => {
    const initial = await guestStatus(signal);
    if (initial.kind === "held" || initial.kind === "member") return initial;
    if (initial.kind !== "guest" && initial.kind !== "anonymous") throw new Error("SESSION_CHANGED");

    // Refresh an existing guest's activity, or establish both HttpOnly cookies.
    signal.throwIfAborted();
    const prepared = await send<GuestStatus | { kind: "ready" }>({ action: "prepare" });
    if (prepared.kind !== "ready") {
      if (prepared.kind === "guest") {
        // The previous start may have set the cookie before its body was lost.
        try {
          if (localStorage.getItem(requestKey)) {
            localStorage.removeItem(requestKey);
            issued();
          }
        } catch { /* An active cookie is enough. */ }
      }
      return prepared;
    }
    if (initial.kind !== "anonymous") throw new Error("SESSION_CHANGED");

    // Only the idempotency key is shared. Keep it across a lost response.
    let requestId: string;
    try {
      requestId = localStorage.getItem(requestKey) ?? crypto.randomUUID();
      localStorage.setItem(requestKey, requestId);
    } catch {
      throw new Error("STORAGE_REQUIRED");
    }
    signal.throwIfAborted();
    // Once sent, finish verification under the lock even if the view goes away.
    const started = await send<GuestStatus>({ action: "start", requestId });
    const current = await guestStatus();
    if (started.kind !== "guest" || current.kind !== "guest" || current.scope !== started.scope) {
      throw new Error("COOKIES_REQUIRED");
    }
    try { localStorage.removeItem(requestKey); } catch { /* Storage permissions changed. */ }
    issued();
    return current;
  });
}

// Never enter the new-account path after observing a held credential.
// The returned status is authoritative even if the activation response was lost.
export async function resumeHeld(signal: AbortSignal) {
  if (!navigator.locks) throw new Error("STORAGE_REQUIRED");
  return navigator.locks.request(lock, { signal }, async () => {
    const before = await guestStatus(signal);
    if (before.kind === "guest" || before.kind === "member") return before;
    if (before.kind !== "held") throw new Error("SESSION_CHANGED");
    signal.throwIfAborted();
    try {
      const prepared = await send<{ kind: string }>({ action: "prepare-resume" });
      if (prepared.kind === "ready") await send({ action: "resume" });
    } catch {
      // The staged cookie may already be live. Verify it before retrying.
    }
    const current = await guestStatus();
    if (current.kind !== "guest" && current.kind !== "member") throw new Error("SESSION_CHANGED");
    return current;
  });
}

export function changeGuest(action: "confirm" | "cancel", guest?: Extract<GuestStatus, { kind: "guest" }>) {
  async function decide() {
    if (!guest?.pending) throw new Error("SESSION_CHANGED");
    return send({ action, id: guest.pending.id }, guest.scope);
  }
  return navigator.locks ? navigator.locks.request(lock, decide) : decide();
}
