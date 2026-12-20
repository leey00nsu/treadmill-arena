"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import type { AchievementList, FeaturedResult } from "@/entities/achievements/types";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { accountChanged } from "../player-profile/account-updates";
import { HeaderAccount } from "../arena-playback/arena-header";
import { Avatar, grades, Medal, TitleBadge } from "../collection/appearance";
import art from "../collection/appearance.module.css";
import { accountMutation, achievementsQuery, menuQuery, SessionChanged } from "../player-profile/account-request";
import { useAccountPage, usePageView } from "../player-profile/use-account-page";
import { AccountButton, AccountMenu } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import styles from "./achievements.module.css";
import { categories, featuredGoals, filterItems, percent, slotCount, states, type Category, type Goal } from "./presentation";

const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short" });

export function Achievements() {
  const client = useQueryClient();
  const { view: account, scope, refresh, logout, logoutError } = useAccountPage();
  const list = useQuery(achievementsQuery(client, scope));
  const menu = useQuery(menuQuery(client, scope));
  const view = usePageView(account, !list.isFetching && !menu.isFetching && list.data && menu.data
    ? { list: list.data, account: menu.data } : undefined, list.error, menu.error);
  return (
    <>
      <HeaderAccount>
        {view.phase === "ready" ? (
          <AccountMenu key={view.profile.scope} profile={view.account}
            guestScope={view.profile.guest ? view.profile.scope : undefined} onLogout={logout} logoutError={logoutError} />
        ) : view.phase === "guest" ? <LoginDialog defaultOpen /> : (
          <AccountButton busy={view.phase === "loading"} onClick={refresh}
            aria-label={view.phase === "loading" ? "계정 확인 중" : "계정 다시 조회"} />
        )}
      </HeaderAccount>
      {view.phase === "ready" ? (
        <Board key={view.generation} list={view.list} signal={view.signal} refresh={refresh} />
      ) : (
        <main className={styles.notice}>
          <PixelPanel>
            <h1>내 업적</h1>
            {view.phase === "loading" && <p role="status">업적 확인 중…</p>}
            {view.phase === "guest" && <>
              <p>경기장에 입장하거나 Google로 로그인하면 달성한 업적과 보상을 확인할 수 있어요.</p>
              <LoginDialog trigger={<PixelButton variant="default">로그인</PixelButton>} />
            </>}
            {view.phase === "error" && <>
              <p role="alert">업적을 불러오지 못했습니다.</p>
              <PixelButton onClick={refresh}>다시 시도</PixelButton>
            </>}
          </PixelPanel>
        </main>
      )}
    </>
  );
}

function Gauge({ value, total }: { value: number; total: number }) {
  const width = total ? Math.min(value / total, 1) * 100 : 0;
  return <div className={styles.gauge} aria-hidden="true"><span style={{ width: width + "%" }} /></div>;
}

function GoalDetails({ goal }: { goal: Goal }) {
  const [item] = goal.rewards;
  return <>
    <div className={styles.row}>
      <small>{categories[goal.category]} · <span className={art.tone} data-grade={goal.grade}>{grades[goal.grade]}</span></small>
      {goal.completedAt ? <time dateTime={goal.completedAt}><PixelIcon name="check" size={16} />
        {date.format(new Date(goal.completedAt))} 달성</time> : <small>미달성</small>}
    </div>
    <div>
      <h3>{goal.name}</h3>
      <p>{goal.condition}</p>
    </div>
    <div className={styles.progress}>
      <div className={styles.row}>
        <strong>{goal.current.toLocaleString("ko-KR")} / {goal.target.toLocaleString("ko-KR")}</strong>
        <small>전체 이용자 {percent(goal.earnedPercent)} 획득</small>
      </div>
      <Gauge value={goal.current} total={goal.target} />
    </div>
    <div className={styles.reward} role="group" aria-label="보상">
      <small>{item.kind === "title" ? "칭호" : "아바타"}</small>
      {item.kind === "title" ? <TitleBadge item={item} /> : <>
        <Avatar item={item} size={48} />{item.name}
        {item.grade !== goal.grade && <span className={art.tone} data-grade={item.grade}>{grades[item.grade]}</span>}
      </>}
    </div>
  </>;
}

function Board({ list, signal, refresh }: { list: AchievementList; signal: AbortSignal; refresh: () => void }) {
  const client = useQueryClient();
  const { overall, items, featured } = list;
  const pending = useRef(false);
  const mutation = useMutation(accountMutation<FeaturedResult, { action: "feature"; ids: string[] }>(
    client, "/api/achievements", "feature", list.scope, signal,
  ));
  const [category, setCategory] = useState<Category>("all");
  const [state, setState] = useState<keyof typeof states>("all");
  const [saving, setSaving] = useState<string>();
  const [failed, setFailed] = useState<{ id: string; fromSlots: boolean }>();
  const slotsHeading = useRef<HTMLHeadingElement>(null);
  const slots = featuredGoals({ items, featured });
  const visible = filterItems(items, category, state);
  const summary = (key: Category) => key === "all" ? overall : list.categories[key] ?? { completed: 0, total: 0 };
  const selected = summary(category);

  async function toggle(id: string, fromSlots = false) {
    if (saving || pending.current || signal.aborted) return;
    const ids = featured.includes(id) ? featured.filter(key => key !== id) : [...featured, id];
    if (ids.length > slotCount) return;
    setFailed(undefined);
    pending.current = true;
    setSaving(id);
    try {
      const result = await mutation.mutateAsync({ action: "feature", ids });
      if (signal.aborted) return;
      accountChanged("featured");
      const { queryKey } = achievementsQuery(client, list.scope);
      const state = client.getQueryState(queryKey);
      const reconcile = state?.isInvalidated || state?.fetchStatus === "fetching";
      void client.cancelQueries({ queryKey, exact: true });
      // The receipt confirms only the selection, not progress or rewards.
      client.setQueryData(queryKey, current => current && { ...current, featured: result.featured },
        { updatedAt: client.getQueryState(queryKey)?.dataUpdatedAt });
      // A partial save cannot satisfy a concurrent progress refresh.
      if (reconcile) void client.invalidateQueries({ queryKey, exact: true });
      if (fromSlots) slotsHeading.current?.focus();
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SessionChanged) refresh();
      else {
        // A lost response may already have committed. A manual reload must
        // not accept a still-fresh list from before the failed save.
        void client.invalidateQueries({
          queryKey: achievementsQuery(client, list.scope).queryKey, exact: true, refetchType: "none",
        });
        setFailed({ id, fromSlots });
      }
    } finally {
      pending.current = false;
      if (!signal.aborted) setSaving(undefined);
    }
  }

  const failedCard = failed && !failed.fromSlots && visible.some(item => "id" in item && item.id === failed.id);
  const error = <p role="alert">대표 업적 저장을 확인하지 못했습니다. <button type="button" onClick={refresh}>다시 조회</button></p>;
  return (
    <main className={styles.board}>
      <div className={styles.overview}>
        <PixelPanel className={styles.score}>
          <div className={styles.row}>
            <h1 id="top" tabIndex={-1}><PixelArt name="trophy" size={36} />내 업적</h1>
            <Link href="/me" prefetch={false}>내 프로필 →</Link>
          </div>
          <div className={styles.row}>
            <span>전체 달성률 {percent(overall.total ? overall.completed * 100 / overall.total : 0)}</span>
            <strong>{overall.completed} / {overall.total}</strong>
          </div>
          <Gauge value={overall.completed} total={overall.total} />
        </PixelPanel>
        <PixelPanel role="region" aria-label="대표 업적" className={styles.featured}>
          <div className={styles.row}>
            <h2 ref={slotsHeading} tabIndex={-1}><PixelArt name="crown" />대표 업적</h2>
            <span role="status">{saving ? "저장 중…" : featured.length + " / " + slotCount}</span>
          </div>
          <ol className={styles.slots}>
            {Array.from({ length: slotCount }, (_, index) => {
              const goal = slots[index];
              return <li key={index}>
                {goal ? <button type="button" className={art.tone} data-grade={goal.grade}
                  aria-disabled={!!saving} aria-label={goal.name + " 대표 해제"} onClick={() => void toggle(goal.id, true)}>
                  <Medal />{goal.name}<PixelIcon name="close" size={18} />
                </button> : <span>빈 자리 {index + 1}</span>}
              </li>;
            })}
          </ol>
          {failed && !failedCard ? error : <p>{featured.length === slotCount
            ? "다른 업적을 고르려면 대표 업적을 하나 해제하세요."
            : "선택한 업적은 내 프로필에 바로 저장됩니다."}</p>}
        </PixelPanel>
      </div>
      <div className={styles.categories} role="group" aria-label="업적 분류">
        {(Object.keys(categories) as Category[]).map(key => {
          const { completed, total } = summary(key);
          return (
            <button type="button" key={key} id={key === "all" ? "all-achievements" : undefined}
              aria-pressed={category === key} onClick={() => setCategory(key)}>
              {categories[key]}<small>{completed}/{total}</small>
              <Gauge value={completed} total={total} />
            </button>
          );
        })}
      </div>
      <div className={styles.row}>
        <h2 aria-live="polite">{categories[category]} 업적 <small>{selected.completed}/{selected.total} 달성</small></h2>
        <div className={styles.filters} role="group" aria-label="달성 상태">
          {(Object.keys(states) as (keyof typeof states)[]).map(key => (
            <button type="button" key={key} aria-pressed={state === key} onClick={() => setState(key)}>{states[key]}</button>
          ))}
        </div>
      </div>
      <p className={styles.guide}>달성일은 한국 시간 기준입니다. 자동 지급된 보상은 내 프로필의 보관함에서 장착하세요.</p>
      {!visible.length && <PixelPanel className={styles.empty} role="status">
        <p>{state === "earned" ? "아직 달성한 업적이 없습니다." : "표시할 업적이 없습니다."}</p>
        {items.length ? <PixelButton size="sm" onClick={() => {
          setState("all");
          setCategory("all");
          document.getElementById("all-achievements")?.focus();
        }}>전체 업적 보기</PixelButton> : <PixelButton size="sm" onClick={refresh}>다시 조회</PixelButton>}
      </PixelPanel>}
      <div className={styles.grid}>
        {visible.map((item, index) => {
          if ("locked" in item) return (
            <article key={index} className={styles.locked}>
              <svg width="36" height="42" viewBox="0 0 12 14" fill="currentColor" aria-hidden="true">
                <path fillRule="evenodd" d="M4 0h4v1h2v5h2v8H0V6h2V1h2zM4 2v4h4V2zM5 8v3h2V8z" />
              </svg>
              <h3>히든 업적 잠금</h3>
              <p>달성하면 공개됩니다.</p>
            </article>
          );
          const active = featured.includes(item.id);
          const full = !active && featured.length === slotCount;
          return (
            <article key={item.id} className={styles.card} data-earned={!!item.completedAt}>
              <GoalDetails goal={item} />
              {item.completedAt && <>
                <PixelButton size="sm" aria-pressed={active} aria-disabled={!!saving || full} disabled={full}
                  aria-label={item.name + (active ? " 대표 해제" : full ? " 대표 3개 선택됨" : " 대표 선택")} onClick={() => void toggle(item.id)}>
                  {saving === item.id ? "저장 중…" : active ? "대표 해제" : full ? "대표 3개 선택됨" : "대표 선택"}
                </PixelButton>
                {failedCard && failed.id === item.id && error}
              </>}
            </article>
          );
        })}
      </div>
      <a href="#top" className={styles.top}>맨 위로 ↑</a>
    </main>
  );
}
