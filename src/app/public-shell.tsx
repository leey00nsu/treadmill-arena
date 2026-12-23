"use client";

import { usePathname, useRouter } from "next/navigation";
import { useLayoutEffect, useState, type PointerEvent, type ReactNode } from "react";
import { AchievementNotifications } from "@/features/achievements/achievement-notifications";
import { ArenaHeader, HeaderSlot, publicPages } from "@/features/arena-playback/arena-header";
import arena from "@/features/arena-playback/arena.module.css";
import { AccountHeader, useAccountHeader } from "@/features/sign-in/account-menu";
import { GuestAccess } from "@/features/sign-in/guest-access";
import { LoginFailurePending } from "@/features/sign-in/auth-entry";
import { firstVisit, useFirstVisit } from "@/shared/ui/pixel/first-visit";
import { FirstVisitDialog } from "@/shared/ui/pixel/first-visit-dialog";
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
  const router = useRouter();
  const { header, button } = useAccountHeader(path);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const feedback = useFeedbackOwner("home");
  const { blockPlayback } = feedback;
  const required = useFirstVisit(path);
  const blocked = required !== false;
  useLayoutEffect(() => blockPlayback(blocked), [blocked, blockPlayback]);

  // The account slot streams in separately. Only reserve priority on a
  // failed OAuth return until AuthEntry reports the actual dialog state.
  const [loginPending, setLoginPending] = useState<boolean>();
  const waitForLogin = required && path === "/" &&
    (loginPending ?? new URLSearchParams(location.search).get("login") === "failed");
  function enter(enabled: boolean) {
    if (!required || !firstVisit.complete(() => feedback.confirmSound(enabled))) return;
    if (enabled) feedback.interact();
    if (path === "/") router.push("/arena");
  }

  function activate(event: PointerEvent) {
    if (blocked) return;
    // Mouse presses and completed touch/pen gestures grant user activation.
    const activation = event.pointerType === "mouse" ? "pointerdown" : "pointerup";
    if (event.isTrusted && !document.hidden && event.type === activation) feedback.activate();
  }
  return (
    <PixelFeedback.Provider value={feedback}>
      <div className={`${theme.theme} ${arena.arena} ${path === "/" ? home.home : ""}`} data-reduced={feedback.reduced}
        onPointerDownCapture={activate} onPointerUpCapture={activate}
        onKeyDownCapture={event => {
          if (!blocked && event.isTrusted && !document.hidden) feedback.activate();
        }}
        onClickCapture={event => {
          // React capture covers portals and keyboard-generated clicks as well.
          if (blocked || !event.isTrusted || !(event.target instanceof Element)) return;
          const control = event.target.closest("button, a[href], [role=button], [role=menuitem]");
          if (!control || control.closest(':disabled, [aria-disabled="true"], [inert]')) return;
          if (event.detail && control.getAttribute("role") === "tab") return;
          feedback.interact(control.getAttribute("data-sound") === "select" ? "select" : "click");
        }}>
        <div inert={blocked} className={`${arena.board} ${path === "/" ? home.board : ""}`}>
          <ArenaHeader path={path} accountRef={setSlot} account={button} />
          <GuestAccess arena={path === "/arena"} blocked={blocked}
            notifications={path !== "/rankings" && <AchievementNotifications key={path} />}>
            <LoginFailurePending.Provider value={setLoginPending}>
              <AccountHeader.Provider value={header}>
                <HeaderSlot.Provider value={slot}>{children}</HeaderSlot.Provider>
              </AccountHeader.Provider>
            </LoginFailurePending.Provider>
          </GuestAccess>
        </div>
      </div>
      {required && !waitForLogin && <FirstVisitDialog onEnter={enter} />}
    </PixelFeedback.Provider>
  );
}
