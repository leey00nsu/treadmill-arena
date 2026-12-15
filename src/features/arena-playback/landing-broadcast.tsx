"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { AudienceLayer } from "./audience-layer";
import type { SeatedAudience } from "./seating";
import type { ArenaView } from "./camera";
import { watchLanding, type LandingState } from "./controller";
import { nameplates } from "./labels";
import type { ArenaPlayback } from "./playback";
import { DrainNotice, UpdateNotice } from "./update-notice";
import { RaceStatus } from "./race-status";
import type { ArenaRace } from "./scene";
import type { ArenaSync, MetricsStore } from "./sync";
import arena from "./arena.module.css";
import styles from "./landing-broadcast.module.css";

function Track({ frozen, audience, race, playback, reduced, takeIntro, sync }: {
  frozen: boolean;
  sync: ArenaSync;
  audience: SeatedAudience; race: ArenaRace; playback: ArenaPlayback; reduced: boolean; takeIntro: () => boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<{ playback: "idle" | "ready"; fade: boolean } | "error" | null>(null);
  const read = useEffectEvent(() => ({ frozen, audience, race, playback, reduced, sync }));
  const firstFrame = useEffectEvent(takeIntro);

  useEffect(() => {
    const screen = host.current!;
    const labels = overlay.current!;
    const plates = nameplates(labels);
    let view: ArenaView = { mode: "front" };
    let disposed = false;
    let rendered: "idle" | "ready" | undefined;
    let stop: (() => void) | undefined;
    function fail() {
      if (!disposed) setScene("error");
    }
    void import("./scene").then(({ mountScene }) => {
      if (disposed) return;
      stop = mountScene(screen, () => ({ ...read(), view, sound: () => {} }), frame => {
        view = frame.view;
        plates.draw(frame);
        // React가 반영되기 전에 다음 프레임을 그려도 첫 전환을 덮어쓰지 않는다.
        const next = frame.sample ? "ready" : "idle";
        if (rendered !== next) {
          rendered = next;
          setScene({ playback: next, fade: firstFrame() });
        }
      }, fail);
    }).catch(fail);
    return () => {
      disposed = true;
      plates.dispose();
      stop?.();
    };
  }, [audience]);

  // 같은 경기의 출발 전 장면도 리플레이의 첫 프레임을 대신할 수 없다.
  const visible = scene !== null && scene !== "error" && scene.playback === playback.status;
  return (
    <div className={styles.slot}>
      <div className={styles.scene} aria-hidden="true" data-visible={visible}
        data-fade={visible && scene.fade && !reduced} data-phase={race.status}>
        <div className={arena.screen} ref={host} />
        <div className={arena.plates} ref={overlay}>
          {race.entries.map(entry => <div key={entry.racerId}><i /><span>{entry.name}</span></div>)}
        </div>
      </div>
      <AudienceLayer home audience={audience} hidden={frozen || !visible} />
      {scene === "error" ? <p role="status">3D 장면을 표시할 수 없습니다.</p>
        : !visible && <p role="status" className="sr-only">경기장 준비 중…</p>}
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
  return "경주 영상을 불러올 수 없습니다.";
}

export function LandingBroadcast({ reduced, version }: { reduced: boolean; version?: string }) {
  const [state, setState] = useState<LandingState>({ status: "connecting" });
  // RSC account refreshes can change the serving UUID in the same document.
  const [documentVersion] = useState(version);
  useEffect(() => watchLanding(setState, documentVersion), [documentVersion]);

  // 홈 첫 렌더에만 적용한다. 재연결과 다음 경기에서는 Track이 새로 마운트된다.
  const introduced = useRef(false);
  function takeIntro() {
    if (introduced.current) return false;
    introduced.current = true;
    return true;
  }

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

  // 장면만 경기별로 교체하고 첫 등장 영역은 연결 상태와 관계없이 유지한다.
  return (
    <>
      {showTrack && <Track frozen={!live} sync={frame.sync} audience={frame.audience} key={race.raceId} race={race} playback={frame.playback} reduced={reduced} takeIntro={takeIntro} />}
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
            {race.status === "RESULT" && <b>우승 {race.entries.find(entry => entry.racerId === race.winnerRacerId)?.name}</b>}
          </>
        )}
      </div>
    </>
  );
}
