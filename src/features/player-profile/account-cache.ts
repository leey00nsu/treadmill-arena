import type { QueryClient } from "@tanstack/react-query";
import type { requestKey } from "@/shared/lib/query/client";

export const displayLifetime = { staleTime: 60_000, gcTime: 300_000 };
export const historyLifetime = { staleTime: 30_000, gcTime: 300_000 };

export type AccountChange = "nickname" | "visibility" | "equipment" | "featured" | "reward" |
  "claim" | "bet" | "purchase" | "admin" | "clock" | "cheer" | "view";

// Cookie discovery can also detect a replacement without a tab message.
export function retainAccountPages(client: QueryClient, scope: string | null) {
  client.removeQueries({
    predicate: ({ queryKey }) => {
      const [area, , access, , contract] = queryKey as ReturnType<typeof requestKey>;
      return area === "account" && contract === "page" && typeof access === "object" && access.scope !== scope;
    },
  });
}

// Only page queries participate. Receipt checks, wallet dialogs and arena
// polling own their schedules, even when reading the same HTTP endpoint.
export function invalidateAccount(client: QueryClient, change: AccountChange, local = false) {
  const writing = client.isMutating({ predicate: ({ options }) => options.mutationKey?.[3] === "/api/collection" });
  const filters = {
    predicate({ queryKey }: { queryKey: readonly unknown[] }) {
      const [area, , , endpoint, contract, params] = queryKey as ReturnType<typeof requestKey>;
      if (area !== "account" || contract !== "page") return false;
      switch (endpoint) {
        case "/api/rankings":
          if (change === "claim" || change === "admin") return params.category === "points" && params.period === "all";
          if (change === "cheer") return params.category === "cheers";
          if (change === "reward") return params.category === "achievements";
          return ["nickname", "visibility", "equipment", "purchase", "bet", "clock"].includes(change);
        case "/api/achievements":
          return change === "featured" ? !local :
            ["claim", "bet", "purchase", "equipment", "reward", "clock", "cheer", "view", "admin"].includes(change);
        case "/api/wallet":
          return ["claim", "bet", "purchase", "admin", "clock"].includes(change);
        case "/api/bets":
          return change === "bet" || change === "clock";
        case "/api/collection":
          // useCollection defers incoming changes until the receipt is applied.
          if (writing) return false;
          // The writer already installed both the full and display-only snapshots.
          if (change === "equipment" || change === "purchase") return !local;
          return change === "reward" || (!params.locker && ["claim", "bet", "admin", "clock"].includes(change));
        default:
          return false;
      }
    },
  };
  // invalidateQueries alone can join an initial fetch without data. Never
  // let that pre-change response satisfy the post-change refresh.
  void client.cancelQueries(filters);
  return client.invalidateQueries({ ...filters, refetchType: "active" });
}
