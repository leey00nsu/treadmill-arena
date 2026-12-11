import { loadEnvConfig } from "@next/env";

export function loadDatabaseUrl() {
  loadEnvConfig(process.cwd(), true, {
    info() {},
    error() {
      throw new Error("Could not load the local database environment.");
    },
  });
  return process.env.DATABASE_URL;
}
