"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelBadge, PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import type { Elimination } from "@/shared/replay/result";
import type { ArenaView } from "./camera";
import { GoldenBoard } from "./golden-board";
import { ArenaAudio } from "./arena-audio";
import { ArenaEvents } from "./events";
import { useBets, type BetBook } from "./use-bets";
import type { CheerChoice, CheerSelection } from "./cheer-selection";
import { DEFAULT_MARQUEE, type MarqueeBoard } from "./marquee-board";
import type { CheerBoard } from "./cheer-board";
import { ArenaPanels, Feed, PendingRoster, Roster, WaitingRoster, useArenaTabs } from "./roster";
import type { ArenaRace, RenderedFrame } from "./scene";
import { roundView, type SeatedAudience } from "./seating";
import type { PoolStore } from "./pool";
import type { ArenaPlayback } from "./playback";
import { WalletDialog } from "../point-wallet/wallet-dialog";
import { TrackHelp } from "./track-help";
import { ArenaAccount } from "./arena-account";
import { HeaderAccount } from "./arena-header";
import { useRacerCache, type RacerCacheRef } from "./use-racer-cache";
import { ArenaStage } from "./arena-stage";
import { createViewReporter, viewSender } from "./view-reporter";
import { watchArena, type ArenaState } from "./controller";
import { UpdateNotice } from "./update-notice";
import { RaceStatus } from "./race-status";
import { serverTimeAt, type ArenaSync, type MetricsStore } from "./sync";
import styles from "./arena.module.css";

type Connection = Exclude<ArenaState, { status: "live" }>;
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

function Broadcast({ cache, connection, audience, race, selection, sync, pool, metrics, cheers, marquee, playback, events, audio, feedback, reward, book, tabs }: {
  cache: RacerCacheRef;
  connection: Connection | null;
  audience: SeatedAudience;
  book: BetBook;
  selection: CheerSelection;
  tabs: ReturnType<typeof useArenaTabs>;
  reward: ReactNode;
  race: ArenaRace | null;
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
  const [round, setRound] = useState(race?.raceId);
  if (round !== race?.raceId) {
    setRound(race?.raceId);
    choose(roundView(view));
    setHidden(0);
    setOut([]);
    setOvertime(false);
    setStatus("loading");
  }
  const speed = useRef<HTMLElement>(null);
  const frozen = connection !== null;
  const fallbackSign = !frozen && <StandbyMarquee board={marquee} sync={sync} sound={feedback.sound} />;
  const ready = status === "ready" && playback.status !== "error";

  const current = race && !frozen && book.account?.currentRaceId === race.raceId ? book.account.currentBet : null;
  const bet = race && current?.raceId === race.raceId ? current : null;

  const refund = bet && book.account ? {
    scope: book.account.scope, streak: book.account.record.currentStreak,
    amount: bet.status === "REFUNDED" && bet.resultReason === "ALL_OUT" && bet.settledAt &&
      bet.payout === bet.amount && bet.net === 0 ? bet.payout : null,
  } : undefined;

  function update({ at, sample }: RenderedFrame) {
    if (!race || !sample) return;
    const mask = sample.poses.reduce((bits, pose, i) => pose.visible ? bits : bits | (1 << i), 0);
    if (hidden !== mask) setHidden(mask);
    if (out.length !== sample.eliminations.length) setOut(sample.eliminations);
    const inOvertime = sample.overtime && !sample.ended;
    if (inOvertime !== overtime) setOvertime(inOvertime);
    if (speed.current) {
      const waiting = race.sequence === 3 && serverTimeAt(sync, at) < Date.parse(race.raceStartsAt);
      const value = waiting ? "0.0" : sample.speed.toFixed(1);
      if (speed.current.textContent !== value) speed.current.textContent = value;
    }
  }

  return (
    <>
      <div className={styles.broadcast}>
        {race ? <PixelPanel className={styles.hud}>
          {frozen ? <PixelBadge tone="info">대기</PixelBadge>
            : <PixelBadge tone="warning"><PixelIcon name="play" size={18} />LIVE</PixelBadge>}
          <strong>ROUND #{race.dailyRoundNumber.toLocaleString("ko-KR")}</strong>
          <div className={styles.signal}>
            {frozen && race.status !== "RESULT" ? "중계 대기" : <RaceStatus sync={sync} />}
          </div>
          <TrackHelp key={race.raceId} track={race.track} />
          <span className={styles.speed}><PixelIcon name="speed-fast" />
            {status === "error" ? <b>–</b> : <b key={race.raceId} ref={speed}>{ready && playback.status === "idle" ? "0.0" : "–"}</b>} m/s
          </span>
          <span>경사 {race.track.startInclineDegrees}°</span>
          {!frozen && <LiveMetrics metrics={metrics} raceId={race.raceId} />}
        </PixelPanel> : <PixelPanel className={styles.hud} role="status">
          {sync.snapshot.status === "CANCELLED" && <strong>제{sync.snapshot.dailyRoundNumber}라운드</strong>}
          <RaceStatus sync={sync} />
          {!frozen && <LiveMetrics metrics={metrics} raceId={sync.snapshot.raceId} />}
        </PixelPanel>}
        <div className={styles.match}>
          <ArenaStage cache={cache} connection={connection && <Notice state={connection} />} fallbackSign={fallbackSign} marquee={marquee} golden={book.golden.board}
            audience={audience} cheers={cheers} betRacerId={bet?.racerId} refund={refund} race={race} playback={playback} sync={sync} events={events} audio={audio}
            reduced={feedback.reduced} sound={feedback.sound} setMotor={feedback.setMotor} stopEffects={feedback.stopEffects}
            onFrame={update} ready={ready} onStatus={setStatus} view={view} choose={choose} hidden={hidden} />
          <div className={styles.ticker}>
            {race && ready && overtime && "timing" in race && <strong>연장 ×{race.timing.overtimePlaybackRate}</strong>}
            {race && ready ? <Feed race={race} out={out} /> : <span>탈락 피드 대기</span>}
          </div>
        </div>
      </div>
      {connection ? <PendingRoster tabs={tabs} busy={connection.status === "connecting"} race={race} /> : !race ? (
        <WaitingRoster tabs={tabs} book={book}>
          {sync.snapshot.status === "CANCELLED" && <p>전액 환불 대상입니다. 다음 경기 편성을 기다려 주세요.</p>}
          {reward}
        </WaitingRoster>
      ) : <Roster key={race.raceId} audience={audience} selection={selection} pool={pool} bet={bet} book={book} sync={sync} tabs={tabs} reward={reward} race={race}
        view={view} ready={ready} hidden={hidden} out={out} choose={choose} />}
    </>
  );
}

// Keep the same SSE clock and ad when no 3D frame is available.
function StandbyMarquee({ board, sync, sound }: { board: MarqueeBoard; sync: ArenaSync; sound: Feedback["sound"] }) {
  const [ad, setAd] = useState<ReturnType<MarqueeBoard["current"]>>(null);
  useEffect(() => {
    function sample() {
      const at = performance.now();
      setAd(board.current(serverTimeAt(sync, at), at, sync.snapshot.clock));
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
    if (ad === board.current(serverTimeAt(sync, at), at, sync.snapshot.clock) && board.consumeStart(ad, !document.hidden)) {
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

function Notice({ state }: { state: Connection }) {
  return (
    <div className={styles.message} role="status">
      {state.status === "updating" && <UpdateNotice state={state} />}
      {state.status === "connecting" && <>
        <i className={styles.spinner} aria-hidden="true" />
        <p>{state.frame ? "중계를 다시 연결하고 있습니다." : "현재 경기를 확인하고 있습니다."}</p>
      </>}
      {state.status === "paused" && <p>화면으로 돌아오면 중계를 다시 연결합니다.</p>}
      {state.status === "offline" && <p>오프라인입니다. 네트워크가 복구되면 다시 연결합니다.</p>}
      {state.status === "retrying" && (
        <>
          <p>중계 연결이 끊겼습니다. {state.delaySeconds}초 후 다시 시도합니다.</p>
          <PixelButton onClick={state.retry}>지금 다시 연결</PixelButton>
        </>
      )}
    </div>
  );
}

function Opening({ state, tabs }: { state: Connection; tabs: ReturnType<typeof useArenaTabs> }) {
  const busy = state.status === "connecting";
  return <>
    <div className={styles.broadcast}>
      <PixelPanel className={styles.hud} aria-busy={busy}>
        <strong>경기 중계</strong>
        {busy ? <i className={styles.spinner} aria-hidden="true" /> : <PixelIcon name="clock" />}
      </PixelPanel>
      <div className={styles.match}>
        <PixelPanel className={styles.stage}>
          <div className={styles.picture}>
            <div className={styles.viewport}>
              <div className={styles.notice}><Notice state={state} /></div>
            </div>
          </div>
          <div className={styles.cameras} aria-busy={busy}><PixelIcon name="eye" />시점</div>
        </PixelPanel>
        <div className={styles.ticker} aria-busy={busy}>탈락 피드</div>
      </div>
    </div>
    <PendingRoster tabs={tabs} busy={busy} />
  </>;
}

export function Arena({ login, reward, version }: { version?: string; login: ReactNode; reward: ReactNode }) {
  const cache = useRacerCache();
  const [state, setState] = useState<ArenaState>({ status: "connecting" });
  const [events] = useState(() => new ArenaEvents());
  const [audio] = useState(() => new ArenaAudio());
  const feedback = usePixelFeedback();
  const tabs = useArenaTabs();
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
  const { enterArena, stopArena } = feedback;
  useLayoutEffect(enterArena, [enterArena]);
  useLayoutEffect(() => {
    if (!live) stopArena();
  }, [live, stopArena]);
  // Keep a successful view across hide and reconnect.
  const client = useQueryClient();
  const [reportView] = useState(() => createViewReporter(viewSender(client)));
  const scope = book.account?.scope;
  const audience = state.status === "live" ? state.audience : null;
  useLayoutEffect(() => {
    if (sync && audience && scope) {
      return reportView(scope, sync.snapshot, audience, () => serverTimeAt(sync, performance.now()));
    }
  }, [reportView, scope, sync, audience]);
  const { getMixer, audioStatus, arenaSound } = feedback;
  useLayoutEffect(() => {
    if (!sync || document.hidden || audioStatus !== "on" || arenaSound.muted) return audio.pause();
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
    <main data-motion={feedback.motionReady && !feedback.reduced}>
      <h1 className="sr-only">트레드밀 아레나 경기장</h1>
      <HeaderAccount><ArenaAccount book={book} status={state.status} /></HeaderAccount>
      <ArenaPanels tabs={tabs} book={book} playing={playing} live={live}>
        {frame ? (
          <Broadcast cache={cache} connection={live ? null : state} audience={frame.audience} selection={selection} race={playing ? race : null} sync={frame.sync}
            playback={frame.playback} pool={frame.pool} metrics={frame.metrics} marquee={frame.marquee} cheers={frame.cheers}
            events={events} audio={audio} feedback={feedback} reward={reward} book={book} tabs={tabs} />
        ) : !live && <Opening state={state} tabs={tabs} />}
      </ArenaPanels>
    </main>
  );
  return <WalletDialog login={login} preview={preview} suspended={!live}>{content}</WalletDialog>;
}
