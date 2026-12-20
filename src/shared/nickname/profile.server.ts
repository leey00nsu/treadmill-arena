import "server-only";

import { randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import type { createDatabaseConnection } from "../db/connection";
import { playerProfile } from "../db/schema";
import { drawAliasStem, isPublicNickname } from "./policy";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
export const profileFields = {
  nickname: playerProfile.nickname, changedAt: playerProfile.changedAt, rankingsPublic: playerProfile.rankingsPublic,
  bettingProfitPublic: playerProfile.bettingProfitPublic, holdingsPublic: playerProfile.holdingsPublic,
};

export async function ensureProfile(db: Pick<Database, "select" | "insert">, userId: string,
  random: (limit: number) => number = randomInt,
) {
  const find = () => db.select(profileFields).from(playerProfile).where(eq(playerProfile.userId, userId));
  const [existing] = await find();
  if (existing) return existing;

  // The database replaces the candidate suffix with the first unused number.
  const nickname = drawAliasStem(random) + "#001";
  if (!isPublicNickname(nickname)) throw new Error("Invalid profile alias.");
  const [created] = await db.insert(playerProfile).values({ userId, nickname })
    .onConflictDoNothing({ target: playerProfile.userId }).returning(profileFields);
  if (created) return created;

  const [winner] = await find();
  if (!winner) throw new Error("Could not allocate a profile alias.");
  return winner;
}
