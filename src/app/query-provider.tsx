"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { watchAccountCache } from "@/features/player-profile/account-updates";
import { watchSessionQueries } from "@/features/sign-in/session-events";
import { createQueryClient } from "@/shared/lib/query/client";

export function QueryProvider({ children }: { children: ReactNode }) {
  const [client] = useState(createQueryClient);
  useEffect(() => watchSessionQueries(client), [client]);
  useEffect(() => watchAccountCache(client), [client]);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
