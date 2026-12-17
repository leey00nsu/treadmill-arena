import "server-only";

import { createHash, randomUUID } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { deleteSessionCookie, setSessionCookie } from "better-auth/cookies";
import { drizzle } from "drizzle-orm/node-postgres";
import type { Client } from "pg";
import * as schema from "../db/schema";
import { ensureProfile } from "../nickname/profile.server";
import type { AccountAction } from "./access";
import type { ToolsConfig } from "./database";
import { isLocalToken, launchId, localToken, validLocalSecret } from "./session";

export type OperatorLogin = { user: { id: string }; session: { token: string; expiresAt: Date } };
export type Operator = { userId: string; nickname: string; role: "admin" | "user" };

async function selectOperator(client: Client, command: Exclude<AccountAction, { action: "logout" }>) {
  if (command.action === "login") {
    const found = await client.query(`
      select user_id from devtools.registered where user_id=$1 and kind='operator' for share`, [command.userId]);
    if (found.rowCount !== 1) throw new Error("Unavailable operator");
    return command.userId;
  }
  const id = "local-" + randomUUID();
  await client.query(`
    insert into public."user"(id, name, email, role) values ($1, $2, $3, $4)`,
    [id, command.role === "admin" ? "테스트 관리자" : "테스트 회원", id + "@arena.invalid", command.role]);
  await client.query("insert into devtools.accounts(user_id, role, kind) values ($1, $2, 'operator')",
    [id, command.role]);
  return id;
}

// Only called inside the guarded tools route's transaction. The endpoint has
// no HTTP path. Its adapter uses this same client, including the profile hook.
export async function accountPanel(client: Client, config: ToolsConfig, headers: Headers, csrf: string,
  command?: AccountAction & { requestId: string }) {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!validLocalSecret(secret)) {
    if (command) throw new Error("Missing auth secret");
    return { status: { current: null, unavailable: true }, cookies: [] };
  }
  const db = drizzle(client, { schema });
  const launch = launchId(config);
  let login: OperatorLogin | undefined;
  let externalScope: string | undefined;
  const endpoint = createAuthEndpoint.serverOnly({ method: "POST", requireHeaders: true }, async ctx => {
    const { internalAdapter, authCookies } = ctx.context;
    const signed = await ctx.getSignedCookie(authCookies.sessionToken.name, secret);
    const token = signed || "";
    const previous = token && await internalAdapter.findSession(token);
    const external = !!previous && previous.session.expiresAt > new Date() && !isLocalToken(token);
    // Bind confirmation to a verified external session without exposing its cookie.
    if (external) externalScope = createHash("sha256").update(token).digest("hex");
    let current: string | null = null;
    if (command) {
      if (external) throw new Error("Sign out first");
      const browser = createHash("sha256").update(csrf).digest("hex");
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [browser]);
      // Serialize switches from concurrent tabs and also cover CSRF cookie renewal.
      await client.query(`
        delete from public.session s using devtools.logins l
        where s.id=l.session_id and (s.token=$1 or l.browser_hash=$2)`, [token, browser]);
      if (command.action === "logout") {
        deleteSessionCookie(ctx);
      } else {
        current = await selectOperator(client, command);
        const user = await internalAdapter.findUserById(current);
        if (!user) throw new Error("Missing operator");
        const session = await internalAdapter.createSession(current, true, { token: localToken() }, true);
        await client.query("insert into devtools.logins(browser_hash, launch, session_id) values ($1,$2,$3)",
          [browser, launch, session.id]);
        login = { user: { id: current }, session };
        await setSessionCookie(ctx, { user, session }, true);
      }
      await client.query("insert into devtools.commands(request_id,action,result) values ($1,$2,$3)",
        [command.requestId, command.action, { userId: current }]);
    } else if (previous && isLocalToken(token) && previous.session.expiresAt > new Date()) {
      const known = await client.query(`
        select 1 from devtools.logins l join public.session s on s.id=l.session_id
        join devtools.registered a on a.user_id=s.user_id
        where l.session_id=$1 and l.launch=$2 and a.kind='operator' and a.user_id=$3`,
        [previous.session.id, launch, previous.user.id]);
      if (known.rowCount) {
        current = previous.user.id;
        login = { user: { id: current }, session: previous.session };
      }
    }
    return ctx.json({ current, external });
  });

  const auth = betterAuth({
    baseURL: config.origin, secret,
    database: drizzleAdapter(db, { provider: "pg", transaction: false }),
    databaseHooks: { session: { create: { async before({ userId }) { await ensureProfile(db, userId); } } } },
    plugins: [{ id: "local-operator", endpoints: { accountPanel: endpoint } }],
    logger: { disabled: true },
  });
  const { response, headers: result } = await auth.api.accountPanel({ headers, returnHeaders: true });
  return { status: response, login, externalScope, cookies: result.getSetCookie() };
}

export async function listOperators(client: Client) {
  const { rows: operators } = await client.query<Operator>(`
    select a.user_id as "userId", p.nickname, a.role from devtools.registered a
    join public.player_profile p using(user_id) where a.kind='operator' order by a.created_at desc`);
  return operators;
}
