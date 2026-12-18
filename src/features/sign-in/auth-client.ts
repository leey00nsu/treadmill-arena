import { useState } from "react";
import { createAuthClient } from "better-auth/client";
import { AUTH_RETURN_PATH } from "@/shared/auth/paths";
import { sessionNotifier } from "./session-events";

let client: ReturnType<typeof createAuthClient> | undefined;

function authClient() {
  return (client ??= createAuthClient({
    baseURL: window.location.origin,
    fetchOptions: { credentials: "same-origin", redirect: "error" },
  }));
}

export async function googleAuthorizationURL(signal: AbortSignal) {
  const { data, error } = await authClient().signIn.social({
    provider: "google",
    callbackURL: AUTH_RETURN_PATH,
    errorCallbackURL: AUTH_RETURN_PATH,
    disableRedirect: true,
    fetchOptions: { signal },
  });
  const url = data?.url && URL.parse(data.url);
  if (error || !url || url.origin !== "https://accounts.google.com") {
    throw new Error("Google authorization is unavailable.");
  }
  return url.href;
}

export async function signOut() {
  const notify = sessionNotifier();
  try {
    const { data, error } = await authClient().signOut({ disableRedirect: true });
    if (error || !data?.success) throw new Error("Sign-out failed.");
  } finally {
    // Even a lost response may have revoked the session. Notify other
    // listeners after navigation too, when the initiating page is gone.
    notify();
  }
}

// Sign-out hides and unmounts the menu. Restore its retry action only after
// the server has verified the same login again.
export function useAccountLogout(scope?: string, returnHome = false) {
  const [failed, setFailed] = useState<string>();
  async function logout() {
    if (!scope) return;
    setFailed(undefined);
    try {
      await signOut();
      if (returnHome) window.location.replace("/");
    } catch {
      setFailed(scope);
    }
  }
  const logoutError = scope && failed === scope ? { dismiss: () => setFailed(undefined) } : undefined;
  return { logout, logoutError };
}
