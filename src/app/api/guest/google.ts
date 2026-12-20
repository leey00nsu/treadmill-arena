import "server-only";

import { randomUUID } from "node:crypto";
import { makeSignature } from "better-auth/crypto";
import { google, verifyGoogleIdToken } from "better-auth/social-providers";
import { and, eq, sql } from "drizzle-orm";
import { derive, digest, randomValue, SessionChanged, setCookie, writeCookie, type Transaction } from "@/shared/auth/guest";
import { getAuthenticatedSession } from "@/shared/auth/access";
import { roleForGoogleEmail } from "@/shared/auth/policy";
import { getAuth } from "@/shared/auth/server";
import { database } from "@/shared/db/connection";
import { account, guestFlow, session, user } from "@/shared/db/schema";
import { ensureProfile } from "@/shared/nickname/profile.server";
import { raceFeed } from "@/features/race-lifecycle/current.server";
import { lockGuest, type Guest } from "./store";

const fresh = sql`${guestFlow.expiresAt} > clock_timestamp()`;
const deadline = sql`clock_timestamp() + interval '5 minutes'`;
const callback = () => new URL("/api/auth/callback/google", process.env.BETTER_AUTH_URL).href;

function provider() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId?.trim() || !clientSecret?.trim()) throw new Error("Google unavailable");
  return google({ clientId, clientSecret });
}

export async function startGoogle(login: Guest) {
  const state = "guest." + randomValue();
  const url = await provider().createAuthorizationURL({
    state, codeVerifier: derive("pkce", state), redirectURI: callback(),
  });
  url.searchParams.set("nonce", derive("nonce", state));
  await database().transaction(async tx => {
    await lockGuest(tx, login);
    await tx.delete(guestFlow).where(eq(guestFlow.sessionId, login.session.id));
    await tx.insert(guestFlow).values({
      sessionId: login.session.id, stateHash: digest(state), phase: "start", expiresAt: deadline,
    });
  });
  return { url: url.href };
}

// Create the Better Auth session in the SAME transaction that invalidates
// guest credentials. Never set a member cookie on an uncommitted result.
async function memberSession(tx: Transaction, userId: string, headers: Headers) {
  const auth = getAuth();
  if (!auth) throw new Error("Auth unavailable");
  const { authCookies, secret, sessionConfig } = await auth.$context;
  await ensureProfile(tx, userId);
  const token = randomValue();
  const expiresAt = new Date(Date.now() + sessionConfig.expiresIn * 1000);
  const sessionId = randomUUID();
  await tx.insert(session).values({ id: sessionId, userId, token, expiresAt });
  setCookie(headers, authCookies.sessionToken.name, token + "." + await makeSignature(token, secret), sessionConfig.expiresIn);
  writeCookie(headers, "play");
  writeCookie(headers, "seed");
  return { sessionId, expiresAt };
}

function identity(email: string) {
  const verified = { email, emailVerified: true };
  return { ...verified, role: roleForGoogleEmail(verified, process.env.ADMIN_EMAILS) } as const;
}

async function exchange(code: string, state: string) {
  const google = provider();
  const tokens = await google.validateAuthorizationCode({ code, codeVerifier: derive("pkce", state), redirectURI: callback() });
  const profile = tokens.idToken && await verifyGoogleIdToken({
    token: tokens.idToken, audience: google.options.clientId, nonce: derive("nonce", state),
  });
  if (!profile || typeof profile.sub !== "string" || !profile.sub.trim() ||
      typeof profile.email !== "string" || !profile.email.trim() || profile.email_verified !== true) {
    throw new SessionChanged();
  }
  return {
    subject: profile.sub, email: profile.email.trim().toLowerCase(),
    name: typeof profile.name === "string" ? profile.name : "Google",
    image: typeof profile.picture === "string" ? profile.picture : null,
  };
}

export async function googleCallback(request: Request) {
  const params = new URL(request.url).searchParams;
  const state = params.get("state");
  const code = params.get("code");
  const login = await getAuthenticatedSession(request.headers);
  if (!state || !/^guest\.[\w-]{43}$/.test(state) || !login?.guest ||
      params.getAll("state").length !== 1) throw new SessionChanged();
  const match = and(eq(guestFlow.sessionId, login.session.id), eq(guestFlow.stateHash, digest(state)), fresh);
  // Consume before network I/O. A newer attempt replaces this row, so a
  // delayed provider response cannot complete a superseded exchange.
  const [claimed] = await database().update(guestFlow).set({ phase: "exchange" })
    .where(and(match, eq(guestFlow.phase, "start"))).returning({ id: guestFlow.sessionId });
  if (!claimed || !code || params.getAll("code").length !== 1 || params.has("error")) throw new SessionChanged();
  const { subject, email, name, image } = await exchange(code, state);
  const headers = new Headers({ Location: "/auth/return", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  const promoted = await database().transaction(async tx => {
    await lockGuest(tx, login);
    const [attempt] = await tx.select().from(guestFlow).where(and(match, eq(guestFlow.phase, "exchange"))).for("update");
    if (!attempt) throw new SessionChanged();
    const [linked] = await tx.select({ id: account.userId }).from(account)
      .where(and(eq(account.providerId, "google"), eq(account.accountId, subject))).for("share");
    const [collision] = await tx.select({ id: user.id }).from(user)
      .where(sql`lower(${user.email}) = ${email} and ${user.id} <> ${linked?.id ?? login.user.id}`);
    if (collision) throw new SessionChanged();
    if (linked) {
      await tx.update(guestFlow).set({
        phase: "confirm", memberId: linked.id, subject, email, confirmationId: randomUUID(), expiresAt: deadline,
      }).where(match);
      return false;
    }

    const id = login.user.id;
    await tx.insert(account).values({ id: randomUUID(), userId: id, providerId: "google", accountId: subject });
    await tx.delete(session).where(eq(session.userId, id));
    await tx.update(user).set({
      ...identity(email), name, image, guestState: "member", guestLastActiveAt: null,
      guestBrowserHash: null, guestReturnHash: null,
    }).where(eq(user.id, id));
    await memberSession(tx, id, headers);
    writeCookie(headers, "return");
    return true;
  });
  if (promoted) raceFeed.revokeSession(login.session.token);
  return new Response(null, { status: 302, headers });
}

export async function comparison(login: Guest) {
  const [pending] = await database().select({
    id: guestFlow.confirmationId, expiresAt: guestFlow.expiresAt, memberPoints: user.points,
    guestPoints: sql<number>`(select points from "user" where id = ${login.user.id})`,
  }).from(guestFlow).innerJoin(user, eq(user.id, guestFlow.memberId))
    .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "google"), eq(account.accountId, guestFlow.subject)))
    .where(and(eq(guestFlow.sessionId, login.session.id), eq(guestFlow.phase, "confirm"), fresh, eq(user.guestState, "member")));
  return pending;
}

export async function decideGoogle(login: Guest, id: string, confirm: boolean, browser: string) {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  await database().transaction(async tx => {
    await lockGuest(tx, login);
    const [pending] = await tx.delete(guestFlow).where(and(
      eq(guestFlow.sessionId, login.session.id), eq(guestFlow.phase, "confirm"), eq(guestFlow.confirmationId, id), fresh,
    )).returning();
    if (!pending?.memberId || !pending.subject || !pending.email) throw new SessionChanged();
    if (!confirm) return;
    const [linked] = await tx.select({ id: user.id }).from(account).innerJoin(user, eq(user.id, account.userId))
      .where(and(eq(account.providerId, "google"), eq(account.accountId, pending.subject),
        eq(user.id, pending.memberId), eq(user.guestState, "member"))).for("update");
    if (!linked || +pending.expiresAt <= Date.now()) throw new SessionChanged();
    const value = randomValue();
    await tx.delete(session).where(eq(session.userId, login.user.id));
    await tx.update(user).set({ guestState: "held", guestReturnHash: digest(value), guestLastActiveAt: sql`clock_timestamp()` })
      .where(eq(user.id, login.user.id));
    await tx.update(user).set(identity(pending.email)).where(eq(user.id, linked.id));
    const binding = await memberSession(tx, linked.id, headers);
    await tx.insert(guestFlow).values({ ...binding, phase: "held", stateHash: digest(value) });
    writeCookie(headers, "browser", browser);
    writeCookie(headers, "return", value);
  });
  if (confirm) raceFeed.revokeSession(login.session.token);
  return Response.json({ kind: confirm ? "member" : "guest" }, { headers });
}
