"use client";

import { useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import type { PixelSound } from "@/shared/ui/pixel/effect-audio";
import { PixelSelect } from "@/shared/ui/pixel/pixel-select";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelEffects } from "@/shared/ui/pixel/pixel-effects";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { audienceTitles, watchSeatName, type SeatPointer } from "./audience-titles";
import { AudienceCatalog, AudienceLayer, type SeatLayer } from "./audience-layer";
import type { SeatedAudience } from "./seating";
import type { MarqueeBoard } from "./marquee-board";
import type { CheerBoard } from "./cheer-board";
import { CheerLayer, type BubbleLayer } from "./cheers";
import { GoldenLayer, type GoldenDisplay } from "./golden-layer";
import type { GoldenBoard } from "./golden-board";
import type { ArenaAudio } from "./arena-audio";
import type { ArenaView } from "./camera";
import type { ArenaEvents, BroadcastEffect } from "./events";
import { nameplates } from "./labels";
import type { ArenaPlayback } from "./playback";
import type { ArenaRace, RenderedFrame } from "./scene";
import { serverTimeAt, type ArenaSync } from "./sync";
import styles from "./arena.module.css";

type StageProps = {
  frozen: boolean;
  audience: SeatedAudience;
  cheers: CheerBoard;
  marquee: MarqueeBoard;
  fallbackSign: ReactNode;
  golden: GoldenBoard;
  betRacerId?: string;
  race: ArenaRace;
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
    const stop = watchSeatName(target.key, nickname => setName({ target, nickname }));
    return () => {
      stop();
      window.removeEventListener("pointerdown", switchInput, true);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [target]);
  const titles = audienceTitles(catalog, roster?.members ?? [], items, target,
    name?.target === target ? name.nickname : null);
  return <>
    <AudienceLayer ref={seats} audience={audience} hidden={hidden} hover={titles.seat} onHover={setPointer} />
    <CheerLayer ref={bubbles} items={items} titles={titles.bubbles} selfKey={roster?.selfKey} hidden={hidden} />
  </>;
}

export function ArenaStage({
  frozen, audience, cheers, marquee, fallbackSign, golden, betRacerId, race, playback, sync, events, audio, reduced, view, choose, onFrame, onStatus, ready, hidden, sound, setMotor, stopEffects,
}: StageProps) {
  const seats = useRef<SeatLayer>(null);
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const gold = useRef<GoldenDisplay>(null);
  const bubbles = useRef<BubbleLayer>(null);
  const reactionSize = useCallback((frame: RenderedFrame) => bubbles.current?.reactionSize(frame), []);
  const front = useRef<HTMLButtonElement>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [podium, setPodium] = useState(false);
  const [effect, setEffect] = useState<BroadcastEffect | null>(null);

  if (frozen && effect) setEffect(null);
  const resumed = useRef(false);
  useLayoutEffect(() => {
    if (frozen) resumed.current = true;
  }, [frozen]);
  useLayoutEffect(() => cheers.setReduced(reduced), [cheers, reduced]);
  const read = useEffectEvent(() => ({ frozen, audience, cheers, marquee, race, playback, view, reduced, sound, sync }));
  const drawn = useEffectEvent((frame: RenderedFrame, first: boolean) => {
    if (frozen) return null;
    first ||= resumed.current;
    resumed.current = false;
    if (first) onStatus("ready");
    if (frame.view !== view) choose(frame.view);
    onFrame(frame);
    const now = serverTimeAt(sync, frame.at);
    const startsAt = "raceStartsAt" in race ? Date.parse(race.raceStartsAt) : null;
    setMotor(startsAt !== null && now >= startsAt && !!frame.sample && !frame.sample.ended && race.status !== "RESULT");
    const change = events.read({
      ...frame, round: race.roundNumber, now, first, startsAt,
      entries: race.entries, winner: race.status === "RESULT" ? race.winnerRacerId : null,
    });
    if (change !== undefined) {
      setEffect(change);
      if (change?.frame.kind === "winner") setPodium(true);
      if (change?.sound) sound(change.sound);
    }
    // The overlay is committed by React after setEffect. Use the visible
    // cue, not the one we just requested for a future paint.
    const podiumVisible = frame.view.mode !== "winner" || effect?.frame.kind === "winner";
    if (ready && !document.hidden && podiumVisible) {
      audio.drawn(race, now, {
        sample: frame.sample, view: frame.view,
        goVisible: effect?.frame.kind === "countdown" && effect.frame.cue === "GO!",
      });
    }
    return change === undefined ? effect : change;
  });

  useEffect(() => {
    let disposed = false;
    let first = true;
    let stop: (() => void) | undefined;
    const plates = nameplates(overlay.current!);
    function fail() {
      if (disposed) return;
      audio.sceneFailed();
      setFailed(true);
      onStatus("error");
      setEffect(null);
      stopEffects();
    }
    void import("./scene").then(({ mountScene }) => {
      if (disposed || !host.current) return;
      stop = mountScene(host.current, () => read(), frame => {
        const current = drawn(frame, first);
        const placed = gold.current?.draw(frame);
        const free = bubbles.current?.draw(frame, placed?.rects) ?? [];
        const popups = placed?.rects.length ? [...placed.rects, ...free] : free;
        const occupied = seats.current?.draw(frame, popups, placed?.lights) ?? [];
        plates.draw(frame, current?.frame, popups, occupied);
        first = false;
      }, fail);
    }).catch(fail);
    return () => {
      disposed = true;
      plates.dispose();
      stop?.();
      stopEffects();
    };
  }, [retry, onStatus, stopEffects, audio, audience]);

  const unavailable = !ready || playback.status === "loading";
  const finished = race.status === "RESULT" && view.mode === "winner";
  function switchView(next: ArenaView) {
    sound(next.mode === "follow" ? "select" : "click");
    choose(next);
  }

  return (
    <PixelPanel className={styles.stage}>
      <div className={styles.picture}>
        <div className={styles.viewport}>
          <PixelEffects broadcast frame={frozen || unavailable ? null : effect?.frame ?? null}
            reduced={reduced || !!effect?.quiet} playbackKey={effect?.key ?? ""}>
            <div className={styles.screen} data-race-motion>
              <div className={styles.screen} ref={host} role="img" aria-label="러닝머신 경주와 낙하 장면"
                style={{ visibility: unavailable ? "hidden" : "visible" }} />
              {!frozen && <ArenaAudience audience={audience} cheers={cheers} seats={seats} bubbles={bubbles} hidden={unavailable || failed} />}
            </div>
          </PixelEffects>
          <div ref={overlay} className={styles.plates} aria-hidden="true" style={{ opacity: unavailable ? 0 : 1 }}>
            {race.entries.map(({ racerId, name }) => (
              <div key={racerId} data-bet={betRacerId === racerId}>
                <i /><span>{betRacerId === racerId && <b>내 베팅 </b>}{name}</span>
              </div>
            ))}
          </div>
          {failed ? (
            <div className={styles.notice} role="alert">
              {fallbackSign}
              <p>3D 경기장을 표시할 수 없습니다. 중계 상태와 명단은 계속 확인할 수 있습니다.</p>
              {!frozen && <PixelButton onClick={() => {
                setFailed(false);
                onStatus("loading");
                choose({ mode: "front" });
                setRetry(n => n + 1);
              }}>경기장 다시 시도</PixelButton>}
            </div>
          ) : unavailable && <div className={styles.notice} role="status">
            {fallbackSign}
            {playback.status === "loading" ? "중계 자료를 불러오고 있습니다." : "경기장 준비 중"}
          </div>}
        </div>
        {!frozen && <GoldenLayer ref={gold} reactionSize={reactionSize} board={golden} audio={audio} reduced={reduced} fallback={unavailable || failed} />}
      </div>
      {!frozen && <div role="group" aria-label="카메라 시점" className={styles.cameras}>
        <span><PixelIcon name="eye" />시점</span>
        <PixelButton ref={front} size="sm" disabled={unavailable} aria-pressed={view.mode === "front"}
          onClick={() => switchView({ mode: "front" })}>정면</PixelButton>
        <PixelButton size="sm" disabled={unavailable} aria-pressed={view.mode === "top"}
          onClick={() => switchView({ mode: "top" })}>탑뷰</PixelButton>
        <PixelSelect action="추적" label="추적 레이서" placeholder="대상 선택"
          className={styles.target} disabled={unavailable} fallbackFocus={front}
          options={race.entries.map(({ racerId, name }, lane) => ({
            value: racerId, label: name, disabled: !!(hidden & (1 << lane)),
          }))}
          value={view.mode === "follow" ? race.entries[view.lane].racerId : null}
          onChange={id => {
            const lane = race.entries.findIndex(entry => entry.racerId === id);
            if (lane < 0 || (hidden & (1 << lane))) return;
            if (playback.status === "ready" && !playback.sample(performance.now()).poses[lane].visible) return;
            switchView({ mode: "follow", lane });
          }} />
        {race.status === "RESULT" && podium && (
          <PixelButton size="sm" aria-pressed={finished} disabled={!ready}
            onClick={() => switchView({ mode: "winner", lane: race.entries.findIndex(e => e.racerId === race.winnerRacerId) })}>
            우승
          </PixelButton>
        )}
      </div>}
    </PixelPanel>
  );
}
