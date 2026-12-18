import type { QueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { readQuery, runMutation } from "@/shared/lib/query/client";

export class AdminError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

type Access = { scope: string; client: QueryClient; revoke: () => void };
export const AdminAccess = createContext<Access | null>(null);

export function useAdminAccess() {
  const access = useContext(AdminAccess);
  if (!access) throw new Error("Missing admin access");
  return access;
}

// Match concurrent searches without putting the typed name in a cache key.
// Drop the mapping as soon as the last consumer leaves.
let sequence = 0;
const searches = new Map<string, { id: number; consumers: number }>();

export async function request<T>(access: Access, path: string, signal: AbortSignal, body?: object): Promise<T> {
  const { client, scope } = access;
  const [resource, query] = path.split("?");
  const params = new URLSearchParams(query);
  const text = params.get("q");
  if (text !== null) {
    const search = searches.get(text) ?? { id: ++sequence, consumers: 0 };
    search.consumers++;
    searches.set(text, search);
    params.set("q", String(search.id));
  }
  const identity = {
    area: "admin" as const, scope, endpoint: "/api/admin/" + resource, params: Object.fromEntries(params),
  };
  try {
    const execute = body ? runMutation : readQuery;
    return await execute(client, identity, signal, transport => send<T>(scope, path, transport, body));
  } catch (error) {
    if (error instanceof AdminError && (error.code === "NOT_FOUND" || error.code === "SESSION_CHANGED")) {
      access.revoke();
    }
    throw error;
  } finally {
    if (text !== null) {
      const search = searches.get(text);
      if (search && --search.consumers === 0) searches.delete(text);
    }
  }
}

async function send<T>(scope: string, path: string, signal: AbortSignal, body?: object): Promise<T> {
  const response = await fetch("/api/admin/" + path, {
    cache: "no-store", mode: "same-origin", signal,
    method: body ? "POST" : "GET",
    headers: { "X-Wallet-Scope": scope, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (response.status === 404 || response.status === 401) throw new AdminError("NOT_FOUND");
  const result = await response.json();
  if (!response.ok) throw new AdminError(result.code);
  return result;
}

export function useRead<T>(path: string | null, delay = 0) {
  const access = useAdminAccess();
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ path: string; version: number; data?: T }>();
  const current = result?.path === path && result.version === version ? result : undefined;
  useEffect(() => {
    if (!path || current) return;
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
  }, [access, path, version, delay, current]);

  if (result && result.path !== path) setResult(undefined);
  const retry = useCallback(() => setVersion(value => value + 1), []);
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
