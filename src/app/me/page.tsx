import { publicCatalog } from "@/entities/collection/catalog";
import { cookies } from "next/headers";
import { PlayerProfile } from "@/features/player-profile/player-profile";

export const metadata = { title: "내 프로필 | Treadmill Arena" };

export default async function MePage() {
  const reduced = (await cookies()).get("arena-reduced-motion")?.value === "1";
  return <PlayerProfile catalog={publicCatalog} initialReduced={reduced} />;
}
