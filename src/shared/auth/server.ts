import "server-only";

import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { createDatabaseConnection } from "@/shared/db/connection";
import { googleRoleSync } from "./google-role-sync";
import { AUTH_RETURN_PATH } from "./paths";
import { strictSignOut } from "./sign-out";

function createAuth() {
  const {
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: baseURL,
    DATABASE_URL: databaseURL,
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
  } = process.env;
  if (!secret?.trim() || !baseURL || !databaseURL?.trim() || !clientId?.trim() || !clientSecret?.trim()) {
    return null;
  }

  const url = URL.parse(baseURL);
  if (
    !url ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.href !== `${url.origin}/`
  ) {
    return null;
  }

  const { db } = createDatabaseConnection(databaseURL);

  return betterAuth({
    baseURL: url.origin,
    secret,
    database: drizzleAdapter(db, { provider: "pg", transaction: true }),
    ...googleRoleSync(clientId, clientSecret),
    plugins: [strictSignOut],
    account: {
      accountLinking: { enabled: false },
    },
    emailAndPassword: { enabled: false },
    logger: {
      log(level) {
        if (level === "error") console.error("Authentication failed.");
        if (level === "warn") console.warn("Authentication warning.");
      },
    },
    onAPIError: {
      errorURL: new URL(AUTH_RETURN_PATH, url.origin).href,
      onError() {
        console.error("Authentication request failed.");
      },
    },
  });
}

let auth: ReturnType<typeof createAuth>;

export function getAuth() {
  return (auth ??= createAuth());
}
