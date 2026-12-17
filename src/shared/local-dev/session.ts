import { randomBytes } from "node:crypto";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { localHeaders } from "./access";
import { launchId, toolsConfig, withLocalDatabase } from "./database";

export const validLocalSecret = (secret?: string): secret is string => !!secret && secret.trim().length >= 32;
export { launchId };
export const localToken = () => "local-" + randomBytes(32).toString("hex");
export const isLocalToken = (token: string) => token.startsWith("local-");

// Apply to the HTTP auth handler as well as server-side getSession. Never let
// a signed development cookie authenticate in ordinary dev or a later launch.
export const guardLocalSession = createAuthMiddleware(async ctx => {
  const { authCookies, secret } = ctx.context;
  const token = await ctx.getSignedCookie(authCookies.sessionToken.name, secret);
  if (!token || !isLocalToken(token)) return;
  const config = toolsConfig();
  if (config && ctx.headers && localHeaders(config, ctx.headers, ctx.method === "POST") &&
      (ctx.path === "/get-session" || ctx.path === "/sign-out")) {
    const valid = await withLocalDatabase(config, "read", async client => {
      const result = await client.query(`
        select 1 from public.session s join devtools.logins l on l.session_id=s.id
        join devtools.registered a on a.user_id=s.user_id
        where s.token=$1 and l.launch=$2 and a.kind='operator'`, [token, launchId(config)]);
      return result.rowCount === 1;
    }).catch(() => {
      // A failed lookup must not turn strict sign-out into a cookie-only success.
      if (ctx.path === "/sign-out") throw new APIError("SERVICE_UNAVAILABLE", { message: "Sign-out is unavailable." });
      return false;
    });
    if (valid) return;
  }
  // Keep unrelated cookies (including OAuth state) on the request.
  const cookie = ctx.headers?.get("cookie")?.split(";")
    .filter(item => item.split("=", 1)[0].trim() !== authCookies.sessionToken.name).join(";") ?? "";
  return { context: { headers: new Headers({ cookie }) } };
});
