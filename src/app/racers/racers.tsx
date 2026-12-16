"use client";

import type { ReactNode } from "react";
import type { GalleryRacer } from "@/entities/racer/gallery";
import { HeaderAccount } from "@/features/arena-playback/arena-header";
import { RacerGallery } from "@/features/racer-gallery/gallery";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";

export function Racers({ racers, initialReduced, account }: {
  racers: GalleryRacer[] | null;
  initialReduced: boolean;
  account: ReactNode;
}) {
  const feedback = usePixelFeedback(initialReduced);
  return (
    <>
      <HeaderAccount>{account}</HeaderAccount>
      <RacerGallery racers={racers} reduced={feedback.reduced} />
    </>
  );
}
