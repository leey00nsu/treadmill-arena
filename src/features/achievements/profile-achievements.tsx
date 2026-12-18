import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect } from "react";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { Medal } from "../collection/appearance";
import art from "../collection/appearance.module.css";
import { achievementsQuery, SessionChanged } from "../player-profile/account-request";
import type { SessionView } from "../player-profile/use-account-page";
import styles from "./achievements.module.css";
import { featuredGoals } from "./presentation";

export function useProfileAchievements(session: SessionView | undefined, refresh: () => void) {
  const client = useQueryClient();
  const scope = session?.profile.scope;
  const signal = session?.signal;
  // A failed trophy read should not block equipment or account history.
  const { data, error, isFetching, refetch } = useQuery(achievementsQuery(client, scope));
  const list = isFetching ? undefined : error ? null : data;
  useEffect(() => {
    if (signal && !signal.aborted && error instanceof SessionChanged) refresh();
  }, [error, signal, refresh]);

  return { list, retry: () => void refetch() };
}

export function ProfileAchievements({ list, retry }: ReturnType<typeof useProfileAchievements>) {
  return (
    <PixelPanel className={styles.profile} role="region" aria-label="대표 업적">
      <div className={styles.row}>
        <h2><PixelArt name="crown" />대표 업적</h2>
        <Link href="/me/achievements" prefetch={false}>내 업적 {list && list.overall.completed + "/" + list.overall.total} →</Link>
      </div>
      {list === undefined ? <p role="status">업적 확인 중…</p> : !list ? (
        <div className={styles.row}>
          <p role="alert">업적을 불러오지 못했습니다.</p>
          <PixelButton size="sm" onClick={retry}>다시 시도</PixelButton>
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
