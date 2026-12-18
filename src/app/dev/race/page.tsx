import { notFound } from "next/navigation";
import { RacePreview } from "@/features/race-preview/race-preview";

export const metadata = {
  title: "경주 리플레이 · 트레드밀 아레나",
  robots: { index: false, follow: false },
};

export default function RacePage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <RacePreview />;
}
