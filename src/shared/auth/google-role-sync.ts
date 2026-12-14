import type { BetterAuthOptions } from "better-auth";
import { roleForGoogleEmail } from "./policy";

export function googleRoleSync(clientId: string, clientSecret: string, prepareProfile: (userId: string) => Promise<unknown>) {
  // Better Auth gives validation and database hooks the same endpoint context.
  const googleEmails = new WeakMap<object, { email: string; emailVerified: boolean }>();

  function roleFields(user: { email?: string }, context: object | null) {
    const identity = context && googleEmails.get(context);
    if (identity && typeof user.email === "string") {
      return { ...identity, role: roleForGoogleEmail(identity, process.env.ADMIN_EMAILS) };
    }
  }

  return {
    socialProviders: {
      google: { clientId, clientSecret, disableIdTokenSignIn: true, overrideUserInfoOnSignIn: true },
    },
    user: {
      additionalFields: {
        role: {
          type: ["user", "admin"],
          defaultValue: "user",
          input: false,
        },
      },
      validateUserInfo({ user, source }, context) {
        if (
          source.method === "oauth" &&
          source.oauth?.providerId === "google" &&
          (source.action === "create-user" || source.action === "sign-in") &&
          typeof user.email === "string"
        ) {
          googleEmails.set(context, {
            email: user.email,
            emailVerified: source.oauth.profile?.email_verified === true,
          });
        }
      },
    },
    databaseHooks: {
      // Google commits user + account before createSession. Await the profile before any session insert.
      // The session_issued DB trigger records only successful inserts in the same transaction.
      session: {
        create: {
          async before({ userId }) {
            await prepareProfile(userId);
          },
        },
      },
      user: {
        // The role travels with the original insert in the user/account transaction.
        create: {
          async before(user, context) {
            const data = roleFields(user, context);
            if (data) return { data };
          },
        },
        update: {
          async before(user, context) {
            const data = roleFields(user, context);
            // Sync identity and role while preserving the user's display name and image.
            if (data) return { data: { ...data, name: undefined, image: undefined } };
          },
        },
      },
    },
  } satisfies BetterAuthOptions;
}
