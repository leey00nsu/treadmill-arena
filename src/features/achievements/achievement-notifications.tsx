"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useFirstVisit } from "@/shared/ui/pixel/first-visit";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { PixelFeedbackTarget, type PixelFeedbackRef } from "@/shared/ui/pixel/use-pixel-effects";
import { accountChanged } from "../player-profile/account-updates";
import { checkSession, sessionBlocked, watchSession } from "../sign-in/session-events";
import styles from "./achievement-notifications.module.css";
import { pollNotifications, type NoticeGoal } from "./notifications";

const pages = new Set(["/", "/arena", "/racers", "/shop", "/me", "/me/achievements"]);

export function AchievementNotifications({ children }: { children: ReactNode }) {
  const path = usePathname();
  const firstVisit = useFirstVisit(path);
  const feedback: PixelFeedbackRef = useRef(null);
  return (
    <PixelFeedbackTarget.Provider value={feedback}>
      {children}
      {pages.has(path) && firstVisit === false && <NoticeRegion key={path} feedback={feedback} />}
    </PixelFeedbackTarget.Provider>
  );
}

function NoticeRegion({ feedback }: { feedback: PixelFeedbackRef }) {
  const client = useQueryClient();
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
      accountChanged("reward");
      stopSound = current?.audio.playNotice();
    }
    function hide() {
      active?.abort();
      clear();
    }
    function refresh() {
      hide();
      if (sessionBlocked()) return;
      active = new AbortController();
      pollNotifications(client, active.signal, show, clear, checkSession);
    }
    const unsubscribe = watchSession({ hide, refresh, resume: refresh });
    window.addEventListener("arena-session-changed", refresh);
    window.addEventListener("online", refresh);
    refresh();
    return () => {
      unsubscribe();
      active?.abort();
      stopSound?.();
      window.removeEventListener("arena-session-changed", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [client, feedback]);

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
