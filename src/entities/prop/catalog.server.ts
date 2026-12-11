import "server-only";

import { and, asc, eq, isNull } from "drizzle-orm";
import type { createDatabaseConnection } from "@/shared/db/connection";
import { props } from "@/shared/db/schema";
import { projectPropCareer } from "./career";
import { isColliderData } from "./collider";

export async function getBasePropCatalog(db: ReturnType<typeof createDatabaseConnection>["db"]) {
  const rows = await db.select().from(props)
    .where(and(isNull(props.creatorId), eq(props.status, "READY")))
    .orderBy(asc(props.id));

  return rows.map(({
    id, name, archetype, glbUrl, thumbnailUrl, colliderData, mass, friction, restitution,
    rollingScore, stabilityScore, tags, priorityQueue, totalRaces, totalWins,
  }) => {
    // The READY constraint guarantees these fields in the database.
    if (
      archetype === null || glbUrl === null || thumbnailUrl === null ||
      mass === null || friction === null || restitution === null ||
      rollingScore === null || stabilityScore === null
    ) {
      throw new Error(`READY base prop "${id}" is missing catalog data.`);
    }
    if (!isColliderData(colliderData)) {
      throw new Error(`READY base prop "${id}" has an invalid collider.`);
    }

    return {
      id, name, archetype, glbUrl, thumbnailUrl, colliderData, mass, friction, restitution,
      rollingScore, stabilityScore, tags, priorityQueue,
      career: projectPropCareer({ totalRaces, totalWins }),
    };
  });
}
