import "server-only";

import { and, asc, eq, getTableColumns, isNull, sql } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { racers, raceEntries, races } from "@/shared/db/schema";
import { projectRacerCareer } from "./career";
import { isColliderData } from "./collider";

export async function getBaseRacerCatalog(db: ReturnType<typeof createDatabaseConnection>["db"]) {
  // 통산 전적과 최근 결과를 같은 DB 스냅샷에서 조회한다.
  const rows = await db.select({
    ...getTableColumns(racers),
    recent: sql<{ raceId: string; finishedAt: string; finalRank: number }[] | null>`(
      select json_agg(recent) from (
        select r.id as "raceId", r.finished_at as "finishedAt", e.final_rank as "finalRank"
        from ${raceEntries} e join ${races} r on r.id = e.race_id
        where e.racer_id = "racers"."id" and r.status = 'FINISHED' and r.result_reason is null and e.final_rank is not null
        order by r.finished_at desc, r.id asc limit 5
      ) recent
    )`,
  }).from(racers)
    .where(and(isNull(racers.creatorId), eq(racers.status, "READY")))
    .orderBy(asc(racers.id));

  return rows.map(({
    id, name, archetype, glbUrl, thumbnailUrl, colliderData, mass, friction, restitution,
    rollingScore, stabilityScore, tags, priorityQueue, totalRaces, totalWins, recent,
  }) => {
    // DB의 READY 제약으로 필수 입력을 보장한다.
    if (
      archetype === null || glbUrl === null || thumbnailUrl === null ||
      mass === null || friction === null || restitution === null ||
      rollingScore === null || stabilityScore === null
    ) {
      throw new Error(`READY base racer "${id}" is missing catalog data.`);
    }
    if (!isColliderData(colliderData)) {
      throw new Error(`READY base racer "${id}" has an invalid collider.`);
    }

    return {
      id, name, archetype, glbUrl, thumbnailUrl, colliderData, mass, friction, restitution,
      rollingScore, stabilityScore, tags, priorityQueue,
      career: projectRacerCareer({ totalRaces, totalWins }, (recent ?? []).map((race) => ({
        ...race, status: "FINISHED", finishedAt: new Date(race.finishedAt),
      }))),
    };
  });
}
