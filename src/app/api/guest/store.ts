import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { dailyStatus } from "@/entities/wallet/day";
import { claimDaily } from "@/entities/wallet/rewards";
import { derive, digest, guestLifetime, liveGuest, playToken, readGuest, requireLiveSession, SessionChanged,
  type Transaction } from "@/shared/auth/guest";
import { database } from "@/shared/db/connection";
import { guestIpIssue, guestIssue, session, user } from "@/shared/db/schema";
import { readGameClock } from "@/shared/local-dev/clock-db";
import { ensureProfile } from "@/shared/nickname/profile.server";

export type Guest = NonNullable<Awaited<ReturnType<typeof readGuest>>>;
export class IssueLimit extends Error {
  constructor(readonly serverTimeMs: number, readonly retryAtMs: number) { super(); }
}

export async function lockGuest(tx: Transaction, login: Guest) {
  const [owner] = await tx.select({ id: user.id }).from(user)
    .where(and(eq(user.id, login.user.id), eq(user.guestState, "active"), liveGuest)).for("update");
  if (!owner) throw new SessionChanged();
  await requireLiveSession(tx, login);
}

async function activate(tx: Transaction, userId: string, value: string, now: Date) {
  const expiresAt = new Date(+now + guestLifetime * 1000);
  await tx.insert(session).values({ id: randomUUID(), userId, token: playToken(value), expiresAt });
  const login = await readGuest(tx, value);
  if (!login) throw new SessionChanged();
  return { login, value };
}

export async function touchGuest(login: Guest) {
  return database().transaction(async tx => {
    await lockGuest(tx, login);
    const now = new Date((await readGameClock(tx)).realMs);
    const expiresAt = new Date(+now + guestLifetime * 1000);
    await tx.update(user).set({ guestLastActiveAt: now }).where(eq(user.id, login.user.id));
    await tx.update(session).set({ expiresAt }).where(eq(session.id, login.session.id));
    return { ...login, session: { ...login.session, expiresAt } };
  });
}

export async function issueGuest(browserHash: string, seed: string, requestId: string, ipHash: string | undefined) {
  const requestHash = digest(requestId);
  // A lost response can be retried with the same two HttpOnly cookies. The
  // shared request UUID alone never authenticates or retrieves a session.
  const value = derive("issue", browserHash + ":" + seed + ":" + requestHash);
  return database().transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${browserHash}, 1))`);
    const prior = await readGuest(tx, value);
    if (prior) return { login: prior, value };
    if (!ipHash) throw new Error("Missing guest source");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${ipHash}, 3))`);
    const { realMs } = await readGameClock(tx);
    const now = new Date(realMs);
    // Keep the browser's fixed window anchored to its first successful issue.
    const [browser] = await tx.select().from(guestIssue).where(eq(guestIssue.browserHash, browserHash)).for("update");
    const current = browser && +browser.issuedAt + 86_400_000 > realMs;
    const [boundary] = await tx.select({ at: guestIpIssue.issuedAt }).from(guestIpIssue)
      .where(and(eq(guestIpIssue.ipHash, ipHash), gt(guestIpIssue.issuedAt, new Date(realMs - 3_600_000))))
      .orderBy(desc(guestIpIssue.issuedAt)).offset(29).limit(1);
    const retryAt = Math.max(current && browser.attempts >= 3 ? +browser.issuedAt + 86_400_000 : 0,
      boundary ? +boundary.at + 3_600_000 : 0);
    if (retryAt) throw new IssueLimit(realMs, retryAt);
    const quota = { issuedAt: current ? browser.issuedAt : now, attempts: current ? browser.attempts + 1 : 1 };
    await tx.insert(guestIssue).values({ browserHash, ...quota })
      .onConflictDoUpdate({ target: guestIssue.browserHash, set: quota });
    await tx.insert(guestIpIssue).values({ ipHash, issuedAt: now });

    const id = randomUUID();
    const [created] = await tx.insert(user).values({
      id, name: "GUEST", email: id + "@guest.invalid", guestState: "active", guestLastActiveAt: now,
      guestBrowserHash: browserHash, guestRequestHash: requestHash,
    }).onConflictDoNothing().returning({ id: user.id });
    if (!created) throw new SessionChanged();
    await ensureProfile(tx, id);
    const time = new Date((await readGameClock(tx)).gameMs);
    const result = await claimDaily(tx, { user: { id } }, dailyStatus(time, null).date, async () => time);
    if (result.status !== "claimed") throw new Error("Guest attendance failed");
    return activate(tx, id, value, now);
  });
}

// Even a copy of the return cookie cannot resume play while the switched
// member session is live. Sign-out removes the binding by FK cascade.
const released = sql`not exists (
  select 1 from guest_flow f join session s on s.id=f.session_id
  where f.phase='held' and f.state_hash=${user.guestReturnHash}
    and s.expires_at > (clock_timestamp() at time zone 'UTC')
)`;

export async function heldGuest(value: string, browser: string) {
  const [held] = await database().select({ id: user.id }).from(user)
    .where(and(eq(user.guestReturnHash, digest(value)), eq(user.guestBrowserHash, digest(browser)),
      eq(user.guestState, "held"), released, liveGuest));
  return !!held;
}

// Install the next play cookie before consuming the held credential.
// A dropped activation response then leaves a usable session in the browser.
export function resumeToken(value: string, browser: string) {
  return derive("resume", browser + ":" + value);
}

export async function resumeGuest(value: string, browser: string) {
  return database().transaction(async tx => {
    const [held] = await tx.select({ id: user.id }).from(user)
      .where(and(eq(user.guestReturnHash, digest(value)), eq(user.guestBrowserHash, digest(browser)),
        eq(user.guestState, "held"))).for("update");
    if (!held) throw new SessionChanged();
    const now = new Date((await readGameClock(tx)).realMs);
    const [resumed] = await tx.update(user).set({ guestState: "active", guestReturnHash: null, guestLastActiveAt: now })
      .where(and(eq(user.id, held.id), released, liveGuest)).returning({ id: user.id });
    if (!resumed) throw new SessionChanged();
    return activate(tx, held.id, resumeToken(value, browser), now);
  });
}
