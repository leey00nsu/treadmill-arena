"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffectEvent, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import { accountChanged } from "../player-profile/account-updates";
import { checkSession, sessionBlocked, watchSession } from "../sign-in/session-events";
import styles from "./achievement-notifications.module.css";
import { pollNotifications, type NoticeGoal } from "./notifications";

export function AchievementNotifications() {
  const feedback = usePixelFeedback();
  const readFeedback = useEffectEvent(() => feedback);
  const client = useQueryClient();
  const [notice, setNotice] = useState<{ goal: NoticeGoal; guest: boolean; reduced: boolean }>();

  useLayoutEffect(() => {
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
    function show(goal: NoticeGoal, guest: boolean) {
      showing = true;
      const current = readFeedback();
      // Commit the live region before acknowledging this notification.
      flushSync(() => setNotice({ goal, guest, reduced: current.reduced }));
      accountChanged("reward");
      stopSound = current.playNotice();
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
  }, [client]);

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
          {notice.guest && <small>계정 메뉴에서 Google로 연결해 업적을 보관하세요.</small>}
        </div>
      </PixelPanel>}
    </div>
  );
}
