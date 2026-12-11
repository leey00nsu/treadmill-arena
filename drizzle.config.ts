import { defineConfig } from "drizzle-kit";
import { loadDatabaseUrl } from "./scripts/load-db-env";

const url = loadDatabaseUrl();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/shared/db/schema.ts",
  out: "./drizzle",
  ...(url ? { dbCredentials: { url } } : {}),
});
