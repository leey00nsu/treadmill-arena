import "server-only";

import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import type { createDatabaseConnection } from "../db/connection";
import { playerProfile } from "../db/schema";
import { drawAlias, isPublicNickname } from "./policy";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
export const profileFields = {
  nickname: playerProfile.nickname, changedAt: playerProfile.changedAt, rankingsPublic: playerProfile.rankingsPublic,
};

export async function ensureProfile(db: Pick<Database, "select" | "insert">, userId: string,
  random: (limit: number) => number = randomInt,
) {
  const find = () => db.select(profileFields).from(playerProfile).where(eq(playerProfile.userId, userId));
  const [existing] = await find();
  if (existing) return existing;

  for (let attempt = 0; attempt < 5; attempt++) {
    const nickname = drawAlias(random);
    if (!isPublicNickname(nickname)) continue;
    const [created] = await db.insert(playerProfile).values({ userId, nickname })
      .onConflictDoNothing().returning(profileFields);
    if (created) return created;
    // A concurrent first read may have won. Retry only if the alias itself collided.
    const [winner] = await find();
    if (winner) return winner;
  }
  throw new Error("Could not allocate a profile alias.");
}
