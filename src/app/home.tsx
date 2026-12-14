"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { ArenaHeader } from "@/features/arena-playback/arena-header";
import { LandingBroadcast } from "@/features/arena-playback/landing-broadcast";
import arena from "@/features/arena-playback/arena.module.css";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import styles from "./page.module.css";

export function Home({ account, initialReduced, version }: { version?: string; account: ReactNode; initialReduced: boolean }) {
  const feedback = usePixelFeedback("home", initialReduced);
  // 동작 줄이기를 다시 꺼도 같은 화면의 첫 등장을 재생하지 않는다.
  const [skipIntro, setSkipIntro] = useState(false);
  if (feedback.reduced && !skipIntro) setSkipIntro(true);

  return (
    <div className={`${theme.theme} ${arena.arena} ${styles.home}`} data-reduced={feedback.reduced}>
      <div className={`${arena.board} ${styles.board}`}>
        <ArenaHeader page="홈" feedback={feedback}>{account}</ArenaHeader>
        <PixelPanel className={styles.stage}>
          <main className={styles.hero} data-intro={!skipIntro}>
            <h1><PixelArt name="hero" /></h1>
            <LandingBroadcast version={version} reduced={feedback.reduced} />
            <Link href="/arena" prefetch={false} onFocus={() => setSkipIntro(true)}
              className={`${pixel.frame} ${pixel.button} ${pixel.gold} ${styles.enter}`}>
              <PixelIcon name="play" size={32} />경기장 입장하기
            </Link>
          </main>
        </PixelPanel>
        <footer aria-label="게임 방법">
          <PixelPanel className={styles.guide}>
            <ol>
              <li><b>01</b> 레이서 살펴보기</li>
              <li><b>02</b> 무료 포인트 베팅</li>
              <li><b>03</b> 관전과 응원</li>
            </ol>
          </PixelPanel>
        </footer>
      </div>
    </div>
  );
}
