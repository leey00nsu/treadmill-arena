import { cookies } from "next/headers";
import { audienceCatalog } from "@/entities/collection/catalog";
import { UserRankings } from "@/features/rankings/user-rankings";

export const metadata = { title: "유저 랭킹 | Treadmill Arena" };

export default async function RankingsPage() {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return <UserRankings catalog={audienceCatalog} initialReduced={reduced} />;
}
