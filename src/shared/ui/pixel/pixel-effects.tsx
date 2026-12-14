"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CHEER_PHRASES, reactionKind } from "../../cheers";
import { CheerIcon } from "./cheer-buttons";
import { PixelArt } from "./pixel-assets";
import { motion, type EffectFrame } from "./effect-timeline";
import styles from "./pixel-effects.module.css";

function Burst({ x, y }: { x: number; y: number }) {
  return (
    <span className={styles.burst} aria-hidden="true" style={{ left: x + "%", top: y + "%" }}>
      {Array.from({ length: 12 }, (_, i) => (
        <i key={i} style={{ "--direction": i * 30 + "deg" } as CSSProperties} />
      ))}
    </span>
  );
}

function Overlay({ frame, reduced }: { frame: EffectFrame; reduced: boolean }) {
  switch (frame.kind) {
    case "countdown":
      return frame.cue === null ? <strong className={styles.wait}>출발 대기</strong> : (
        <strong key={frame.cue} data-arena-banner="countdown" className={styles.cue} data-go={frame.cue === "GO!"}>
          {frame.cue}
        </strong>
      );
    case "knockout":
      // 파편은 탈락 지점에, 이름은 서로 겹치지 않는 안전 영역에 둔다.
      return (
        <>
          {!reduced && frame.players.map(({ x, y, offscreen }, index) => !offscreen && (
            <Burst key={index} x={Math.max(0, Math.min(100, x))} y={Math.max(0, Math.min(100, y))} />
          ))}
          <div data-arena-banner="knockout" className={styles.ko} data-many={frame.players.length > 2}>
            <strong>KO!</strong>
            <div className={styles.names}>
              {frame.players.map(({ name }, index) => <span key={index}>{name} 탈락</span>)}
            </div>
          </div>
        </>
      );
    case "winner":
      return (
        <div data-arena-banner="winner" className={styles.victory}>
          {!reduced && <><Burst x={18} y={42} /><Burst x={82} y={35} /></>}
          <PixelArt name="trophy" size={72} />
          <strong>{frame.name} 우승!</strong>
          {frame.points !== undefined && <span>획득 +{frame.points}P</span>}
        </div>
      );
    case "cheer":
      return (
        <div className={styles.bubble} data-kind={reactionKind(frame.phrase)}>
          <span className={styles.sender} aria-hidden="true">
            <svg width="36" height="36" viewBox="0 0 24 24" shapeRendering="crispEdges">
              <use href="/pixel/collection.svg#default" />
            </svg>
            {!reduced && <i />}
          </span>
          <CheerIcon phrase={frame.phrase} />
          <span>{frame.name} {CHEER_PHRASES[frame.phrase]}</span>
        </div>
      );
  }
}

// Pass only the scenery as children. Controls and HUD belong outside the shake layer.
export function PixelEffects({
  frame, reduced, children, playbackKey, broadcast = false,
}: {
  frame: EffectFrame | null;
  reduced: boolean;
  children: ReactNode;
  playbackKey: string | number;
  broadcast?: boolean;
}) {
  const scene = useRef<HTMLDivElement>(null);
  // 현재 연출에서 줄인 동작은 새 재생 키를 받을 때까지 유지한다.
  const [motionState, setMotionState] = useState({ playbackKey, reduced });
  const quiet = reduced || (motionState.playbackKey === playbackKey && motionState.reduced);
  if (motionState.playbackKey !== playbackKey || motionState.reduced !== quiet) {
    setMotionState({ playbackKey, reduced: quiet });
  }
  const shake = frame?.kind === "knockout" && !quiet;
  useEffect(() => {
    if (!shake) return;
    const animation = scene.current?.animate(
      ["none", "translate(4px, -2px)", "translate(-3px, 2px)", "translateX(2px)", "none"]
        .map(transform => ({ transform, easing: "steps(1, end)" })),
      motion.shake,
    );
    return () => animation?.cancel();
  }, [shake, playbackKey]);

  return (
    <div className={styles.stage} data-reduced={quiet} data-broadcast={broadcast}>
      <div className={styles.scene} ref={scene}>
        {children}
      </div>
      <div className={styles.overlay} role="status" aria-atomic="true">
        {frame && <Overlay key={playbackKey} frame={frame} reduced={quiet} />}
      </div>
    </div>
  );
}
