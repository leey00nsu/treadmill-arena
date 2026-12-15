import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AchievementNotifications } from "@/features/achievements/achievement-notifications";
import { chunkRecovery } from "@/features/arena-playback/recovery-script";
import "./globals.css";

export const metadata: Metadata = {
  title: "Treadmill Arena",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <head><script dangerouslySetInnerHTML={{ __html: chunkRecovery }} /></head>
      <body><AchievementNotifications>{children}</AchievementNotifications></body>
    </html>
  );
}
