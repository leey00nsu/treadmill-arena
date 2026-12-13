"use client";

import type { ReactNode } from "react";
import type { GalleryRacer } from "@/entities/racer/gallery";
import { ArenaHeader } from "@/features/arena-playback/arena-header";
import arena from "@/features/arena-playback/arena.module.css";
import { RacerGallery } from "@/features/racer-gallery/gallery";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";

export function Racers({ racers, initialReduced, account }: {
  racers: GalleryRacer[] | null;
  initialReduced: boolean;
  account: ReactNode;
}) {
  const feedback = usePixelFeedback("home", initialReduced);
  return (
    <div className={`${theme.theme} ${arena.arena}`} data-reduced={feedback.reduced}>
      <div className={arena.board}>
        <ArenaHeader page="레이서" feedback={feedback}>{account}</ArenaHeader>
        <RacerGallery racers={racers} reduced={feedback.reduced} />
      </div>
    </div>
  );
}
