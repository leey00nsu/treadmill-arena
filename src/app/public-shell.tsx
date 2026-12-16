"use client";

import { usePathname } from "next/navigation";
import { useState, type PointerEvent, type ReactNode } from "react";
import { ArenaHeader, HeaderSlot, publicPages } from "@/features/arena-playback/arena-header";
import arena from "@/features/arena-playback/arena.module.css";
import { PixelFeedback, useFeedbackOwner } from "@/shared/ui/pixel/use-pixel-effects";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import home from "./page.module.css";

export function PublicShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (!publicPages.some(page => page.href === path) && path !== "/me" && path !== "/me/achievements") {
    return children;
  }
  return <PublicLayout path={path}>{children}</PublicLayout>;
}

function PublicLayout({ path, children }: { path: string; children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const feedback = useFeedbackOwner("home");
  function activate(event: PointerEvent) {
    // Mouse presses and completed touch/pen gestures grant user activation.
    const activation = event.pointerType === "mouse" ? "pointerdown" : "pointerup";
    if (event.isTrusted && !document.hidden && event.type === activation) feedback.activate();
  }
  return (
    <PixelFeedback.Provider value={feedback}>
      <div className={`${theme.theme} ${arena.arena} ${path === "/" ? home.home : ""}`} data-reduced={feedback.reduced}
        onPointerDownCapture={activate} onPointerUpCapture={activate}
        onKeyDownCapture={event => {
          if (event.isTrusted && !document.hidden) feedback.activate();
        }}
        onClickCapture={event => {
          // React capture covers portals and keyboard-generated clicks as well.
          if (!event.isTrusted || !(event.target instanceof Element)) return;
          const control = event.target.closest("button, a[href], [role=button], [role=menuitem]");
          if (!control || control.closest(':disabled, [aria-disabled="true"], [inert]')) return;
          if (event.detail && control.getAttribute("role") === "tab") return;
          feedback.interact(control.getAttribute("data-sound") === "select" ? "select" : "click");
        }}>
        <div className={`${arena.board} ${path === "/" ? home.board : ""}`}>
          <ArenaHeader path={path} accountRef={setSlot} />
          <HeaderSlot.Provider value={slot}>{children}</HeaderSlot.Provider>
        </div>
      </div>
    </PixelFeedback.Provider>
  );
}
