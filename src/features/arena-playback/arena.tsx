"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelBadge, PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import type { Elimination } from "@/shared/replay/result";
import type { ArenaView } from "./camera";
import { ArenaEvents } from "./events";
import { BetHistory } from "./betting";
import { useBets, type BetBook } from "./use-bets";
import type { CheerChoice, CheerSelection } from "./cheer-selection";
import type { CheerBoard } from "./cheer-board";
import { Feed, Roster } from "./roster";
import type { ArenaRace, RenderedFrame } from "./scene";
import type { PoolStore } from "./pool";
import type { ArenaPlayback } from "./playback";
import { trackNames } from "../race-preview/contract";
import { ArenaAccount } from "./arena-account";
import { ArenaSettings } from "./arena-settings";
import { ArenaStage } from "./arena-stage";
import { watchArena, type ArenaState } from "./controller";
import { raceStatus, serverTimeAt, type ArenaSync, type MetricsStore } from "./sync";
import styles from "./arena.module.css";

function RaceStatus({ sync }: { sync: ArenaSync }) {
  const { snapshot: race } = sync;
  const [at, setAt] = useState(sync.receivedAt);
  useEffect(() => {
    // Only the text clock needs a timer. Wake on the next displayed second
    // or the exact deadline, even for races that end on a fractional second.
    let timer: number;
    function update() {
      const at = performance.now();
      const now = serverTimeAt(sync, at);
      setAt(at);
      let remaining = 0;
      if (race.status === "BETTING") remaining = Date.parse(race.bettingEndsAt) - now;
      if (race.sequence === 3) remaining = Date.parse(race.raceStartsAt) - now;
      let delay = remaining > 0 ? remaining % 1000 || 1000 : 0;
      if (race.status === "RACING") {
        const start = Date.parse(race.raceStartsAt);
        delay = Math.min(Date.parse(race.raceEndsAt) - now, 1000 - (now - start) % 1000);
      }
      if (delay > 0) timer = window.setTimeout(update, Math.ceil(delay));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [race, sync]);

  return <h2>{raceStatus(race, serverTimeAt(sync, Math.max(sync.receivedAt, at)))}</h2>;
}

type Feedback = ReturnType<typeof usePixelFeedback>;

function Header({ feedback, book }: { feedback: Feedback; book: BetBook }) {
  return (
    <PixelPanel className={styles.header}>
      <h1><PixelArt name="header" label="트레드밀 아레나 경기장" size={216} /></h1>
      <strong><PixelIcon name="flag" />경기장</strong>
      <div className={styles.actions}>
        <ArenaSettings feedback={feedback} />
        <ArenaAccount book={book} />
      </div>
    </PixelPanel>
  );
}

function LiveMetrics({ metrics, raceId }: { metrics: MetricsStore; raceId: string | null }) {
  const counts = useSyncExternalStore(metrics.subscribe, metrics.getSnapshot);
  if (!counts || counts.raceId !== raceId) return null;
  return (
    <div className={styles.metrics}>
      <span><PixelIcon name="eye" size={20} />관전 <b>{counts.viewerCount.toLocaleString("ko-KR")}명</b></span>
      <span><PixelIcon name="users" size={20} />베팅 <b>{counts.participantCount.toLocaleString("ko-KR")}명</b></span>
    </div>
  );
}

function Broadcast({ race, selection, sync, pool, metrics, cheers, playback, events, feedback, reward, book, tab, setTab }: {
  book: BetBook;
  selection: CheerSelection;
  tab: string;
  setTab: (tab: string) => void;
  reward: ReactNode;
  race: ArenaRace;
  sync: ArenaSync;
  playback: ArenaPlayback;
  pool: PoolStore;
  metrics: MetricsStore;
  cheers: CheerBoard;
  events: ArenaEvents;
  feedback: Feedback;
}) {
  const [view, choose] = useState<ArenaView>({ mode: "front" });
  const [hidden, setHidden] = useState(0);
  const [out, setOut] = useState<readonly Elimination[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [overtime, setOvertime] = useState(false);
  const speed = useRef<HTMLElement>(null);
  const ready = status === "ready" && playback.status !== "loading" && playback.status !== "error";

  const current = book.account?.currentRaceId === race.raceId ? book.account.currentBet : null;
  const bet = current?.raceId === race.raceId ? current : null;

  function update({ at, sample }: RenderedFrame) {
    if (!sample) return;
    const mask = sample.poses.reduce((bits, pose, i) => pose.visible ? bits : bits | (1 << i), 0);
    if (hidden !== mask) setHidden(mask);
    if (out.length !== sample.eliminations.length) setOut(sample.eliminations);
    if (sample.overtime !== overtime) setOvertime(sample.overtime);
    if (speed.current) {
      const waiting = race.sequence === 3 && serverTimeAt(sync, at) < Date.parse(race.raceStartsAt);
      const value = waiting ? "0.0" : sample.speed.toFixed(1);
      if (speed.current.textContent !== value) speed.current.textContent = value;
    }
  }

  return (
    <div className={styles.grid}>
      <div className={styles.broadcast}>
        <PixelPanel className={styles.hud}>
          <PixelBadge tone="warning"><PixelIcon name="play" size={18} />LIVE</PixelBadge>
          <strong>ROUND #{race.roundNumber.toLocaleString("ko-KR")}</strong>
          <div className={styles.signal}><RaceStatus sync={sync} /></div>
          <span className={styles.track}><PixelIcon name="flag" />{trackNames[race.track.preset]}</span>
          <span className={styles.speed}><PixelIcon name="speed-fast" />
            {status === "error" ? <b>–</b> : <b ref={speed}>{playback.status === "idle" ? "0.0" : "–"}</b>} m/s
          </span>
          <span>경사 {race.track.startInclineDegrees}°</span>
          <LiveMetrics metrics={metrics} raceId={race.raceId} />
        </PixelPanel>
        <div className={styles.match}>
          {playback.status === "error" ? (
            <PixelPanel className={styles.message}>
              <p role="alert">중계 자료를 불러오거나 확인하지 못했습니다.</p>
              <PixelButton onClick={playback.retry}>중계 자료 다시 받기</PixelButton>
            </PixelPanel>
          ) : (
            <ArenaStage cheers={cheers} betRacerId={bet?.racerId} race={race} playback={playback} sync={sync} events={events}
              reduced={feedback.reduced} sound={feedback.sound} setMotor={feedback.setMotor} stopAudio={feedback.stopAudio}
              onFrame={update} ready={ready} onStatus={setStatus} view={view} choose={choose} hidden={hidden} />
          )}
          <div className={styles.ticker}>
            {ready && overtime && <strong>연장 ×3</strong>}
            {ready ? <Feed race={race} out={out} /> : <span>탈락 피드 대기</span>}
          </div>
        </div>
      </div>
      <Roster selection={selection} pool={pool} bet={bet} book={book} sync={sync} tab={tab} setTab={setTab} reward={reward} race={race}
        view={view} ready={ready} hidden={hidden} out={out} sound={feedback.sound} choose={choose} />
    </div>
  );
}

function Notice({ state, reward }: { state: ArenaState; reward: ReactNode }) {
  return (
    <PixelPanel className={styles.message} role="status">
      <PixelIcon name={state.status === "live" ? "flag" : "square-alert"} size={40} />
      {state.status === "connecting" && <p>현재 경기를 확인하고 있습니다.</p>}
      {state.status === "paused" && <p>화면으로 돌아오면 중계를 다시 연결합니다.</p>}
      {state.status === "offline" && <p>오프라인입니다. 네트워크가 복구되면 다시 연결합니다.</p>}
      {state.status === "retrying" && (
        <>
          <p>중계 연결이 끊겼습니다. {state.delaySeconds}초 후 다시 시도합니다.</p>
          <PixelButton onClick={state.retry}>지금 다시 연결</PixelButton>
        </>
      )}
      {state.status === "live" && (
        <>
          {state.sync.snapshot.status === "CANCELLED" && <strong>제{state.sync.snapshot.roundNumber}라운드</strong>}
          <RaceStatus sync={state.sync} />
          <LiveMetrics metrics={state.metrics} raceId={state.sync.snapshot.raceId} />
          {state.sync.snapshot.status === "CANCELLED" && <p>전액 환불 대상입니다. 다음 경기 편성을 기다려 주세요.</p>}
        </>
      )}
      {reward}
    </PixelPanel>
  );
}

export function Arena({ reward }: { reward: ReactNode }) {
  const [state, setState] = useState<ArenaState>({ status: "connecting" });
  const [events] = useState(() => new ArenaEvents());
  const feedback = usePixelFeedback();
  const [tab, setTab] = useState("entries");
  // 탭을 숨기면 Broadcast가 해제되므로 직접 선택과 재선택 대기는 중계 밖에 둔다.
  const selection = useState<CheerChoice | null>(null);
  const book = useBets(state.status === "live" ? state.sync : null);
  const { crowd, stopCrowd } = feedback;
  useEffect(() => watchArena(setState, crowd, stopCrowd), [crowd, stopCrowd]);
  const race = state.status === "live" ? state.sync.snapshot : null;
  return (
    <main className={`${theme.theme} ${styles.arena}`} data-reduced={feedback.reduced}>
      <div className={styles.board}>
        <Header feedback={feedback} book={book} />
        {state.status === "live" && race && race.status !== "WAITING" && race.status !== "CANCELLED" ? (
          <Broadcast key={race.roundNumber} selection={selection} race={race} sync={state.sync} playback={state.playback} pool={state.pool}
            metrics={state.metrics} cheers={state.cheers} events={events} feedback={feedback} reward={reward} book={book} tab={tab} setTab={setTab} />
        ) : (
          <>
            <Notice state={state} reward={reward} />
            {state.status === "live" && (
              <PixelPanel className={styles.waitHistory}><BetHistory book={book} /></PixelPanel>
            )}
          </>
        )}
      </div>
    </main>
  );
}
