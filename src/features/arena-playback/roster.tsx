import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { RacerThumbnail } from "@/entities/racer/thumbnail";
import { overtimeRate } from "@/shared/replay/track";
import { viewingSecondsAtTick } from "@/shared/replay/timing";
import type { Elimination } from "@/shared/replay/result";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import {
  PixelBadge, PixelPanel, PixelRacerCard, PixelTab, PixelTabContent, PixelTabList, PixelTabs,
} from "@/shared/ui/pixel/pixel-ui";
import { MarqueeShop } from "../live-marquee/marquee-shop";
import type { SeatedAudience } from "./seating";
import type { CheerSelection } from "./cheer-selection";
import { CheerControls } from "./cheers";
import { BetHistory, Betting, useBettingOpen } from "./betting";
import type { Bet, BetBook } from "./use-bets";
import type { PoolStore } from "./pool";
import type { ArenaSync } from "./sync";
import type { ArenaRace } from "./scene";
import type { ArenaView } from "./camera";
import styles from "./arena.module.css";

const COMPACT_ARENA = "(max-width: 760px), (max-height: 510px)";

function watchLayout(change: () => void) {
  const media = window.matchMedia(COMPACT_ARENA);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

export function useArenaTabs(sound: (cue: "click") => void) {
  const compact = useSyncExternalStore(watchLayout, () => window.matchMedia(COMPACT_ARENA).matches, () => false);
  const roster = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState("entries");
  const [bottom, setBottom] = useState("cheer");
  const [mobile, setMobile] = useState("entries");
  function select(value: string, waiting = false) {
    sound("click");
    if (value === "cheer" || value === "marquee") {
      setBottom(value);
      // Keep the active tab and its controls below the sticky broadcast.
      if (compact) requestAnimationFrame(() => roster.current?.scrollIntoView({ block: "start" }));
    } else {
      setSide(value);
      if (waiting) setBottom("cheer");
    }
    setMobile(value);
  }
  return { compact, roster, side, value: compact ? mobile : bottom, select };
}

type ArenaTabs = ReturnType<typeof useArenaTabs>;

function RosterTabs({ tabs, children }: { tabs: ArenaTabs; children: ReactNode }) {
  if (tabs.compact) return children;
  return <PixelTabs className={styles.sections} value={tabs.side} onValueChange={tabs.select}>
    {children}
  </PixelTabs>;
}

// Keep checkout and its pending request mounted between races.
export function ArenaPanels({ tabs, book, playing, live, children }: {
  tabs: ArenaTabs;
  book: BetBook;
  playing: boolean;
  live: boolean;
  children: ReactNode;
}) {
  const value = playing || tabs.value === "marquee" ? tabs.value : "history";
  const advertising = live && value === "marquee";
  return (
    <PixelTabs className={styles.grid} value={value}
      onValueChange={next => tabs.select(next, !playing)}>
      {children}
      {live && !playing && <>
        <PixelTabList className={styles.bottomTabs} aria-label="경기 정보">
          <PixelTab value="history">내역</PixelTab>
          <PixelTab value="marquee">전광판 광고</PixelTab>
        </PixelTabList>
        <PixelTabContent value="history" className={styles.bottom}>
          <PixelPanel className={styles.waitHistory}><BetHistory book={book} /></PixelPanel>
        </PixelTabContent>
      </>}
      <PixelTabContent forceMount value="marquee" className={styles.bottom} hidden={!advertising}>
        <MarqueeShop location="arena" visible={advertising} loading={book.phase === "loading"}
          owner={book.phase === "guest" ? null : book.account?.scope}
          refresh={book.refresh} onBalanceChange={book.refresh} />
      </PixelTabContent>
    </PixelTabs>
  );
}

type BoardProps = {
  race: ArenaRace;
  out: readonly Elimination[];
};

export function Feed({ race, out }: BoardProps) {
  return (
    <div className={styles.feed} aria-label="탈락 피드" role="log">
      <strong>KO!</strong>
      {out.length === 0 ? <span>탈락 없음</span> : (
        <ol className={pixel.scroll} tabIndex={0} aria-label="탈락 기록">
          {out.slice().reverse().map(({ racerId, tick }) => (
            <li key={racerId}>{race.entries.find(e => e.racerId === racerId)?.name}
              <time>{viewingSecondsAtTick(tick, overtimeRate(race.track)).toFixed(2)}초</time>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function Roster({ audience, pool, selection, race, out, view, hidden, ready, choose, sound, reward, book, bet, sync, tabs }: BoardProps & {
  audience: SeatedAudience;
  pool: PoolStore;
  selection: CheerSelection;
  book: BetBook;
  bet: Bet | null;
  sync: ArenaSync;
  tabs: ArenaTabs;
  reward: ReactNode;
  view: ArenaView;
  hidden: number;
  ready: boolean;
  choose: (view: ArenaView) => void;
  sound: (cue: "click" | "select") => void;
}) {
  const { compact, value, roster } = tabs;
  const snapshot = useSyncExternalStore(pool.subscribe, pool.getSnapshot);
  const bets = snapshot?.raceId === race.raceId ? snapshot : null;
  const open = useBettingOpen(race, sync);
  const scope = book.account?.scope;
  const [pick, setPick] = useState<{ id: string; scope?: string } | null>(null);
  if (pick && (!open || pick.scope !== scope)) setPick(null);
  const blocked = book.submission?.status === "sending" || book.submission?.status === "unknown";
  const target = race.entries.find(entry => entry.racerId === (bet?.racerId ?? pick?.id));
  const observed = race.entries.find(entry => entry.racerId === pick?.id) ?? target;
  const amounts = useRef<HTMLDivElement>(null);
  const result = "rankings" in race;
  const allOut = "resultReason" in race;
  const entries = result
    ? race.rankings.map(row => race.entries.find(entry => entry.racerId === row.racerId)!)
    : race.entries;

  return <>
    <RosterTabs tabs={tabs}>
      <div ref={roster} className={styles.roster}>
        <PixelTabList className={styles.tabs} aria-label="경기 정보">
          <PixelTab value="entries">베팅</PixelTab>
          {compact && <>
            <PixelTab value="cheer">응원</PixelTab>
            <PixelTab className={styles.marqueeTab} value="marquee">전광판 광고</PixelTab>
          </>}
          <PixelTab value="history">내역</PixelTab>
        </PixelTabList>
        <PixelTabContent value="entries" className={`${styles.content} ${pixel.scroll}`}>
          <PixelPanel className={styles.lineup}>
            <div className={styles.lineupHead}>
              <h2>
                {result ? <><PixelArt name="trophy" />최종 순위</> : <><PixelIcon name="flag" size={18} />출전 레이서</>}
              </h2>
              {reward}
              <div className={styles.pool}>
                <span>이번 경기 총 베팅액 <strong>{bets ? bets.total.toLocaleString("ko-KR") + "P" : "집계 대기"}</strong></span>
                {!!bets?.highest && <span><PixelArt name="crown" size={16} />최다 베팅</span>}
              </div>
            </div>
            {!open && <p>
              {result ? "우승 · " + entries[0].name : allOut ? "전원 탈락 · 경기 무효" :
                ready ? "카드를 눌러 추적하세요" : "레이서 추적 대기"}
              {result || allOut ? <PixelBadge tone="action">확정</PixelBadge> :
                <PixelBadge tone="info">{ready ? "생존 " + (entries.length - out.length) + " / " : ""}{entries.length}종</PixelBadge>}
            </p>}
            <ol className={`${styles.cards} ${pixel.scroll}`} tabIndex={0} aria-label="레이서 명단">
              {entries.map(({ name, racerId, thumbnailUrl, laneIndex }, i) => {
                const selected = ready && (view.mode === "follow" || view.mode === "winner") && view.lane === laneIndex;
                const mine = bet?.racerId === racerId;
                const marker = mine ? "내 베팅" : open && target?.racerId === racerId ? "선택" : null;
                const eliminated = ready && out.some(e => e.racerId === racerId);
                const champion = result && i === 0;
                const amount = bets?.amounts.get(racerId);
                const share = amount && bets ? amount * 100 / bets.total : 0;
                const percent = Math.round(share * 10) / 10 + "%";
                const top = !!amount && amount === bets?.highest;
                return (
                  <li key={racerId} data-out={!result && eliminated} data-winner={champion} data-top={top}>
                    <PixelRacerCard name={name} className={styles.card}
                      selected={selected} disabled={!open && (!ready || !!(hidden & (1 << laneIndex)))}
                      aria-label={[
                        result ? (i + 1) + "위" : "", name, marker,
                        eliminated ? "탈락" : selected ? "추적 중" : "",
                        top && "최다 베팅", amount !== undefined && `${amount}P ${percent}`,
                        open && !bet && !blocked ? "베팅 대상 선택" : "관찰",
                      ].filter(Boolean).join(" ")}
                      onClick={event => {
                        sound(selected ? "click" : "select");
                        if (ready) choose(!open && selected ? { mode: "front" } : { mode: "follow", lane: laneIndex });
                        if (!open || blocked) return;
                        setPick({ id: racerId, scope });
                        if (event.detail && window.matchMedia("(max-width: 760px)").matches) {
                          requestAnimationFrame(() => amounts.current?.scrollIntoView({ block: "nearest" }));
                        }
                      }}
                      art={<RacerThumbnail id={racerId} src={thumbnailUrl} size={80} className={styles.art} />}>
                      <span className={styles.lane}>
                        {top && <PixelArt name="crown" size={16} />}
                        <b>{result ? i + 1 + "위" : eliminated ? "KO" : String(laneIndex + 1).padStart(2, "0")}</b>
                      </span>
                      {marker && <em data-confirmed={mine}>{marker}</em>}
                      {amount !== undefined && (
                        <span className={styles.distribution}>
                          <span data-long={amount >= 1_000_000}>{amount}P</span>
                          <span><i><i style={{ width: share + "%" }} /></i>{percent}</span>
                        </span>
                      )}
                    </PixelRacerCard>
                  </li>
                );
              })}
            </ol>
            <Betting key={JSON.stringify([scope, target?.racerId, bet?.amount])}
              book={book} race={race} sync={sync} open={open} blocked={blocked}
              bet={bet} target={target} observed={observed} amounts={amounts} />
          </PixelPanel>
        </PixelTabContent>
        <PixelTabContent value="history" className={`${styles.content} ${pixel.scroll}`}>
          <PixelPanel className={styles.history}>
            <BetHistory book={book} />
            <h2><PixelIcon name="clock" />이번 경기 탈락 내역</h2>
            {!ready && <p>탈락 피드 대기</p>}
            {ready && !out.length && <p>탈락 없음</p>}
            {ready && out.map(({ racerId, tick }) => (
              <div key={racerId}>{race.entries.find(e => e.racerId === racerId)?.name}
                <time>{viewingSecondsAtTick(tick, overtimeRate(race.track)).toFixed(2)}초</time>
              </div>
            ))}
          </PixelPanel>
        </PixelTabContent>
      </div>
    </RosterTabs>
    {!compact && <PixelTabList className={styles.bottomTabs} aria-label="경기장 참여">
      <PixelTab value="cheer">응원</PixelTab>
      <PixelTab value="marquee">전광판 광고</PixelTab>
    </PixelTabList>}
    <PixelTabContent forceMount value="cheer" className={styles.bottom} hidden={value !== "cheer"}>
      <CheerControls audience={audience} selection={selection} bet={bet} race={race} book={book} sync={sync} />
    </PixelTabContent>
  </>;
}
