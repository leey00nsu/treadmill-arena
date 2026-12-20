"use client";

import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import {
  minimumDecisions, rankingCategories, rankingPeriods, type MyRanking, type RankingCategory,
  type RankingEntry, type RankingPeriod, type Rankings,
} from "@/shared/rankings";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel, PixelTab, PixelTabContent, PixelTabList, PixelTabs } from "@/shared/ui/pixel/pixel-ui";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import { HeaderAccount } from "../arena-playback/arena-header";
import { Avatar, outfit, type Catalog } from "../collection/appearance";
import appearance from "../collection/appearance.module.css";
import { AccountButton, AccountMenu } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import { ConnectGuest } from "../sign-in/google-dialog";
import { useRankings } from "./use-rankings";
import styles from "./rankings.module.css";

const categories = { hitRate: "적중률", streak: "최다 연승", achievements: "업적", cheers: "응원", points: "포인트" };
const periods = { week: "이번 주", month: "이번 달", all: "전체" };
const units = { streak: "연승", achievements: "개", cheers: "회" };
const time = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" });

function metric(category: RankingCategory, period: RankingPeriod) {
  if (category !== "points") return categories[category];
  return period === "all" ? "보유 포인트" : "베팅 수익";
}

function score(category: RankingCategory, period: RankingPeriod, value: number | null) {
  if (value === null) return "기록 없음";
  if (category === "points") {
    const sign = period !== "all" && value > 0 ? "+" : "";
    return sign + value.toLocaleString("ko-KR") + "P";
  }
  return category === "hitRate" ? (value * 100).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "%"
    : value.toLocaleString("ko-KR") + units[category];
}

function Player({ player, catalog, card = false, mine = false }: {
  player: RankingEntry | MyRanking;
  catalog: Catalog;
  card?: boolean;
  mine?: boolean;
}) {
  const { avatar, title } = outfit(catalog, { avatar: player.avatar, title: player.title ?? null });
  return (
    <div className={styles.player}>
      <Avatar item={avatar} size={card ? 96 : 48} label={avatar.name} />
      <div>
        {title && <small className={appearance.tone} data-grade={title.grade}>[{title.name}]</small>}
        <span dir="auto">{player.nickname}</span>{mine && <span className={styles.mine}>나</span>}
      </div>
    </div>
  );
}

function Rank({ rank }: { rank: number }) {
  return (
    <span className={styles.rank} data-rank={rank}>
      {rank >= 1 && rank <= 3 && (
        <svg width="24" height="24" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
          <path fill="#539bff" d="M1 0h5v2h1v2h1v2H4V5H3V3H2V2H1z" />
          <path fill="#ff625c" d="M15 0h-5v2H9v2H8v2h4V5h1V3h1V2h1z" />
          <path fill="var(--rim)" d="M5 4h6v1h2v2h1v6h-1v2h-2v1H5v-1H3v-2H2V7h1V5h2z" />
          <path fill="currentColor" d="M5 5h6v1h1v1h1v5h-1v1h-1v1H5v-1H4v-1H3V7h1V6h1z" />
          <path fill="var(--rim)" d="M7 7h2v2h2v1h-1v2H9v-1H7v1H6v-2H5V9h2z" />
          <path fill="#fff" d="M5 5h4v1H5zM4 6h1v2H4zM7 8h1v1H7z" />
        </svg>
      )}
      {rank}위
    </span>
  );
}

function PointEntry({ me, period }: { me: MyRanking; period: RankingPeriod }) {
  const all = period === "all";
  return <>
    {me.status === "private" && <span>비공개 · <Link href="/me">내 프로필</Link>에서 랭킹 공개와 {metric("points", period)} 설정을 켜세요.</span>}
    {all && me.remaining === minimumDecisions && <span>승패 기록 없음</span>}
    {me.remaining > 0 && <span>{all ? "통산" : periods[period]} 승패 {me.remaining}경기 더 필요</span>}
    {!all && me.score !== null && me.score <= 0 && <span>수익이 0P를 넘어야 순위에 올라요.</span>}
  </>;
}

function MyRecord({ me, category, period }: { me: MyRanking; category: RankingCategory; period: RankingPeriod }) {
  return (
    <div className={styles.record} data-points={category === "points"}>
      {category === "points" && <span>{metric(category, period)}</span>}
      <strong>
        {me.rank !== null && <><Rank rank={me.rank} />{category !== "points" && " · "}</>}
        <span>{score(category, period, me.score)}</span>
      </strong>
      {category === "points" ? <PointEntry me={me} period={period} />
        : me.status === "private" ? <span>랭킹 비공개</span>
        : me.status !== "ranked" && (category === "hitRate" ? <>
          <span>{minimumDecisions - me.remaining} / {minimumDecisions}건</span>
          <span>승패 {me.remaining}건 더 필요</span>
        </> : <span>{category === "streak" ? "첫 승" : category === "cheers" ? "응원 1회" : "업적 1개"}부터 참여</span>)}
    </div>
  );
}

function focusMyRow(row: HTMLTableRowElement, reduced: boolean) {
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
}

function fullyVisible(row: HTMLTableRowElement) {
  const { top, bottom, left, right } = row.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  return top >= y && bottom <= y + (viewport?.height ?? window.innerHeight)
    && left >= x && right <= x + (viewport?.width ?? window.innerWidth);
}

function Standings({ data, catalog }: { data: Rankings; catalog: Catalog }) {
  const { category, items, page, pageSize, me } = data;
  const hitRate = category === "hitRate";
  return (
    <table className={styles.table}>
      <caption className="sr-only">{periods[data.period]} {metric(category, data.period)} 순위표 · {page}페이지</caption>
      <thead>
        <tr>
          <th scope="col">순위</th>
          <th scope="col">유저</th>
          <th scope="col">{metric(category, data.period)}</th>
          {hitRate && <th scope="col" className={styles.count}>승 / 패</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((item, index) => {
          const position = (page - 1) * pageSize + index + 1;
          const mine = me?.position === position;
          return (
            <tr key={position} data-mine={mine} tabIndex={mine ? -1 : undefined}>
              <td><Rank rank={item.rank} /></td>
              <th scope="row">
                <Player player={item} catalog={catalog} mine={mine} />
              </th>
              <td className={category === "points" ? styles.pointAmount : undefined}>
                <span>{score(category, data.period, item.score)}</span>
              </td>
              {hitRate && <td className={styles.count}>{item.wins?.toLocaleString("ko-KR")}승 {item.losses?.toLocaleString("ko-KR")}패</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function RankingCard({ data: { me, category, period }, catalog, accountError, guestScope, refresh, onJump }: {
  guestScope?: string;
  data: Rankings;
  catalog: Catalog;
  accountError: boolean;
  refresh: () => void;
  onJump?: () => void;
}) {
  return (
    <PixelPanel role="complementary" aria-label="내 순위" className={styles.card}
      data-status={accountError ? "error" : me?.status ?? "guest"}>
      {accountError ? <>
        <p role="alert">계정을 확인하지 못했습니다.</p>
        <PixelButton size="sm" onClick={refresh}>계정 다시 조회</PixelButton>
      </> : guestScope ? <>
        <h2>GUEST · 내 순위</h2>
        <p>랭킹에는 공개 설정을 켠 Google 회원만 참여해요. 새 회원으로 연결하면 게스트 때의 기록도 활동한 날짜에 반영돼요.</p>
        <ConnectGuest scope={guestScope} />
      </> : me ? <>
        <h2>{me.rank !== null ? "내 순위" : "내 기록"}</h2>
        <Player player={me} catalog={catalog} card />
        <MyRecord me={me} category={category} period={period} />
        {onJump && <PixelButton size="sm" className={styles.jump} onClick={onJump}>내 순위로 이동</PixelButton>}
      </> : <>
        <h2>내 순위</h2>
        <p>Google 회원은 내 순위를 확인할 수 있어요.</p>
        <LoginDialog trigger={<PixelButton size="sm">로그인</PixelButton>} />
      </>}
    </PixelPanel>
  );
}

function RankingBoard({ data, catalog, move }: { data: Rankings; catalog: Catalog; move: (page: number) => void }) {
  const { total, page, pageSize, asOf, period, category } = data;
  const pages = Math.ceil(total / pageSize);
  return (
    <PixelPanel className={styles.board}>
      <div className={styles.summary}>
        <span role="status">
          <PixelIcon name="users" size={18} />{total.toLocaleString("ko-KR")}명
          <span className="sr-only"> · {periods[period]} {metric(category, period)} {page}페이지</span>
        </span>
        <time dateTime={asOf}>{time.format(new Date(asOf))} (KST) 기준</time>
      </div>
      {(category === "hitRate" || category === "points") && (
        <p className={styles.rule}>승패가 결정된 경기가 {minimumDecisions}경기 이상이어야 랭킹에 표시돼요.</p>
      )}
      {data.items.length ? <Standings data={data} catalog={catalog} />
        : <p className={styles.notice}>아직 참여 조건을 충족한 유저가 없습니다.</p>}
      {pages > 1 && (
        <nav className={styles.pages} aria-label="랭킹 페이지">
          <PixelButton size="sm" disabled={page === 1} onClick={() => move(page - 1)}>이전</PixelButton>
          <span>{page} / {pages}페이지</span>
          <PixelButton size="sm" disabled={page === pages} onClick={() => move(page + 1)}>다음</PixelButton>
        </nav>
      )}
    </PixelPanel>
  );
}

export function UserRankings({ initialReduced, catalog }: { initialReduced: boolean; catalog: Catalog }) {
  const feedback = usePixelFeedback(initialReduced);
  const { query, setQuery, data, view, refresh, logout, logoutError } = useRankings();
  const { category, period } = query;
  const main = useRef<HTMLElement>(null);
  const pendingJump = useRef<{ query: typeof query; signal: AbortSignal; position: number } | null>(null);
  const clearHighlight = useRef<(() => void) | null>(null);
  const position = data?.me?.status === "ranked" ? data.me.position : null;
  const myPage = data && position !== null ? Math.ceil(position / data.pageSize) : null;

  function activePanel() {
    return main.current?.querySelector<HTMLElement>('[role="tabpanel"][data-state="active"]');
  }

  useLayoutEffect(() => () => clearHighlight.current?.(), [data]);

  function jumpToMine() {
    if (!data || myPage === null || view.phase !== "ready" || view.signal.aborted) return;
    if (myPage !== data.page) return move(myPage, position);

    const row = activePanel()?.querySelector<HTMLTableRowElement>('tr[data-mine="true"]');
    if (!row) return;
    clearHighlight.current?.();
    if (!fullyVisible(row)) return focusMyRow(row, feedback.reduced);

    // Keep focus on the button so Enter or Space can repeat the highlight in place.
    row.dataset.highlight = "true";
    const clear = () => {
      window.clearTimeout(timer);
      delete row.dataset.highlight;
      clearHighlight.current = null;
    };
    const timer = window.setTimeout(clear, 900);
    clearHighlight.current = clear;
  }

  function move(page: number, target: number | null = null) {
    if (!data) return;
    const { asOf, version } = data;
    const next = { category, period, page, snapshot: { asOf, version } };
    pendingJump.current = target === null || view.phase !== "ready" ? null : { query: next, signal: view.signal, position: target };
    const panel = activePanel();
    panel?.focus({ preventScroll: true });
    if (target === null) panel?.scrollIntoView({ block: "start" });
    setQuery(next);
  }

  useLayoutEffect(() => {
    const jump = pendingJump.current;
    if (!jump) return;
    // Only the original request and login can complete this jump, even on a retry of the same page.
    const current = jump.query === query && view.phase === "ready" && jump.signal === view.signal;
    if (current && data === undefined) return;
    pendingJump.current = null;
    if (!current || !data || position !== jump.position || view.phase !== "ready" || view.signal.aborted) return;
    if (data.asOf !== query.snapshot?.asOf || data.version !== query.snapshot.version) return;
    const panel = activePanel();
    if (!panel || document.activeElement !== panel) return;
    const row = panel.querySelector<HTMLTableRowElement>('tr[data-mine="true"]');
    if (row) focusMyRow(row, feedback.reduced);
  }, [query, view, data, position, feedback.reduced]);

  // The period check can detect a changed cookie even on a cache hit.
  // Keep the previous identity and logout action hidden until it succeeds.
  const checkingAccount = view.phase === "loading" || (view.phase === "ready" && data === undefined);
  return (
    <>
      <HeaderAccount>
        {view.phase === "ready" && data ? <AccountMenu key={view.profile.scope} profile={view.account}
            guestScope={view.profile.guest ? view.profile.scope : undefined} onLogout={logout} logoutError={logoutError} />
          : view.phase === "guest" ? <LoginDialog />
            : <AccountButton busy={checkingAccount} onClick={refresh}
              aria-label={checkingAccount ? "계정 확인 중" : "계정 다시 조회"} />}
      </HeaderAccount>
      <main ref={main} className={styles.main}>
        <h1><PixelArt name="trophy" size={32} />유저 랭킹</h1>
        <PixelTabs value={category} onValueChange={value => setQuery({ category: value as RankingCategory, period, page: 1 })}>
          <div className={styles.filters}>
            <PixelTabList aria-label="부문">
              {rankingCategories.map(value => {
                // Radix only fires onValueChange when switching tabs.
                const reload = category === "points" && value === category
                  ? () => setQuery({ category, period, page: 1 }) : undefined;
                return <PixelTab key={value} value={value}
                  onMouseDown={event => { if (event.button === 0 && !event.ctrlKey) reload?.(); }}
                  onKeyDown={event => { if (!event.repeat && (event.key === "Enter" || event.key === " ")) reload?.(); }}>
                  {categories[value]}
                </PixelTab>;
              })}
            </PixelTabList>
            <div role="group" aria-label="기간">
              {rankingPeriods.map(value => (
                <PixelButton key={value} size="sm" aria-pressed={period === value}
                  onClick={() => setQuery({ category, period: value, page: 1 })}>{periods[value]}</PixelButton>
              ))}
            </div>
          </div>
          {rankingCategories.map(value => (
            <PixelTabContent key={value} value={value} className={styles.results}>
              {query.changed && <p className={styles.changed} role="status">집계가 변경되어 첫 페이지부터 다시 조회합니다.</p>}
              {data === undefined && <PixelPanel className={styles.notice} role="status">랭킹 조회 중…</PixelPanel>}
              {data === null && (
                <PixelPanel className={styles.notice}>
                  <p role="alert">랭킹을 불러오지 못했습니다.</p>
                  <PixelButton onClick={() => { activePanel()?.focus(); setQuery({ ...query }); }}>다시 시도</PixelButton>
                </PixelPanel>
              )}
              {data && (
                <div className={styles.layout}>
                  <RankingCard data={data} catalog={catalog} accountError={view.phase === "error"} refresh={refresh}
                    guestScope={view.phase === "ready" && view.profile.guest ? view.profile.scope : undefined}
                    onJump={myPage !== null ? jumpToMine : undefined} />
                  <RankingBoard data={data} catalog={catalog} move={move} />
                </div>
              )}
            </PixelTabContent>
          ))}
        </PixelTabs>
      </main>
    </>
  );
}
