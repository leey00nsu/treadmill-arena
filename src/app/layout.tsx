import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AchievementNotifications } from "@/features/achievements/achievement-notifications";
import "./globals.css";

export const metadata: Metadata = {
  title: "Treadmill Arena",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body><AchievementNotifications>{children}</AchievementNotifications></body>
    </html>
  );
}
