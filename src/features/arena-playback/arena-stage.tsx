"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import type { PixelSound } from "@/shared/ui/pixel/effect-audio";
import { PixelSelect } from "@/shared/ui/pixel/pixel-select";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelEffects } from "@/shared/ui/pixel/pixel-effects";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { audienceTitles, watchSeatName, type SeatPointer } from "./audience-titles";
import { AudienceCatalog, AudienceLayer, type SeatLayer } from "./audience-layer";
import { roundView, type SeatedAudience } from "./seating";
import type { MarqueeBoard } from "./marquee-board";
import type { CheerBoard } from "./cheer-board";
import { CheerLayer, type BubbleLayer } from "./cheers";
import { GoldenLayer, type GoldenDisplay } from "./golden-layer";
import type { GoldenBoard } from "./golden-board";
import { pendingThree } from "./announcer";
import type { ArenaAudio } from "./arena-audio";
import type { ArenaView } from "./camera";
import type { ArenaEvents, BroadcastEffect } from "./events";
import { AllOut, useAllOut, type Refund } from "./all-out";
import { useScene } from "./use-scene";
import type { ArenaPlayback } from "./playback";
import type { RacerCacheRef } from "./use-racer-cache";
import type { ArenaRace, RenderedFrame } from "./scene";
import { DrainNotice } from "./update-notice";
import { serverTimeAt, type ArenaSync } from "./sync";
import styles from "./arena.module.css";

type StageProps = {
  cache: RacerCacheRef;
  connection: ReactElement | null;
  audience: SeatedAudience;
  cheers: CheerBoard;
  marquee: MarqueeBoard;
  fallbackSign: ReactNode;
  golden: GoldenBoard;
  betRacerId?: string;
  refund?: Refund;
  race: ArenaRace | null;
  playback: ArenaPlayback;
  sync: ArenaSync;
  events: ArenaEvents;
  audio: ArenaAudio;
  reduced: boolean;
  view: ArenaView;
  choose: (view: ArenaView) => void;
  onFrame: (frame: RenderedFrame) => void;
  onStatus: (status: "loading" | "ready" | "error") => void;
  ready: boolean;
  hidden: number;
  sound: (cue: PixelSound) => void;
  setMotor: (running: boolean) => void;
  stopEffects: () => void;
};

function ArenaAudience({ audience, cheers, seats, bubbles, hidden }: {
  audience: SeatedAudience; cheers: CheerBoard; seats: Ref<SeatLayer>; bubbles: Ref<BubbleLayer>; hidden: boolean;
}) {
  const client = useQueryClient();
  const catalog = useContext(AudienceCatalog);
  const roster = useSyncExternalStore(audience.subscribe, audience.getSnapshot);
  const items = useSyncExternalStore(cheers.subscribe, cheers.getSnapshot);
  const [pointer, setPointer] = useState<SeatPointer | null>(null);
  const [name, setName] = useState<{ target: SeatPointer; nickname: string | null }>();
  const target = !hidden && pointer?.pointerType === "mouse" &&
    audience.getPlacement()?.seats.some(member => member?.key === pointer.key) ? pointer : null;
  useLayoutEffect(() => {
    if (!target) return;
    const cancel = () => setPointer(null);
    const switchInput = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") cancel();
    };
    window.addEventListener("pointerdown", switchInput, true);
    window.addEventListener("keydown", cancel);
    window.addEventListener("blur", cancel);
    const stop = watchSeatName(client, target.key, nickname => setName({ target, nickname }));
    return () => {
      stop();
      window.removeEventListener("pointerdown", switchInput, true);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [client, target]);
  const titles = audienceTitles(catalog, roster?.members ?? [], items, target,
    name?.target === target ? name.nickname : null);
  return <>
    <AudienceLayer ref={seats} audience={audience} hidden={hidden} hover={titles.seat} onHover={setPointer} />
    <CheerLayer ref={bubbles} items={items} titles={titles.bubbles} selfKey={roster?.selfKey} hidden={hidden} />
  </>;
}

export function ArenaStage({
  cache, connection, audience, cheers, marquee, fallbackSign, golden, betRacerId, refund, race, playback, sync, events, audio, reduced, view, choose, onFrame, onStatus, ready, hidden, sound, setMotor, stopEffects,
}: StageProps) {
  const frozen = connection !== null;
  const seat = useSyncExternalStore(audience.subscribe, audience.getSelfSeat);
  const waitingForSeat = view.mode === "seat" && !seat;
  const seats = useRef<SeatLayer>(null);
  const gold = useRef<GoldenDisplay>(null);
  const bubbles = useRef<BubbleLayer>(null);
  const reactionSize = useCallback((frame: RenderedFrame) => bubbles.current?.reactionSize(frame), []);
  const front = useRef<HTMLButtonElement>(null);
  const [round, setRound] = useState(race?.raceId);
  const { banner, drawBanner } = useAllOut(!frozen && !!race && "resultReason" in race && playback.status === "ready");
  const [podium, setPodium] = useState(false);
  const [effect, setEffect] = useState<BroadcastEffect | null>(null);

  if (round !== race?.raceId) {
    setRound(race?.raceId);
    setPodium(false);
    setEffect(null);
  }
  if ((frozen || playback.status === "error") && effect) setEffect(null);
  useLayoutEffect(() => () => stopEffects(), [round, stopEffects]);
  useEffect(() => {
    if (playback.status === "error") {
      audio.sceneFailed();
      stopEffects();
    }
  }, [playback.status, audio, stopEffects]);
  const resumed = useRef(false);
  useLayoutEffect(() => {
    if (frozen) resumed.current = true;
  }, [frozen]);
  useLayoutEffect(() => cheers.setReduced(reduced), [cheers, reduced]);
  const three = race && pendingThree(race);
  function drawn(frame: RenderedFrame, first: boolean) {
    if (!race || frozen) return null;
    const replayOnly = frame.replayOnly && !resumed.current;
    first ||= resumed.current;
    resumed.current = false;
    if (first) onStatus("ready");
    // A temporary loss of the private key changes only the rendered frame.
    if (frame.view !== view && !(view.mode === "seat" && frame.view.mode === "front")) choose(frame.view);
    onFrame(frame);
    const now = serverTimeAt(sync, frame.at);
    const startsAt = "raceStartsAt" in race ? Date.parse(race.raceStartsAt) : null;
    setMotor(race.clock?.rate !== 0 && startsAt !== null && now >= startsAt && !!frame.sample && !frame.sample.ended && race.status !== "RESULT");
    const change = events.read({
      ...frame, round: race.roundNumber, now, first, replayOnly,
      pendingThreeAt: three?.at, receivedAt: serverTimeAt(sync, sync.receivedAt),
      // The clock can count down while files arrive. GO needs a racing frame.
      startsAt: frame.sample || (startsAt !== null && now < startsAt) ? startsAt : null,
      entries: race.entries, winner: "winnerRacerId" in race ? race.winnerRacerId : null,
    });
    const current = change === undefined ? effect : change;
    if (change !== undefined) {
      // Commit each cue in the same frame as the clock and belt. useScene
      // already flushes the first frame when a lineup becomes visible.
      if (!first && change?.frame.kind === "countdown") flushSync(() => setEffect(change));
      else setEffect(change);
      if (change?.frame.kind === "winner") setPodium(true);
      if (change?.sound && race.clock?.rate !== 0) sound(change.sound);
    }
    drawBanner(frame.sample, first);
    // The first frame is wrapped by useScene's outer flushSync. Do not
    // request countdown audio until that commit has made the overlay visible.
    const painted = first ? effect : current;
    const podiumVisible = frame.view.mode !== "winner" || effect?.frame.kind === "winner";
    if (ready && !document.hidden && podiumVisible && banner?.phase === frame.sample?.allOut?.kind) {
      const resultSound = events.resultSound(frame.sample, now, refund);
      if (resultSound && race.clock?.rate !== 0) sound(resultSound);
      audio.drawn(race, now, {
        sample: frame.sample, view: frame.view,
        visibleCue: painted?.frame.kind === "countdown" ? painted.frame.cue : null,
      });
    }
    return current;
  }

  const { host, overlay, visible, matches, delayed, failed, graphics, retry, previousLabel } = useScene(cache,
    { frozen, audience, cheers, marquee, race, playback, view, reduced, sound, sync },
    (frame, first, plates) => {
      const current = drawn(frame, first);
      const notice = current || banner ? plates.banner(frame.marqueeBounds) : undefined;
      const placed = gold.current?.draw(frame, notice);
      const golden = placed?.rects ?? [];
      const blocked = [...golden];
      if (notice) blocked.push(notice);
      if (frame.marqueeBounds) blocked.push(frame.marqueeBounds);
      const free = bubbles.current?.draw(frame, blocked) ?? [];
      const popups = golden.length ? [...golden, ...free] : free;
      const occupied = seats.current?.draw(frame, popups, placed?.lights, notice) ?? [];
      if (notice) occupied.push(notice);
      if (frame.marqueeBounds) occupied.push(frame.marqueeBounds);
      const cue = current?.frame;
      plates.draw(frame, frame.recovered && cue?.kind === "countdown" ? undefined : cue, popups, occupied);
    }, () => {
      audio.sceneFailed();
      onStatus("error");
      setEffect(null);
      stopEffects();
    });

  // The renderer survives round changes. Only its first drawn scene fades in.
  const [intro, setIntro] = useState<"pending" | "fade" | "done">("pending");
  if (intro === "pending" && visible) setIntro(reduced ? "done" : "fade");
  if (intro === "fade" && (!visible || reduced)) setIntro("done");
  const unavailable = !ready || !matches;
  const finished = race?.status === "RESULT" && view.mode === "winner";

  return (
    <PixelPanel className={styles.stage}>
      <div className={styles.picture}>
        <div className={styles.viewport}>
          <PixelEffects broadcast frame={frozen || unavailable ? null : effect?.frame ?? null}
            reduced={reduced || !!effect?.quiet} playbackKey={effect?.key ?? ""}>
            <div className={styles.screen} data-race-motion data-visible={visible} data-fade={intro === "fade"}>
              <div className={styles.screen} ref={host} role="img" aria-label="러닝머신 경주와 낙하 장면"
                style={{ visibility: visible ? "visible" : "hidden" }} />
              {!frozen && <ArenaAudience audience={audience} cheers={cheers} seats={seats} bubbles={bubbles} hidden={unavailable} />}
            </div>
          </PixelEffects>
          <div key={race?.raceId} ref={overlay} className={styles.plates} aria-hidden="true" style={{ opacity: unavailable ? 0 : 1 }}>
            {race?.entries.map(({ racerId, name }) => (
              <div key={racerId} data-bet={betRacerId === racerId}>
                <i /><span>{betRacerId === racerId && <b>내 베팅 </b>}{name}</span>
              </div>
            ))}
          </div>
          {visible && !frozen && !race && sync.snapshot.status === "CANCELLED" && view.mode === "seat" && seat &&
            <div className={styles.seatSign}>{fallbackSign}</div>}
          {!frozen && !unavailable && banner && <AllOut banner={banner} refund={refund} reduced={reduced} />}
          {!frozen && sync.snapshot.runtime?.phase === "DRAINING" && (
            <div className={styles.drain}><DrainNotice race={sync.snapshot} /></div>
          )}
          {delayed && <span className={styles.previous} role="status">중계 자료 수신이 지연되고 있습니다.</span>}
          {previousLabel && <span className={styles.previous}>{previousLabel}</span>}
          {frozen ? <div className={styles.connection}>{connection}</div> : playback.status === "error" ? (
            <div className={styles.notice} tabIndex={0} role="alert">
              {!visible && fallbackSign}
              <p>중계 자료를 불러오거나 확인하지 못했습니다.</p>
              <PixelButton onClick={playback.retry}>중계 자료 다시 받기</PixelButton>
            </div>
          ) : failed ? (
            <div className={styles.notice} tabIndex={0} role="alert">
              {!visible && fallbackSign}
              <p>{graphics ? "3D 경기장을 표시할 수 없습니다." : "레이서 모델을 불러오지 못했습니다."} 중계 상태와 명단은 계속 확인할 수 있습니다.</p>
              <PixelButton onClick={() => {
                retry();
                onStatus("loading");
                choose(roundView(view));
              }}>경기장 다시 시도</PixelButton>
            </div>
          ) : !visible && <div className={styles.notice} tabIndex={0} role="status">
            {fallbackSign}
            {race && (playback.status === "loading" ? "중계 자료를 불러오고 있습니다." : "경기장 준비 중")}
          </div>}
        </div>
        {!frozen && <GoldenLayer ref={gold} reactionSize={reactionSize} board={golden} audio={audio} reduced={reduced} fallback={unavailable} />}
      </div>
      {frozen || !race ? <div className={styles.cameras}><PixelIcon name="eye" />시점 대기</div> : <div role="group" aria-label="카메라 시점" className={styles.cameras}>
        <span><PixelIcon name="eye" />시점</span>
        <PixelButton ref={front} size="sm" disabled={unavailable} aria-pressed={view.mode === "front" || waitingForSeat}
          onClick={() => choose({ mode: "front" })}>정면</PixelButton>
        <PixelButton size="sm" disabled={unavailable} aria-pressed={view.mode === "top"}
          onClick={() => choose({ mode: "top" })}>탑뷰</PixelButton>
        <PixelButton size="sm" className={styles.seatView} disabled={unavailable || !seat} aria-pressed={view.mode === "seat" && !!seat}
          title={seat ? "내 관중석에서 보기" : "내 자리 확인 중"}
          onClick={() => choose({ mode: "seat" })}>내 시점</PixelButton>
        <PixelSelect key={race.raceId} action="추적" selectionSound="select" label="추적 레이서" placeholder="대상 선택"
          className={styles.target} disabled={unavailable} fallbackFocus={front}
          options={race.entries.map(({ racerId, name }, lane) => ({
            value: racerId, label: name, disabled: !!(hidden & (1 << lane)),
          }))}
          value={view.mode === "follow" ? race.entries[view.lane].racerId : null}
          onChange={id => {
            const lane = race.entries.findIndex(entry => entry.racerId === id);
            if (lane < 0 || (hidden & (1 << lane))) return false;
            if (playback.status === "ready" && !playback.sample(performance.now()).poses[lane].visible) return false;
            choose({ mode: "follow", lane });
          }} />
        {"winnerRacerId" in race && podium && (
          <PixelButton size="sm" aria-pressed={finished} disabled={!ready}
            onClick={() => choose({ mode: "winner", lane: race.entries.findIndex(e => e.racerId === race.winnerRacerId) })}>
            우승
          </PixelButton>
        )}
      </div>}
    </PixelPanel>
  );
}
