import type { Metadata } from "next";
import type { ReactNode } from "react";

import { AchievementNotifications } from "@/features/achievements/achievement-notifications";
import { chunkRecovery } from "@/features/arena-playback/recovery-script";
import { PublicShell } from "./public-shell";
import { QueryProvider } from "./query-provider";
import "./globals.css";

export const metadata: Metadata = {
  icons: {
    icon: { url: "/favicon.ico", sizes: "16x16 32x32", type: "image/x-icon" },
    apple: { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const LocalDevEntry = process.env.NODE_ENV === "development" && process.env.ARENA_LOCAL_TOOLS === "1"
    ? (await import("@/features/local-dev-tools/entry.server")).LocalDevEntry : null;
  return (
    <html lang="ko">
      <head><script dangerouslySetInnerHTML={{ __html: chunkRecovery }} /></head>
      <body>
        <QueryProvider>
          {LocalDevEntry && <LocalDevEntry />}
          <AchievementNotifications>
            <PublicShell>{children}</PublicShell>
          </AchievementNotifications>
        </QueryProvider>
      </body>
    </html>
  );
}
