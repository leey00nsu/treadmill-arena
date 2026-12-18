import { publicCatalog } from "@/entities/collection/catalog";
import { PlayerProfile } from "@/features/player-profile/player-profile";

export const metadata = {
  title: "내 프로필 | Treadmill Arena",
  robots: { index: false, follow: false },
};

export default function MePage() {
  return <PlayerProfile catalog={publicCatalog} />;
}
