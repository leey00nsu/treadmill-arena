"use client";

import { useState } from "react";
import { betStatusLabel } from "@/entities/betting/rules";
import { formatDailyRound } from "@/shared/daily-round";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel, PixelTab, PixelTabContent, PixelTabList, PixelTabs } from "@/shared/ui/pixel/pixel-ui";
import { ProfileAchievements, useProfileAchievements } from "../achievements/profile-achievements";
import { HeaderAccount } from "../arena-playback/arena-header";
import type { Catalog } from "../collection/appearance";
import { accountCatalog } from "../collection/catalog";
import { Locker } from "../collection/locker";
import { useCollection } from "../collection/use-collection";
import { HistoryPages } from "../point-wallet/history-pages";
import { AccountButton, AccountMenu } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import { ConnectGuest } from "../sign-in/google-dialog";
import { Nickname } from "./nickname";
import { RankingsVisibility } from "./rankings-visibility";
import { useProfile, type Bets, type Ready } from "./use-profile";
import styles from "./profile.module.css";

const time = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short",
});

function points(amount: number, signed = false) {
  return (signed && amount > 0 ? "+" : "") + amount.toLocaleString("ko-KR") + "P";
}

function RecordPanel({ record }: { record: Bets["record"] }) {
  const { hitRate, betWins, betLosses, currentStreak: streak, maxWinStreak } = record;
  return (
    <PixelPanel className={styles.record}>
      <h2><PixelArt name="trophy" />베팅 전적</h2>
      <div className={styles.rate}>
        <span>적중률</span>
        <strong>{hitRate === null ? "기록 없음" : (hitRate * 100).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "%"}</strong>
      </div>
      <div className={styles.bar} aria-hidden="true">
        {hitRate !== null && <span style={{ width: hitRate * 100 + "%" }} />}
      </div>
      <div className={styles.results}><span>{betWins}승</span> <span>{betLosses}패</span></div>
      <dl>
        <div><dt>현재 기록</dt><dd>{streak > 0 ? "+" + streak + "연승" : streak < 0 ? -streak + "연패" : "기록 없음"}</dd></div>
        <div><dt>최다 연승</dt><dd>{hitRate === null ? "기록 없음" : maxWinStreak + "연승"}</dd></div>
      </dl>
    </PixelPanel>
  );
}

function BetRow({ bet, date }: { date: string; bet: Bets["history"][number] }) {
  return (
    <li data-result={bet.status}>
      <div>
        <strong>{formatDailyRound(bet, date)} {bet.name} {bet.finalRank && bet.finalRank + "위"}</strong>
        <span>{betStatusLabel(bet)}</span>
      </div>
      <div>
        <span>베팅 {points(bet.amount)}</span>
        {bet.payout !== null && <span>{bet.status === "REFUNDED" ? "환불" : "지급"} {points(bet.payout)}</span>}
      </div>
      {bet.net !== null && <strong>{points(bet.net, true)}</strong>}
    </li>
  );
}

// Equipment reconciliation belongs to a single verified generation. Keep
// the editable nickname outside this boundary when returning to the tab.
function ProfileLocker({ session, refresh, catalog }: {
  session: Ready; refresh: () => void; catalog: Catalog;
}) {
  const { state, busy, notice, change } = useCollection(session, refresh);
  return state && <Locker profile catalog={catalog} state={state} busy={busy} notice={notice}
    onEquip={item => void change(item ? { action: "equip", itemId: item.id } : { action: "clearTitle" })} />;
}

function Dashboard({ session, refresh, catalog: baseCatalog, achievements, masked, updating }: {
  masked: boolean;
  updating: boolean;
  session: Ready;
  refresh: () => void;
  catalog: Catalog;
  achievements: ReturnType<typeof useProfileAchievements>;
}) {
  // The dashboard survives a same-account check. Carry only the target for a
  // read-back, never the previous switch's write lock or success notice.
  const [pendingVisibility, setPendingVisibility] = useState<boolean>();
  const catalog = accountCatalog(baseCatalog, session.collection);
  // Keep both pages alive while Radix mounts only the selected tab panel.
  const { wallet, bets } = session;
  return (
    <main className={styles.dashboard} inert={updating} aria-busy={updating} data-masked={masked}>
      <PixelPanel className={styles.profile}>
        <h1>내 프로필</h1>
        <Nickname catalog={catalog} equipped={session.collection.equipped}
          profile={session.profile} points={wallet.page.points} signal={session.signal} refresh={refresh} />
        {session.profile.guest ? <>
          <p>GUEST · 자동 닉네임으로 플레이 중이에요. Google로 새 회원이 되면 닉네임을 바꾸고 랭킹에 참여할 수 있어요.</p>
          {!updating && <ConnectGuest scope={session.profile.scope} />}
        </> : <RankingsVisibility key={session.generation} profile={session.profile} signal={session.signal}
          pending={pendingVisibility} setPending={setPendingVisibility} refresh={refresh} />}
      </PixelPanel>
      <RecordPanel record={bets.page.record} />
      <ProfileAchievements {...achievements} />
      <ProfileLocker key={session.generation} catalog={catalog} session={session} refresh={refresh} />
      <PixelPanel className={styles.history}>
        <PixelTabs defaultValue={session.tab} onValueChange={session.selectTab}>
          <PixelTabList aria-label="내역">
            <PixelTab value="wallet">포인트 내역</PixelTab>
            <PixelTab value="bets">베팅 내역</PixelTab>
          </PixelTabList>
          <PixelTabContent value="wallet">
            <div className={styles.toolbar}>
              <h2><PixelIcon name="clock" size={20} />최신순 · 한국 시간</h2>
              <HistoryPages label="포인트 내역" {...wallet.controls} />
            </div>
            {!wallet.page.entries.length && <p>아직 포인트 내역이 없습니다.</p>}
            <ol className={styles.ledger}>
              {wallet.page.entries.map(entry => (
                <li key={entry.id}>
                  <time dateTime={entry.createdAt}>{time.format(new Date(entry.createdAt))}</time>
                  <span>{entry.roundDate && <>{formatDailyRound(entry, wallet.page.date)}<br /></>}{entry.description}</span>
                  <strong data-credit={entry.amount > 0}>{points(entry.amount, true)}</strong>
                  <span>잔액 {points(entry.balanceAfter)}</span>
                </li>
              ))}
            </ol>
          </PixelTabContent>
          <PixelTabContent value="bets">
            <div className={styles.toolbar}>
              <h2><PixelIcon name="flag" size={20} />최근 경기순</h2>
              <HistoryPages label="베팅 내역" {...bets.controls} />
            </div>
            {!bets.page.history.length && <p>아직 베팅 내역이 없습니다.</p>}
            <ol className={styles.bets}>
              {bets.page.history.map(bet => <BetRow key={bet.raceId} date={bets.page.date} bet={bet} />)}
            </ol>
          </PixelTabContent>
        </PixelTabs>
      </PixelPanel>
    </main>
  );
}

export function PlayerProfile({ catalog }: { catalog: Catalog }) {
  const { view, account, retain, refresh, logout, logoutError } = useProfile();
  // The paused dashboard keeps its input DOM and scroll geometry. Its old
  // signal has already been aborted, and it cannot supply a menu or a query.
  const [previous, setPrevious] = useState<Ready>();
  const ready = view.phase === "ready" ? view : undefined;
  const verified = account.phase === "ready" ? account : undefined;
  const keep = retain && view.phase === "loading" && !("revoked" in view) &&
    (!verified || verified.profile.scope === previous?.profile.scope);
  if (previous && !ready && !keep) setPrevious(undefined);
  if (ready && (ready.signal !== previous?.signal || ready.profile !== previous.profile ||
      ready.bets.page !== previous.bets.page || ready.wallet.page !== previous.wallet.page ||
      ready.collection.equipped !== previous.collection.equipped)) setPrevious(ready);
  const dashboard = ready ?? (keep && previous
    ? { ...previous, profile: verified?.profile ?? previous.profile } : undefined);
  const achievements = useProfileAchievements(verified, refresh);

  return (
    <>
      <HeaderAccount>
        {view.phase === "ready" ? (
          <AccountMenu key={view.profile.scope} profile={view.bets.page.profile}
            session={view.profile} points={view.wallet.page.points} onLogout={logout} logoutError={logoutError} />
        ) : view.phase === "guest" ? <LoginDialog defaultOpen /> : (
          <AccountButton busy={view.phase === "loading"} onClick={refresh}
            aria-label={view.phase === "loading" ? "계정 확인 중" : "계정 다시 조회"} />
        )}
      </HeaderAccount>
      {dashboard ? (
        <Dashboard catalog={catalog} key={dashboard.profile.scope} session={dashboard}
          masked={!verified} updating={!ready} refresh={refresh} achievements={achievements} />
      ) : (
        <main className={styles.notice}>
          <PixelPanel>
            <h1>내 프로필</h1>
            {view.phase === "loading" && <p role="status">프로필 확인 중…</p>}
            {view.phase === "guest" && <>
              <p>경기장에 입장하거나 Google로 로그인하면 내 프로필과 전적을 확인할 수 있어요.</p>
              <LoginDialog trigger={<PixelButton variant="default">로그인</PixelButton>} />
            </>}
            {view.phase === "error" && <>
              <p role="alert">프로필과 내역을 불러오지 못했습니다.</p>
              <PixelButton onClick={refresh}>다시 시도</PixelButton>
            </>}
          </PixelPanel>
        </main>
      )}
    </>
  );
}
