"use client";

import { broadcastWaiting, onBroadcastWaitChange } from "@/shared/broadcast-wait";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { PixelFeedbackTarget, type PixelFeedbackRef } from "@/shared/ui/pixel/use-pixel-effects";
import styles from "./achievement-notifications.module.css";
import { pollNotifications, type NoticeGoal } from "./notifications";

const pages = new Set(["/", "/arena", "/racers", "/shop", "/me", "/me/achievements"]);

export function AchievementNotifications({ children }: { children: ReactNode }) {
  const path = usePathname();
  const feedback: PixelFeedbackRef = useRef(null);
  return (
    <PixelFeedbackTarget.Provider value={feedback}>
      {children}
      {pages.has(path) && <NoticeRegion key={path} feedback={feedback} />}
    </PixelFeedbackTarget.Provider>
  );
}

function NoticeRegion({ feedback }: { feedback: PixelFeedbackRef }) {
  const [notice, setNotice] = useState<{ goal: NoticeGoal; reduced: boolean }>();

  useEffect(() => {
    let active: AbortController | undefined;
    let showing = false;
    let stopSound: (() => void) | undefined;
    function clear() {
      if (!showing) return;
      showing = false;
      stopSound?.();
      stopSound = undefined;
      flushSync(() => setNotice(undefined));
    }
    function show(goal: NoticeGoal) {
      showing = true;
      const current = feedback.current;
      // Commit the live region before acknowledging this notification.
      flushSync(() => setNotice({ goal, reduced: current?.reduced ?? true }));
      window.dispatchEvent(new Event("arena-reward"));
      if (window.BroadcastChannel) {
        const rewards = new BroadcastChannel("arena-reward");
        rewards.postMessage("refresh");
        rewards.close();
      }
      stopSound = current?.audio.playNotice();
    }
    function hide() {
      active?.abort();
      clear();
    }
    function refresh() {
      hide();
      if (document.hidden || broadcastWaiting()) return;
      active = new AbortController();
      pollNotifications(active.signal, show, clear);
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }

    const unsubscribe = onBroadcastWaitChange(refresh);
    const channel = window.BroadcastChannel ? new BroadcastChannel("arena-session") : null;
    channel?.addEventListener("message", refresh);
    window.addEventListener("arena-session-changed", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", refresh);
    refresh();
    return () => {
      unsubscribe();
      active?.abort();
      stopSound?.();
      channel?.close();
      window.removeEventListener("arena-session-changed", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [feedback]);

  const reward = notice?.goal.rewards[0];
  return (
    <div className={theme.theme + " " + styles.region} role="status" aria-atomic="true" aria-label="업적 알림">
      {notice && reward && <PixelPanel className={styles.notice} data-reduced={notice.reduced}>
        <PixelArt name="trophy" size={40} />
        <div>
          <strong><span>업적 달성</span> {notice.goal.name}</strong>
          <div role="group" aria-label="획득 보상" className={styles.reward}>
            {reward.kind === "avatar" ? "아바타" : "칭호"} · {reward.name}
          </div>
        </div>
      </PixelPanel>}
    </div>
  );
}
