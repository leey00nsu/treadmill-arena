"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { EffectEvent } from "@/shared/ui/pixel/effect-timeline";
import { PixelEffects } from "@/shared/ui/pixel/pixel-effects";
import { usePixelEffects } from "@/shared/ui/pixel/use-pixel-effects";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelBadge, PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { Cards, RacerArt, Rank, roster, Stats, type Selection } from "./racers";
import { PreviewTrack } from "./preview-track";
import styles from "./effects-showcase.module.css";

const samples = {
  countdown: "카운트다운",
  knockout: "탈락",
  winner: "우승",
  cheer: "응원",
  pending: "예약 전",
  short: "0.8초 출발",
  delay: "지연 출발",
  late: "출발 후 합류",
  pair: "동시 탈락",
  unpaid: "보상 없음",
} as const;

type Sample = keyof typeof samples;

const buttons = [
  ["countdown", "3 · 2 · 1", "M6 0h4v2H6zM4 3h8v2h2v2h2v5h-2v2h-2v2H4v-2H2v-2H0V7h2V5h2zm0 2v2H2v5h2v2h8v-2h2V7h-2V5zm3 1h2v3h2v2H7z"],
  ["knockout", "KO!", "M4 1h8v2h2v2h2v7h-3v3H3v-3H0V5h2V3h2zm0 5v3h3V6zm5 0v3h3V6zm-3 6v3h1v-3zm3 0v3h1v-3z"],
  ["winner", "+32P", "M3 1h10v2h3v5h-2v2h-3v1H9v2h4v2H3v-2h4v-2H5v-1H2V8H0V3h3zm-1 4v2h2V5zm10 0v2h2V5z"],
  ["cheer", "×1 → ×5", "M2 1h12v2h2v9H8l-4 4v-4H0V3h2zm2 3v3l4 3 4-3V4H9v1H7V4z"],
] as const;
const extras: Sample[] = ["pending", "short", "delay", "late", "pair", "unpaid"];

function example(sample: Sample, round: string, time: number): EffectEvent {
  const base = { id: sample, round };
  switch (sample) {
    case "knockout":
    case "pair": {
      const players = roster.slice(0, sample === "pair" ? 2 : 1).map(({ name }, i) => ({
        name, x: i === 0 ? 28 : 72, y: 56,
      }));
      return { ...base, kind: "knockout", players };
    }
    case "winner":
    case "unpaid":
      return { ...base, kind: "winner", name: roster[0].name, reward: sample === "winner" ? 32 : undefined };
    case "cheer":
      return { ...base, kind: "cheer", name: roster[0].name, message: "힘내!", combo: 1 };
    default: {
      const offset = { countdown: 3000, short: 800, delay: 3000, late: -100, pending: null }[sample];
      return { ...base, kind: "countdown", startsAt: offset === null ? null : time + offset };
    }
  }
}

function previewTime() {
  return Math.floor(performance.now());
}

export function EffectsShowcase({ selected: racer, onSelect }: Selection) {
  const screen = useRef<HTMLDivElement>(null);
  const counter = useRef(0);
  const [last, setLast] = useState<EffectEvent | null>(null);
  const [selected, setSelected] = useState<Sample>("countdown");
  const jumpAt = useRef(Infinity);
  const clock = useCallback(() => {
    const time = previewTime();
    // The delay sample advances the corrected clock past "2" on the first wake.
    return time + (time >= jumpAt.current ? 1200 : 0);
  }, []);
  const {
    frame, play, stop, audioStatus, toggleAudio, mute, reduced, systemReduced, setManualReduced,
  } = usePixelEffects(clock);

  function run(sample: Sample) {
    // Scenario buttons can sit below the fold, especially on a phone.
    if (screen.current && screen.current.getBoundingClientRect().top < 0) {
      screen.current.scrollIntoView({ block: "start", behavior: "instant" });
    }
    const time = previewTime();
    jumpAt.current = sample === "delay" ? time + 1000 : Infinity;
    const event = example(sample, String(++counter.current), time);
    setSelected(sample);
    setLast(event);
    play(event);
  }

  useEffect(() => {
    if (frame?.kind !== "cheer" || frame.combo !== 1 || last?.kind !== "cheer") return;
    const id = window.setTimeout(() => {
      play({ ...last, id: "combo", combo: 5 });
    }, 1000);
    return () => window.clearTimeout(id);
  }, [frame, last, play]);

  function reset() {
    stop();
    mute();
    setManualReduced(false);
    setSelected("countdown");
    setLast(null);
  }

  const audioOn = audioStatus === "on";
  const timeLeft = frame?.kind === "countdown" ? frame.remaining : null;
  return (
    <section className={styles.arena} aria-label="경기 효과">
      <PixelPanel className={styles.hud}>
        <PixelBadge tone="warning"><PixelIcon name="play" size={18} />예시 경기</PixelBadge>
        <h2>ROUND #12,487</h2>
        <span className={styles.signal} role="status">
          {frame ? samples[selected] : selected === "late" ? "이미 출발" : "재생 대기"}
        </span>
        <span><PixelIcon name="clock" />{timeLeft !== null ? "남은 시간 " + (Math.max(0, timeLeft) / 1000).toFixed(1) + "초" : "01:00"}</span>
        <span className={styles.track}><PixelIcon name="flag" />HIGH_SPEED</span>
        <span><PixelIcon name="speed-fast" />11.3 m/s</span>
        <span><PixelIcon name="eye" label="관전자" />12,487</span>
      </PixelPanel>
      <div className={styles.board}>
        <PixelPanel className={styles.cabinet}>
          <div ref={screen} className={styles.screen}>
            <PixelEffects frame={frame} reduced={reduced} playbackKey={last?.round ?? 0}>
              <PreviewTrack idle={!frame} />
            </PixelEffects>
          </div>
          <div className={styles.pads} role="group" aria-label="효과 재생">
            {buttons.map(([key, caption, icon]) => (
              <PixelButton key={key} onClick={() => run(key)} aria-label={samples[key]}
                data-sample={key} aria-current={selected === key}>
                <svg width="24" height="24" viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true">
                  <path d={icon} fill="currentColor" fillRule="evenodd" />
                </svg>
                {samples[key]}<small>{caption}</small>
              </PixelButton>
            ))}
          </div>
          <div className={styles.transport}>
            <PixelButton variant="default" onClick={() => run(selected)}><PixelIcon name="play" />재시작</PixelButton>
            <PixelButton onClick={stop} disabled={!frame}>정지</PixelButton>
            <PixelButton onClick={reset}>초기화</PixelButton>
            <PixelButton aria-pressed={audioOn} onClick={toggleAudio}>
              <PixelIcon name={audioOn ? "volume-3" : "volume-x"} />
              {audioOn ? "소리 끄기" : audioStatus === "starting" ? "소리 취소" : "소리 켜기"}
            </PixelButton>
            <PixelButton aria-pressed={reduced} disabled={systemReduced} onClick={() => setManualReduced(!reduced)}>
              {reduced && <PixelIcon name="check" />}동작 줄이기{systemReduced && " (시스템)"}
            </PixelButton>
          </div>
          {audioStatus === "failed" && (
            <p className={styles.error} role="alert">소리를 사용할 수 없어 무음으로 재생합니다.</p>
          )}
        </PixelPanel>
        <aside className={styles.side}>
          <PixelPanel className={styles.leaders}>
            <h2><PixelArt name="trophy" />순위 예시</h2>
            <ol>
              {roster.slice(0, 5).map((racer, i) => (
                <li key={racer.id}>
                  <Rank index={i} /><RacerArt racer={racer} />{racer.name}
                  <span>{["선두", "+0.4m", "+1.2m", "+1.8m", "+2.1m"][i]}</span>
                </li>
              ))}
            </ol>
          </PixelPanel>
          <PixelPanel className={styles.sheet}>
            <h2 aria-live="polite"><RacerArt racer={racer} />{racer.name}<PixelBadge tone="action">선택</PixelBadge></h2>
            <Stats racer={racer} />
          </PixelPanel>
        </aside>
      </div>
      <PixelPanel className={styles.entries}>
        <h2><PixelIcon name="flag" />출전 레이서 (8종)<span>배당 예시</span></h2>
        <Cards selected={racer} onSelect={onSelect} />
      </PixelPanel>
      <div className={styles.options} role="group" aria-label="상황별 재생">
        <h3>상황별 재생</h3>
        {extras.map(key => (
          <PixelButton size="sm" key={key} onClick={() => run(key)} aria-current={selected === key}>
            {samples[key]}
          </PixelButton>
        ))}
        <PixelButton size="sm" onClick={() => last && play(last)} disabled={!last}>중복 신호</PixelButton>
      </div>
      <p className={styles.note}>개발용 예시 · 경기, 응원, 포인트는 실제 서비스에 반영되지 않습니다.</p>
    </section>
  );
}
