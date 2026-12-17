import "server-only";

import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { toolsConfig } from "@/shared/local-dev/database";
import { guardLocalSession, validLocalSecret } from "@/shared/local-dev/session";
import { createDatabaseConnection } from "@/shared/db/connection";
import { ensureProfile } from "@/shared/nickname/profile.server";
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
  const local = toolsConfig();
  if (!secret?.trim() || !baseURL || !databaseURL?.trim() ||
      (local ? !validLocalSecret(secret) : !clientId?.trim() || !clientSecret?.trim())) {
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

  return configureAuth(db, { baseURL: url.origin, secret, clientId: clientId ?? "", clientSecret: clientSecret ?? "" });
}

export function configureAuth(db: ReturnType<typeof createDatabaseConnection>["db"],
  { baseURL, secret, clientId, clientSecret }: {
    baseURL: string; secret: string; clientId: string; clientSecret: string;
  },
  random?: (limit: number) => number,
) {
  const google = googleRoleSync(clientId, clientSecret, userId => ensureProfile(db, userId, random));
  return betterAuth({
    baseURL,
    secret,
    database: drizzleAdapter(db, { provider: "pg", transaction: true }),
    ...google,
    socialProviders: clientId.trim() && clientSecret.trim() ? google.socialProviders : {},
    hooks: { before: guardLocalSession },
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
      errorURL: new URL(AUTH_RETURN_PATH, baseURL).href,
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
