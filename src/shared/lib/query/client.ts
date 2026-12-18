import { QueryClient, QueryObserver } from "@tanstack/react-query";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 0,
        gcTime: 0,
        retry: false,
        networkMode: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
      // Attempt once, including offline. Never queue a write for reconnect.
      mutations: { retry: false, networkMode: "always", gcTime: 30_000 },
    },
  });
}

type Session = { generation: number; controller: AbortController };
const sessions = new WeakMap<QueryClient, Session>();

function session(client: QueryClient) {
  let current = sessions.get(client);
  if (!current) {
    current = { generation: 0, controller: new AbortController() };
    sessions.set(client, current);
  }
  return current;
}

export function discardSession(client: QueryClient) {
  const previous = session(client);
  sessions.set(client, { generation: previous.generation + 1, controller: new AbortController() });
  previous.controller.abort();
  client.clear();
}

export type RequestIdentity = {
  area: "public" | "account" | "admin" | "local";
  // undefined discovers a session, null is a verified guest.
  scope?: string | null;
  endpoint: string;
  contract?: string;
  // Only response selectors. Never include tokens, free text or request bodies.
  params?: Readonly<Record<string, string | number | boolean | null | undefined>>;
};

export function requestKey(client: QueryClient, { area, scope, endpoint, contract, params }: RequestIdentity) {
  if (endpoint.includes("?") || endpoint.includes("#")) throw new Error("Use a bare endpoint and explicit selectors");
  const access = scope === undefined ? "unverified" : scope === null ? "guest" : { scope };
  return [area, session(client).generation, access, endpoint, contract ?? "default", params ?? {}] as const;
}

type Transport<T> = (signal: AbortSignal) => Promise<T>;

// Stop waiting immediately even when the transport ignores cancellation.
// Neither a success nor a domain error from the old session may escape.
function untilAborted<T>(signal: AbortSignal, pending: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

// Share parsed data, never a single-use Response. A disabled observer gives
// each imperative caller a subscription without starting a second fetch.
export async function readQuery<T>(
  client: QueryClient, identity: RequestIdentity, consumer: AbortSignal, read: Transport<T>,
): Promise<T> {
  const signal = AbortSignal.any([consumer, session(client).controller.signal]);
  signal.throwIfAborted();
  const queryKey = requestKey(client, identity);
  const observer = new QueryObserver(client, { queryKey, enabled: false });
  const release = observer.subscribe(() => {});
  // Release synchronously so a same-turn replacement cannot join a dead read.
  signal.addEventListener("abort", release, { once: true });
  try {
    return await untilAborted(signal, client.fetchQuery({
      queryKey,
      queryFn: ({ signal }) => read(signal),
    }));
  } finally {
    signal.removeEventListener("abort", release);
    if (!signal.aborted) release();
    signal.throwIfAborted();
  }
}

export async function runMutation<T>(
  client: QueryClient, identity: RequestIdentity, consumer: AbortSignal, write: Transport<T>,
): Promise<T> {
  const signal = AbortSignal.any([consumer, session(client).controller.signal]);
  signal.throwIfAborted();
  const cache = client.getMutationCache();
  const mutation = cache.build(client, {
    mutationKey: requestKey(client, identity),
    mutationFn: () => {
      signal.throwIfAborted();
      return write(signal);
    },
  });
  try {
    return await untilAborted(signal, mutation.execute(undefined));
  } finally {
    cache.remove(mutation);
    signal.throwIfAborted();
  }
}
