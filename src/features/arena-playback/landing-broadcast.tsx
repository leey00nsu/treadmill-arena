"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { AudienceLayer } from "./audience-layer";
import type { SeatedAudience } from "./seating";
import type { ArenaView } from "./camera";
import { watchLanding, type LandingState } from "./controller";
import { AllOut, useAllOut } from "./all-out";
import { useScene } from "./use-scene";
import type { ArenaPlayback } from "./playback";
import { DrainNotice, UpdateNotice } from "./update-notice";
import { RaceStatus } from "./race-status";
import { useRacerCache, type RacerCacheRef } from "./use-racer-cache";
import type { ArenaRace } from "./scene";
import type { ArenaSync, MetricsStore } from "./sync";
import arena from "./arena.module.css";
import styles from "./landing-broadcast.module.css";

function Track({ cache, frozen, audience, race, playback, reduced, sync }: {
  cache: RacerCacheRef;
  frozen: boolean;
  sync: ArenaSync;
  audience: SeatedAudience; race: ArenaRace | null; playback: ArenaPlayback; reduced: boolean;
}) {
  const { banner, drawBanner } = useAllOut(!frozen && !!race && "resultReason" in race && playback.status === "ready");
  const [camera, setCamera] = useState<{ id: string; view: ArenaView }>();
  const view: ArenaView = camera && camera.id === race?.raceId ? camera.view : { mode: "front" };
  const { host, overlay, visible, matches, delayed, failed, graphics, retry, previousLabel } = useScene(cache,
    { frozen, audience, race, playback, reduced, sync, view, sound: () => {} },
    (frame, first, plates) => {
      if (race && frame.view !== view) setCamera({ id: race.raceId, view: frame.view });
      drawBanner(frame.sample, first);
      plates.draw(frame);
    });
  const [introduced, setIntroduced] = useState(false);
  const [fade, setFade] = useState(false);
  if (visible && !introduced) {
    setIntroduced(true);
    setFade(!reduced);
  }
  if (fade && (!visible || reduced)) setFade(false);

  return (
    <div className={styles.slot}>
      <div className={styles.scene} aria-hidden="true" data-visible={visible}
        data-fade={fade} data-phase={sync.snapshot.status}>
        <div className={arena.screen} ref={host} />
        <div key={race?.raceId} className={arena.plates} ref={overlay} style={{ opacity: matches && playback.status !== "error" ? 1 : 0 }}>
          {race?.entries.map(entry => <div key={entry.racerId}><i /><span>{entry.name}</span></div>)}
        </div>
      </div>
      <AudienceLayer home audience={audience} hidden={frozen || !visible} />
      {!frozen && matches && !failed && banner &&
        <AllOut banner={banner} reduced={reduced} home />}
      {delayed && <span className={styles.previous} role="status">중계 자료 수신이 지연되고 있습니다.</span>}
      {previousLabel && <span className={styles.previous}>{previousLabel}</span>}
      {failed ? <div role="alert">
        <p>{graphics ? "3D 장면을 표시할 수 없습니다." : "레이서 모델을 불러올 수 없습니다."}</p>
        {!frozen && <PixelButton size="sm" onClick={retry}>경기장 다시 시도</PixelButton>}
      </div> : race && !visible && playback.status !== "error" &&
        <p role="status" className="sr-only">경기장 준비 중…</p>}
    </div>
  );
}

function Metrics({ store, raceId }: { store: MetricsStore; raceId: string | null }) {
  const counts = useSyncExternalStore(store.subscribe, store.getSnapshot);
  if (!counts || counts.raceId !== raceId) return null;
  return (
    <>
      <span><PixelIcon name="eye" size={20} />실시간 관전 <b>{counts.viewerCount.toLocaleString("ko-KR")}명</b></span>
      <span><PixelIcon name="users" size={20} />베팅 참여 <b>{counts.participantCount.toLocaleString("ko-KR")}명</b></span>
    </>
  );
}

function Notice({ state }: { state: LandingState }) {
  if (state.status === "updating") return <UpdateNotice state={state} />;
  if (state.status === "connecting") return <span className="sr-only">현재 경기를 확인하고 있습니다.</span>;
  if (state.status !== "live") {
    return (
      <>
        <PixelIcon name="square-alert" size={36} />
        {state.status === "paused" && "화면으로 돌아오면 중계를 다시 연결합니다."}
        {state.status === "offline" && "오프라인입니다. 네트워크 복구 후 다시 연결합니다."}
        {state.status === "retrying" && `중계 연결이 끊겼습니다. ${state.delaySeconds}초 후 다시 연결합니다.`}
      </>
    );
  }

  const race = state.sync.snapshot;
  if (race.status === "WAITING" || race.status === "CANCELLED") {
    return (
      <>
        <PixelIcon name="flag" size={36} />
        {race.status === "CANCELLED" ? "전액 환불 대상입니다. 다음 경기를 기다려 주세요." : "새 경기를 준비하고 있습니다."}
      </>
    );
  }
  return <>
    경주 영상을 불러올 수 없습니다.
    {state.playback.status === "error" && <PixelButton size="sm" onClick={state.playback.retry}>중계 자료 다시 받기</PixelButton>}
  </>;
}

export function LandingBroadcast({ reduced, version }: { reduced: boolean; version?: string }) {
  const cache = useRacerCache();
  const [state, setState] = useState<LandingState>({ status: "connecting" });
  // RSC account refreshes can change the serving UUID in the same document.
  const [documentVersion] = useState(version);
  useEffect(() => watchLanding(setState, documentVersion), [documentVersion]);

  const live = state.status === "live";
  const frame = live ? state : state.frame;
  const resultVisible = frame?.resultVisible;
  useEffect(() => {
    if (!resultVisible) return;
    const handle = requestAnimationFrame(resultVisible);
    return () => cancelAnimationFrame(handle);
  }, [resultVisible]);
  const race = frame?.sync.snapshot;
  const active = race && race.status !== "WAITING" && race.status !== "CANCELLED";
  const showTrack = frame && active && frame.playback.status !== "error";

  return (
    <>
      {frame && <Track cache={cache} frozen={!live} sync={frame.sync} audience={frame.audience}
        race={active ? race : null} playback={frame.playback} reduced={reduced} />}
      <div className={styles.slot} role="status" data-reveal="status">
        {(!live || !showTrack) && <Notice state={state} />}
      </div>
      {live && race?.runtime?.phase === "DRAINING" && <DrainNotice race={race} />}
      <div className={styles.metrics} data-reveal="metrics">
        {live && race && <Metrics store={frame.metrics} raceId={race.raceId} />}
      </div>
      <div className={styles.phase} data-reveal="status">
        {frame && race && (
          <>
            {live && active && <strong>LIVE</strong>}
            {race.status !== "WAITING" && <span>{race.roundNumber.toLocaleString("ko-KR")}라운드</span>}
            {(live || race.status === "RESULT" || race.status === "CANCELLED") && <RaceStatus sync={frame.sync} />}
            {!live && race.status === "CANCELLED" && <b>전액 환불 대상입니다.</b>}
            {"winnerRacerId" in race && <b>우승 {race.entries.find(entry => entry.racerId === race.winnerRacerId)?.name}</b>}
          </>
        )}
      </div>
    </>
  );
}
