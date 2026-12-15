"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelBadge, PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import type { Elimination } from "@/shared/replay/result";
import type { ArenaView } from "./camera";
import { GoldenLayer } from "./golden-layer";
import { GoldenBoard } from "./golden-board";
import { ArenaAudio } from "./arena-audio";
import { ArenaEvents } from "./events";
import { useBets, type BetBook } from "./use-bets";
import type { CheerChoice, CheerSelection } from "./cheer-selection";
import { DEFAULT_MARQUEE, type MarqueeBoard } from "./marquee-board";
import type { CheerBoard } from "./cheer-board";
import { ArenaPanels, Feed, Roster, useArenaTabs } from "./roster";
import type { ArenaRace, RenderedFrame } from "./scene";
import type { SeatedAudience } from "./seating";
import type { PoolStore } from "./pool";
import type { ArenaPlayback } from "./playback";
import { WalletDialog } from "../point-wallet/wallet-dialog";
import { trackNames } from "../race-preview/contract";
import { ArenaAccount } from "./arena-account";
import { ArenaHeader } from "./arena-header";
import { ArenaStage } from "./arena-stage";
import { createViewReporter } from "./view-reporter";
import { watchArena, type ArenaState } from "./controller";
import { DrainNotice, UpdateNotice } from "./update-notice";
import { RaceStatus } from "./race-status";
import { serverTimeAt, type ArenaSync, type MetricsStore } from "./sync";
import styles from "./arena.module.css";

type Feedback = ReturnType<typeof usePixelFeedback>;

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

function Broadcast({ frozen, audience, race, selection, sync, pool, metrics, cheers, marquee, playback, events, audio, feedback, reward, book, tabs }: {
  frozen: boolean;
  audience: SeatedAudience;
  book: BetBook;
  selection: CheerSelection;
  tabs: ReturnType<typeof useArenaTabs>;
  reward: ReactNode;
  race: ArenaRace;
  sync: ArenaSync;
  playback: ArenaPlayback;
  pool: PoolStore;
  metrics: MetricsStore;
  cheers: CheerBoard;
  marquee: MarqueeBoard;
  events: ArenaEvents;
  audio: ArenaAudio;
  feedback: Feedback;
}) {
  const [view, choose] = useState<ArenaView>({ mode: "front" });
  const [hidden, setHidden] = useState(0);
  const [out, setOut] = useState<readonly Elimination[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [overtime, setOvertime] = useState(false);
  const speed = useRef<HTMLElement>(null);
  const fallbackSign = !frozen && <StandbyMarquee board={marquee} sync={sync} sound={feedback.sound} />;
  const ready = status === "ready" && playback.status !== "loading" && playback.status !== "error";

  const current = !frozen && book.account?.currentRaceId === race.raceId ? book.account.currentBet : null;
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
    <>
      <div className={styles.broadcast}>
        <PixelPanel className={styles.hud}>
          {frozen ? <PixelBadge tone="info">대기</PixelBadge>
            : <PixelBadge tone="warning"><PixelIcon name="play" size={18} />LIVE</PixelBadge>}
          <strong>ROUND #{race.roundNumber.toLocaleString("ko-KR")}</strong>
          <div className={styles.signal}>
            {frozen && race.status !== "RESULT" ? "중계 대기" : <RaceStatus sync={sync} />}
          </div>
          <span className={styles.track}><PixelIcon name="flag" />{trackNames[race.track.preset]}</span>
          <span className={styles.speed}><PixelIcon name="speed-fast" />
            {status === "error" ? <b>–</b> : <b ref={speed}>{playback.status === "idle" ? "0.0" : "–"}</b>} m/s
          </span>
          <span>경사 {race.track.startInclineDegrees}°</span>
          {!frozen && <LiveMetrics metrics={metrics} raceId={race.raceId} />}
        </PixelPanel>
        <div className={styles.match}>
          {playback.status === "error" ? (
            <div className={styles.picture}>
              <PixelPanel className={styles.message}>
                {fallbackSign}
                <p role="alert">중계 자료를 불러오거나 확인하지 못했습니다.</p>
                {!frozen && <PixelButton onClick={playback.retry}>중계 자료 다시 받기</PixelButton>}
              </PixelPanel>
              {!frozen && <GoldenLayer board={book.golden.board} audio={audio} reduced={feedback.reduced} fallback />}
            </div>
          ) : (
            <ArenaStage frozen={frozen} fallbackSign={fallbackSign} marquee={marquee} golden={book.golden.board} audience={audience} cheers={cheers} betRacerId={bet?.racerId} race={race} playback={playback} sync={sync} events={events} audio={audio}
              reduced={feedback.reduced} sound={feedback.sound} setMotor={feedback.setMotor} stopEffects={feedback.stopEffects}
              onFrame={update} ready={ready} onStatus={setStatus} view={view} choose={choose} hidden={hidden} />
          )}
          <div className={styles.ticker}>
            {ready && overtime && <strong>연장 ×3</strong>}
            {ready ? <Feed race={race} out={out} /> : <span>탈락 피드 대기</span>}
          </div>
        </div>
      </div>
      {frozen ? <PixelPanel className={styles.lineup}>
        <h2>{race.status === "RESULT" ? "최종 순위" : "출전 레이서"}</h2>
        {race.status === "RESULT"
          ? <ol aria-label="최종 순위">{race.rankings.map(({ rank, racerId }) =>
              <li key={racerId}>{rank === 1 ? "우승 · " : rank + "위 · "}{race.entries.find(e => e.racerId === racerId)?.name}</li>)}</ol>
          : <ul>{race.entries.map(entry => <li key={entry.racerId}>{entry.name}</li>)}</ul>}
      </PixelPanel> : <Roster audience={audience} selection={selection} pool={pool} bet={bet} book={book} sync={sync} tabs={tabs} reward={reward} race={race}
        view={view} ready={ready} hidden={hidden} out={out} sound={feedback.sound} choose={choose} />}
    </>
  );
}

// The stadium canvas is absent between races. Keep the same SSE clock and ad.
function StandbyMarquee({ board, sync, sound }: { board: MarqueeBoard; sync: ArenaSync; sound: Feedback["sound"] }) {
  const [ad, setAd] = useState<ReturnType<MarqueeBoard["current"]>>(null);
  useEffect(() => {
    function sample() {
      const at = performance.now();
      setAd(board.current(serverTimeAt(sync, at), at));
    }
    const first = requestAnimationFrame(sample);
    const timer = window.setInterval(sample, 100);
    return () => {
      cancelAnimationFrame(first);
      window.clearInterval(timer);
    };
  }, [board, sync]);
  useLayoutEffect(() => {
    if (!ad) return;
    const at = performance.now();
    if (ad === board.current(serverTimeAt(sync, at), at) && board.consumeStart(ad, !document.hidden)) {
      sound("marquee-c2");
    }
  }, [ad, board, sync, sound]);
  return (
    <div className={styles.standbyMarquee}>
      {ad && <strong>{ad.title && `[${ad.title}] `}{ad.nickname}</strong>}
      <b dir="auto">{ad?.message ?? DEFAULT_MARQUEE}</b>
    </div>
  );
}

function Notice({ state, reward, sound }: { state: ArenaState; reward: ReactNode; sound: Feedback["sound"] }) {
  const held = state.status !== "live" ? state.frame?.sync : undefined;
  return (
    <PixelPanel className={styles.message} role="status">
      {held?.snapshot.status === "CANCELLED" && <>
        <strong>제{held.snapshot.roundNumber}라운드</strong>
        <RaceStatus sync={held} />
        <p>전액 환불 대상입니다. 다음 경기 편성을 기다려 주세요.</p>
      </>}
      {state.status === "updating" ? <UpdateNotice state={state} />
        : <PixelIcon name={state.status === "live" ? "flag" : "square-alert"} size={40} />}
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
          <StandbyMarquee board={state.marquee} sync={state.sync} sound={sound} />
          {state.sync.snapshot.status === "CANCELLED" && <strong>제{state.sync.snapshot.roundNumber}라운드</strong>}
          <RaceStatus sync={state.sync} />
          <LiveMetrics metrics={state.metrics} raceId={state.sync.snapshot.raceId} />
          {state.sync.snapshot.status === "CANCELLED" && <p>전액 환불 대상입니다. 다음 경기 편성을 기다려 주세요.</p>}
        </>
      )}
      {state.status === "live" && reward}
    </PixelPanel>
  );
}

export function Arena({ login, reward, version }: { version?: string; login: ReactNode; reward: ReactNode }) {
  const [state, setState] = useState<ArenaState>({ status: "connecting" });
  const [events] = useState(() => new ArenaEvents());
  const [audio] = useState(() => new ArenaAudio());
  const feedback = usePixelFeedback();
  const tabs = useArenaTabs(feedback.sound);
  // 임시 단절 중에도 같은 계정의 직접 선택과 재선택 대기를 유지한다.
  const selection = useState<CheerChoice | null>(null);
  const [golden] = useState(() => new GoldenBoard());
  const [, select] = selection;
  useEffect(() => {
    function reset() { select(null); }
    window.addEventListener("arena-session-changed", reset);
    return () => window.removeEventListener("arena-session-changed", reset);
  }, [select]);
  const live = state.status === "live";
  const frame = live ? state : state.frame;
  const resultVisible = frame?.resultVisible;
  useEffect(() => {
    if (!resultVisible) return;
    const handle = requestAnimationFrame(resultVisible);
    return () => cancelAnimationFrame(handle);
  }, [resultVisible]);
  const sync = live ? state.sync : null;
  const book = useBets(sync, golden, !live && (!!frame || state.status === "updating"));
  const { crowd, stopCrowd, retainCrowd } = feedback;
  useEffect(() => watchArena(setState, crowd, stopCrowd, retainCrowd, golden, version), [crowd, stopCrowd, retainCrowd, golden, version]);
  const race = frame?.sync.snapshot;
  const { stopAudio } = feedback;
  useLayoutEffect(() => {
    if (!live) stopAudio();
  }, [live, stopAudio]);
  // Keep a successful view across Broadcast unmounts on hide and reconnect.
  const [reportView] = useState(() => createViewReporter());
  const scope = book.account?.scope;
  const audience = state.status === "live" ? state.audience : null;
  useLayoutEffect(() => {
    if (sync && audience && scope) {
      return reportView(scope, sync.snapshot, audience, () => serverTimeAt(sync, performance.now()));
    }
  }, [reportView, scope, sync, audience]);
  const { getMixer, audioStatus, arenaSound } = feedback;
  useLayoutEffect(() => {
    if (!sync || document.hidden || audioStatus !== "on" || arenaSound?.muted) return audio.pause();
    audio.sync(getMixer(), sync.snapshot, serverTimeAt(sync, performance.now()));
  }, [audio, sync, getMixer, audioStatus, arenaSound]);
  useLayoutEffect(() => {
    function visibility() {
      if (document.hidden) audio.pause();
    }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", audio.pause);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", audio.pause);
      audio.pause();
    };
  }, [audio]);
  const preview = book.golden.state.pending && book.account && book.golden.state.scope === book.account.scope
    ? { scope: book.account.scope, points: book.account.points } : undefined;
  const playing = !!race && race.status !== "WAITING" && race.status !== "CANCELLED";
  const content = (
    <main className={`${theme.theme} ${styles.arena}`} data-reduced={feedback.reduced}>
      <div className={styles.board}>
        <ArenaHeader page="경기장" feedback={feedback}>{live && <ArenaAccount book={book} />}</ArenaHeader>
        {live && race?.runtime?.phase === "DRAINING" && <DrainNotice race={race} />}
        {!live && playing && <div role="status">
          {state.status === "updating" ? <UpdateNotice state={state} /> : <Notice state={state} reward={null} sound={feedback.sound} />}
        </div>}
        <ArenaPanels tabs={tabs} book={book} playing={playing} live={live}>
          {frame && playing ? (
            <Broadcast frozen={!live} audience={frame.audience} key={race.roundNumber} selection={selection} race={race} sync={frame.sync}
              playback={frame.playback} pool={frame.pool} metrics={frame.metrics} marquee={frame.marquee} cheers={frame.cheers}
              events={events} audio={audio} feedback={feedback} reward={reward} book={book} tabs={tabs} />
          ) : <Notice state={state} reward={reward} sound={feedback.sound} />}
        </ArenaPanels>
      </div>
    </main>
  );
  return <WalletDialog login={login} preview={preview} suspended={!live}>{content}</WalletDialog>;
}
