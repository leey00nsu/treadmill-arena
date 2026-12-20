import { mutationOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { readQuery, requestKey, runMutation } from "@/shared/lib/query/client";
import type { RankingVisibility, VisibilityField } from "@/shared/rankings";
import { displayLifetime, historyLifetime } from "./account-cache";
import type { AccountProfile } from "../sign-in/account-menu";
import type { AchievementAction, AchievementList } from "@/entities/achievements/types";
import type { CollectionAction } from "@/entities/collection/types";

export class SessionChanged extends Error {
  constructor(readonly guest = false) { super(); }
}
export class NicknameRejected extends Error {}
export class RequestRejected extends Error {}

const messages: Record<string, string> = {
  INVALID_NICKNAME: "한글 완성형, 영문, 숫자만 2~10자로 입력해 주세요.",
  RESERVED_NICKNAME: "운영진을 나타내는 이름은 사용할 수 없습니다.",
  PROHIBITED_NICKNAME: "금칙어가 포함되어 있습니다.",
  NICKNAME_TAKEN: "이미 사용 중인 닉네임입니다. 다른 이름을 입력해 주세요.",
};

type Write = AchievementAction | CollectionAction | { nickname: string } | Partial<RankingVisibility> | { date: string };

type ReadOptions = {
  cursor?: string;
  verify?: "bet" | "claim" | "rankings" | "daily" | "collection" | VisibilityField;
};

function readAccount<T>(endpoint: string, scope?: string, options?: ReadOptions) {
  const cursor = options?.cursor;
  const identity = {
    area: "account" as const, endpoint, scope,
    params: cursor ? { cursor } : undefined,
    // Cookie checks and reconciliation must start after their triggering response.
    contract: options?.verify,
  };
  const path = cursor ? endpoint + "?cursor=" + encodeURIComponent(cursor) : endpoint;
  return { identity, read: (signal: AbortSignal) => send<T>(path, signal, scope) };
}

export function request<T>(
  client: QueryClient, endpoint: string, signal: AbortSignal, scope?: string, options?: ReadOptions,
): Promise<T> {
  const { identity, read } = readAccount<T>(endpoint, scope, options);
  return readQuery(client, identity, signal, read);
}

export function accountQuery<T>(client: QueryClient, endpoint: string, scope?: string, cursor?: string) {
  const { identity, read } = readAccount<T>(endpoint, scope, { cursor });
  return queryOptions({
    queryKey: requestKey(client, identity),
    enabled: !!scope,
    queryFn: ({ signal }) => read(signal),
  });
}

// Keep the permission/receipt contracts separate. Project mixed responses
// inside queryFn so that the cache itself never contains the discarded fields.
export function pageQuery<T, Data = T>(
  client: QueryClient, endpoint: string, scope: string | undefined,
  project: (data: T) => Data, options?: { cursor?: string; locker?: boolean },
) {
  const { identity, read } = readAccount<T>(endpoint, scope, { cursor: options?.cursor });
  const params = options?.locker ? { locker: true } : identity.params;
  return queryOptions({
    queryKey: requestKey(client, { ...identity, contract: "page", params }),
    enabled: !!scope,
    queryFn: async ({ signal }) => {
      const data = await read(signal);
      signal.throwIfAborted();
      return project(data);
    },
  });
}

export function menuQuery(client: QueryClient, scope?: string) {
  return {
    ...pageQuery<AccountProfile>(client, "/shop/account", scope, ({ name, image }) => ({ name, image })),
    ...displayLifetime,
  };
}

export function achievementsQuery(client: QueryClient, scope?: string) {
  return { ...pageQuery<AchievementList>(client, "/api/achievements", scope, data => data), ...historyLifetime };
}

export function accountMutation<T, Body extends Write>(
  client: QueryClient, endpoint: string, contract: string, scope?: string, signal?: AbortSignal,
) {
  return mutationOptions({
    mutationKey: requestKey(client, { area: "account", endpoint, scope, contract }),
    mutationFn: async (body: Body) => {
      if (!scope || !signal) throw new SessionChanged();
      signal.throwIfAborted();
      const result = await send<T>(endpoint, signal, scope, body);
      signal.throwIfAborted();
      return result;
    },
    gcTime: 0,
  });
}

export function mutate<T>(
  client: QueryClient, endpoint: string, signal: AbortSignal, scope: string, body: Write,
): Promise<T> {
  const contract = "action" in body ? body.action : "date" in body ? "daily" : "nickname" in body ? "nickname" : "visibility";
  return runMutation(client, { area: "account", endpoint, scope, contract }, signal,
    transport => send<T>(endpoint, transport, scope, body));
}

async function send<T>(path: string, signal: AbortSignal, scope?: string, body?: Write): Promise<T> {
  const headers = new Headers();
  if (scope) headers.set("X-Wallet-Scope", scope);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    cache: "no-store", credentials: "same-origin", redirect: "error", headers,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    method: body === undefined ? "GET" : "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) throw new SessionChanged(true);
  const data = await response.json();
  if (data.code === "SESSION_CHANGED") throw new SessionChanged();
  if (!response.ok) {
    if (body !== undefined && messages[data.code]) throw new NicknameRejected(messages[data.code]);
    // Another window may have saved first. Reload the canonical name and deadline.
    if (data.code === "NICKNAME_COOLDOWN") throw new SessionChanged();
    throw new RequestRejected(data.code);
  }
  if (!data.scope || (scope && scope !== data.scope) || !(Date.parse(data.expiresAt) > Date.now())) {
    throw new SessionChanged();
  }
  return data;
}
