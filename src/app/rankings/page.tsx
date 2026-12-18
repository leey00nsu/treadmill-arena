import { cookies } from "next/headers";
import { audienceCatalog } from "@/entities/collection/catalog";
import { UserRankings } from "@/features/rankings/user-rankings";
import { pageMetadata } from "../site-metadata";

export function generateMetadata() {
  return pageMetadata("/rankings");
}

export default async function RankingsPage() {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return <UserRankings catalog={audienceCatalog} initialReduced={reduced} />;
}
