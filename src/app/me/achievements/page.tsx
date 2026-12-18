import { Achievements } from "@/features/achievements/achievements";

export const metadata = {
  title: "내 업적 | Treadmill Arena",
  robots: { index: false, follow: false },
};

export default function AchievementsPage() {
  return <Achievements />;
}
