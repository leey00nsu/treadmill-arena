import Link from "next/link";
import { useEffect, useState } from "react";
import type { AchievementList } from "@/entities/achievements/types";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { Medal } from "../collection/appearance";
import art from "../collection/appearance.module.css";
import { request, SessionChanged, type SessionView } from "../player-profile/use-account-page";
import styles from "./achievements.module.css";
import { featuredGoals } from "./presentation";

export function ProfileAchievements({ session, refresh }: { session: SessionView; refresh: () => void }) {
  const { profile: { scope }, signal } = session;
  const [list, setList] = useState<AchievementList | null>();
  const [retry, setRetry] = useState(0);

  // A failed trophy read should not block equipment or account history.
  useEffect(() => {
    const controller = new AbortController();
    const current = AbortSignal.any([signal, controller.signal]);
    void request<AchievementList>("/api/achievements", current, scope).then(data => {
      if (!current.aborted) setList(data);
    }).catch(error => {
      if (current.aborted) return;
      if (error instanceof SessionChanged) refresh();
      else setList(null);
    });
    return () => controller.abort();
  }, [scope, signal, refresh, retry]);

  return (
    <PixelPanel className={styles.profile} role="region" aria-label="대표 업적">
      <div className={styles.row}>
        <h2><PixelArt name="crown" />대표 업적</h2>
        <Link href="/me/achievements" prefetch={false}>내 업적 {list && list.overall.completed + "/" + list.overall.total} →</Link>
      </div>
      {list === undefined ? <p role="status">업적 확인 중…</p> : !list ? (
        <div className={styles.row}>
          <p role="alert">업적을 불러오지 못했습니다.</p>
          <PixelButton size="sm" onClick={() => { setList(undefined); setRetry(retry + 1); }}>다시 시도</PixelButton>
        </div>
      ) : list.featured.length ? (
        <ol className={styles.slots}>
          {featuredGoals(list).map(goal => (
            <li key={goal.id} className={art.tone} data-grade={goal.grade}><Medal />{goal.name}</li>
          ))}
        </ol>
      ) : <p>내 업적에서 달성한 업적을 최대 3개까지 선택하세요.</p>}
    </PixelPanel>
  );
}
