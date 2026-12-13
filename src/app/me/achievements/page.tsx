import { cookies } from "next/headers";
import { Achievements } from "@/features/achievements/achievements";

export const metadata = { title: "내 업적 | Treadmill Arena" };

export default async function AchievementsPage() {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return <Achievements initialReduced={reduced} />;
}
