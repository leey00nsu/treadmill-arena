import "server-only";

import { ensureProfile, profileFields as fields } from "@/shared/nickname/profile.server";
import { readGameClock } from "@/shared/local-dev/clock-db";
import { and, DrizzleQueryError, eq } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { operationEvent, playerProfile, session, user } from "@/shared/db/schema";
import { nicknameChange } from "./policy";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Owner = { user: { id: string } };
type Profile = Pick<typeof playerProfile.$inferSelect, keyof typeof fields>;
type Login = { token: string; expiresAt: Date };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function readProfile(db: Pick<Database, "select" | "insert">, owner: Owner, verifyWrite = false) {
  if (verifyWrite) {
    // A disconnected POST may still hold the row. Wait for its commit or
    // rollback before returning the setting to a scoped verification read.
    const [profile] = await db.select(fields).from(playerProfile)
      .where(eq(playerProfile.userId, owner.user.id)).for("share");
    if (profile) return profile;
  }
  return ensureProfile(db, owner.user.id);
}

class ExpiredSession extends Error {}

// Check after any wait on a write and hold the session through commit.
async function checkLogin(tx: Transaction, userId: string, { token, expiresAt }: Login) {
  const [current] = await tx.select({ expiresAt: session.expiresAt }).from(session)
    .innerJoin(user, eq(user.id, session.userId))
    .where(and(eq(session.userId, userId), eq(session.token, token), eq(user.guestState, "member"))).for("share", { of: session });
  const now = Date.now();
  if (!current || now >= current.expiresAt.getTime() || now >= expiresAt.getTime()) throw new ExpiredSession();
}

export async function saveVisibility(db: Database, owner: Owner, rankingsPublic: boolean, login: Login) {
  const userId = owner.user.id;
  try {
    return await db.transaction(async tx => {
      await ensureProfile(tx, userId);
      const [profile] = await tx.update(playerProfile).set({ rankingsPublic })
        .where(eq(playerProfile.userId, userId)).returning(fields);
      if (!profile) throw new Error("Missing profile");
      await checkLogin(tx, userId, login);
      return { status: "saved", profile } as const;
    });
  } catch (error) {
    if (error instanceof ExpiredSession) return { status: "expired" } as const;
    throw error;
  }
}

export async function saveNickname(db: Database, owner: Owner, nickname: string,
  login: Login,
) {
  const userId = owner.user.id;
  const ownRow = eq(playerProfile.userId, userId);
  try {
    return await db.transaction(async tx => {
      async function saved(profile: Profile) {
        if (!profile.changedAt) throw new Error("Missing nickname timestamp");
        await tx.insert(operationEvent).values({
          kind: "NICKNAME_CHANGED", code: "SUCCESS", userId, occurredAt: profile.changedAt,
        });
        await checkLogin(tx, userId, login);
        return { status: "saved", profile } as const;
      }

      const lock = () => tx.select(fields).from(playerProfile).where(ownRow).for("update");
      let [current] = await lock();
      // A valid scope can also come from the wallet before the first profile GET.
      if (!current) {
        const [created] = await tx.insert(playerProfile)
          .values({ userId, nickname, changedAt: new Date((await readGameClock(tx)).gameMs) })
          .onConflictDoNothing({ target: playerProfile.userId }).returning(fields);
        if (created) return saved(created);
        [current] = await lock();
      }
      const { realMs, gameMs } = await readGameClock(tx);
      if (realMs >= login.expiresAt.getTime()) return { status: "expired" } as const;
      const now = new Date(gameMs);
      const change = nicknameChange(current, nickname, now);
      if (change !== "allowed") return { status: change, profile: current } as const;
      const [profile] = await tx.update(playerProfile).set({ nickname, changedAt: now })
        .where(ownRow).returning(fields);
      return saved(profile);
    });
  } catch (error) {
    if (error instanceof ExpiredSession) return { status: "expired" } as const;
    const cause = error instanceof DrizzleQueryError ? error.cause : error;
    if (cause instanceof Error && "code" in cause && cause.code === "23505" &&
        "constraint" in cause && cause.constraint === "player_profile_nickname_unique") {
      return { status: "taken" } as const;
    }
    throw error;
  }
}
