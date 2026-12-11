import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { deleteSessionCookie } from "better-auth/cookies";

export const strictSignOut = {
  id: "strict-sign-out",
  endpoints: {
    signOut: createAuthEndpoint("/sign-out", { method: "POST", requireHeaders: true }, async (ctx) => {
      const { authCookies, secret, internalAdapter } = ctx.context;
      const token = await ctx.getSignedCookie(authCookies.sessionToken.name, secret);
      if (token) {
        try {
          await internalAdapter.deleteSession(token);
        } catch {
          throw new APIError("SERVICE_UNAVAILABLE", { message: "Sign-out is unavailable." });
        }
      }

      deleteSessionCookie(ctx);
      ctx.setHeader("Cache-Control", "no-store");
      return ctx.json({ success: true });
    }),
  },
} satisfies BetterAuthPlugin;
