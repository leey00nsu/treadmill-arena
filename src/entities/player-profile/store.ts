import "server-only";

import { randomInt } from "node:crypto";
import { and, DrizzleQueryError, eq, sql } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { playerProfile, session } from "@/shared/db/schema";
import { nicknameChange } from "./policy";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Owner = { user: { id: string } };
type Profile = Pick<typeof playerProfile.$inferSelect, "nickname" | "changedAt">;
const fields = { nickname: playerProfile.nickname, changedAt: playerProfile.changedAt };

export async function readProfile(db: Database, owner: Owner) {
  const userId = owner.user.id;
  const find = () => db.select(fields).from(playerProfile).where(eq(playerProfile.userId, userId));
  const [existing] = await find();
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt++) {
    const nickname = "관객#" + String(randomInt(100_000_000)).padStart(8, "0");
    const [created] = await db.insert(playerProfile).values({ userId, nickname })
      .onConflictDoNothing().returning(fields);
    if (created) return created;
    // A concurrent first read may have won. Retry only if the alias itself collided.
    const [winner] = await find();
    if (winner) return winner;
  }
  throw new Error("Could not allocate a profile alias.");
}

class ExpiredSession extends Error {}

export async function saveNickname(db: Database, owner: Owner, nickname: string,
  { token, expiresAt }: { token: string; expiresAt: Date },
) {
  const userId = owner.user.id;
  const ownRow = eq(playerProfile.userId, userId);
  try {
    return await db.transaction(async tx => {
      // Check after potential waits on the profile row and the unique index.
      // Hold the session through commit so revocation and this write are ordered.
      async function saved(profile: Profile) {
        const [currentSession] = await tx.select({ expiresAt: session.expiresAt }).from(session)
          .where(and(eq(session.userId, userId), eq(session.token, token))).for("share");
        const now = Date.now();
        if (!currentSession || now >= currentSession.expiresAt.getTime() || now >= expiresAt.getTime()) {
          throw new ExpiredSession();
        }
        return { status: "saved", profile } as const;
      }

      const lock = () => tx.select(fields).from(playerProfile).where(ownRow).for("update");
      let [current] = await lock();
      // A valid scope can also come from the wallet before the first profile GET.
      if (!current) {
        const [created] = await tx.insert(playerProfile)
          .values({ userId, nickname, changedAt: sql`clock_timestamp()` })
          .onConflictDoNothing({ target: playerProfile.userId }).returning(fields);
        if (created) return saved(created);
        [current] = await lock();
      }
      const [{ now }] = await tx.select({
        now: sql`clock_timestamp()`.mapWith(playerProfile.changedAt),
      }).from(playerProfile).where(ownRow);
      if (now >= expiresAt) return { status: "expired" } as const;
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
