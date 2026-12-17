import "server-only";
import { headers } from "next/headers";
import { localHeaders } from "@/shared/local-dev/access";
import { toolsConfig, withLocalDatabase } from "@/shared/local-dev/database";
import { LocalDevPanel } from "./panel";

export async function LocalDevEntry() {
  const config = toolsConfig();
  if (!config || !localHeaders(config, await headers())) return null;
  try {
    await withLocalDatabase(config, "read", async () => {});
  } catch {
    return null;
  }
  return <LocalDevPanel />;
}
