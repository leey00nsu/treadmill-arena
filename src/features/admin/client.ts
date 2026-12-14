import { createContext, useCallback, useContext, useEffect, useState } from "react";

export class AdminError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export const AdminAccess = createContext({ scope: "", revoke() {} });

export async function request<T>(
  access: React.ContextType<typeof AdminAccess>, path: string, signal?: AbortSignal, body?: object,
): Promise<T> {
  const response = await fetch("/api/admin/" + path, {
    cache: "no-store", mode: "same-origin", signal,
    method: body ? "POST" : "GET",
    headers: { "X-Wallet-Scope": access.scope, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (response.status === 404 || response.status === 401) {
    access.revoke();
    throw new AdminError("NOT_FOUND");
  }
  const result = await response.json();
  if (!response.ok) {
    if (result.code === "SESSION_CHANGED") access.revoke();
    throw new AdminError(result.code);
  }
  return result;
}

export function useRead<T>(path: string | null, delay = 0) {
  const access = useContext(AdminAccess);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ path: string; version: number; data?: T }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const data = await request<T>(access, path, signal);
        if (!signal.aborted) setResult({ path, version, data });
      } catch {
        if (!signal.aborted) setResult({ path, version });
      }
    }, delay);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [access, path, version, delay]);

  if (result && result.path !== path) setResult(undefined);
  const retry = useCallback(() => setVersion(value => value + 1), []);
  const current = result?.path === path && result.version === version ? result : undefined;
  return {
    data: current?.data, failed: !!current && !current.data, pending: !!path && !current,
    retry,
  };
}

export function points(value: number | string | bigint, signed = false) {
  const amount = BigInt(value);
  const sign = amount < 0 ? "−" : signed && amount > 0 ? "+" : "";
  return sign + (amount < 0 ? -amount : amount).toLocaleString("ko-KR") + "P";
}

export function kst(value: string | number) {
  return new Date(new Date(value).getTime() + 9 * 3600000).toISOString().slice(0, 19).replace("T", " ");
}
