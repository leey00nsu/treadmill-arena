"use client";

import { RacerThumbnail } from "@/entities/racer/thumbnail";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { viewingSecondsAtTick } from "@/shared/replay/timing";
import { trackNames, type PreviewOptions } from "./contract";
import {
  advanceClock, decodeRecording, playbackDuration, requestRace, sampleRace, type RaceSample, type Recording,
} from "./playback";
import type { createScene } from "./scene";
import styles from "./race-preview.module.css";

type Scene = ReturnType<typeof createScene>;
type Session = {
  status: "loading" | "error";
  message: string;
} | {
  status: "ready";
  recording: Recording;
  scene: Scene;
};

const icons = {
  calculate: "M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6",
  camera: "M3 8h4l2-3h6l2 3h4v12H3z M16 14a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  cube: "M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5M12 12v10",
  replay: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
  play: "M7 4v16l13-8Z",
  pause: "M6 5h3v14H6zm9 0h3v14h-3z",
  previous: "M6 5v14M18 5l-9 7 9 7",
  next: "M18 5v14M6 5l9 7-9 7",
  speed: "M3 17a10 10 0 0 1 18 0M12 16l5-7M11 16h2",
  incline: "M3 18h18V5zM12 18l-2-5",
  trophy: "M7 4h10v6a5 5 0 0 1-10 0zM7 6H3q0 7 5 7m9-7h4q0 7-5 7M12 15v5m-4 0h8",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill={name === "play" || name === "pause" ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

function Standings({ recording, frame }: { recording: Recording; frame: RaceSample }) {
  const rows = [
    ...(!frame.ended ? frame.survivors.map((racerId) => ({ racerId, rank: null, eliminatedAtTick: null })) : []),
    ...frame.rankings,
  ];
  return (
    <aside className={styles.standings} aria-label="레이서 순위">
      <div className={styles.rankHeader}>
        <h2>{frame.ended ? "최종 순위" : "출전 레이서"}</h2>
        <span>생존 <b>{frame.survivors.length}</b> / {recording.models.length}</span>
      </div>
      <ol>
        {rows.map(({ racerId, rank, eliminatedAtTick }) => {
          const model = recording.models.find(({ id }) => id === racerId)!;
          return (
            <li key={racerId} className={rank === 1 ? styles.winner : undefined}>
              <strong>{rank ? `${rank}위` : <span className={styles.dot} />}</strong>
              <RacerThumbnail id={racerId} src={model.thumbnailUrl} size={38} className={styles.art} />
              <b>{model.name}</b>
              <div className={styles.outcome}>
                {rank === 1 && <span className={styles.gold}><Icon name="trophy" />우승</span>}
                {rank !== 1 && eliminatedAtTick === null && <span className={styles.active}>생존</span>}
                {eliminatedAtTick !== null && (
                  <span className={styles.out}>탈락 {viewingSecondsAtTick(eliminatedAtTick, recording.replay.overtimePlaybackRate).toFixed(2)}초
                    <small>{eliminatedAtTick}틱</small>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}

function Player({ recording, scene, options }: { recording: Recording; scene: Scene; options: PreviewOptions }) {
  const [clock, setClock] = useState({ elapsed: 0, playing: true });
  const [rate, setRate] = useState(1);
  const [colliders, setColliders] = useState(false);
  const { elapsed, playing } = clock;
  const { replay } = recording;
  const duration = replay.viewingDurationSeconds;
  const stopAt = playbackDuration(recording);
  const complete = elapsed >= stopAt;
  const seconds = Math.min(elapsed, duration);
  const overtimeStart = replay.overtimeStartTick;
  const frame = useMemo(() => sampleRace(recording, elapsed), [recording, elapsed]);

  useLayoutEffect(() => {
    scene.show(frame, colliders);
  }, [scene, frame, colliders]);

  useEffect(() => {
    if (!playing) return;
    let previous = performance.now();
    let id: number;
    function advance(now: number) {
      const delta = Math.max(0, now - previous) * rate / 1000;
      previous = now;
      setClock((current) => advanceClock(current, delta, stopAt));
      id = requestAnimationFrame(advance);
    }
    id = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(id);
  }, [playing, rate, stopAt]);

  function seek(seconds: number) {
    setClock({ elapsed: seconds, playing: false });
  }

  function step(direction: -1 | 1) {
    const tick = direction < 0 ? Math.ceil(frame.tick) - 1 : Math.floor(frame.tick) + 1;
    seek(viewingSecondsAtTick(Math.max(0, Math.min(replay.endTick, tick)), replay.overtimePlaybackRate));
  }

  const winner = frame.ended && recording.models.find((model) => model.id === frame.rankings[0].racerId);
  const playLabel = playing ? "일시정지" : complete ? "처음부터 재생" : "재생";
  return (
    <>
      <div className={styles.overlay}>
        <div className={styles.readout}>
          <div>
            <strong>{trackNames[options.track]}</strong>
            <span>{frame.ended ? "종료" : playing ? "재생 중" : "일시정지"}</span>
            {frame.overtime && !frame.ended && <span>연장 ×{replay.overtimePlaybackRate}</span>}
          </div>
          <div>
            <span><Icon name="speed" />벨트 <b>{frame.speed.toFixed(2)} m/s</b></span>
            <span><Icon name="incline" />경사 <b>{frame.incline.toFixed(2)}°</b></span>
          </div>
        </div>
        {winner && <div role="status" className={styles.finish}><Icon name="trophy" />{winner.name} 우승</div>}
        <div className={styles.tools}>
          <span>드래그로 회전 · 휠이나 두 손가락으로 확대</span>
          <button type="button" aria-pressed={colliders} onClick={() => setColliders(!colliders)}>
            <Icon name="cube" />콜라이더
          </button>
          <button type="button" onClick={() => scene.reset()}><Icon name="camera" />시점 복귀</button>
        </div>
      </div>
      <div className={styles.player}>
        <div className={styles.time}>
          <div><b>{seconds.toFixed(2)}</b> / {duration.toFixed(2)}초</div>
          {overtimeStart !== null && (
            <button type="button" onClick={() => seek(viewingSecondsAtTick(overtimeStart, replay.overtimePlaybackRate))}>
              연장 시작으로
            </button>
          )}
          <span>물리 {Math.floor(frame.tick)}틱</span>
        </div>
        <input className={styles.seek} aria-label="관전 시간" aria-valuetext={`${seconds.toFixed(2)}초`}
          type="range" min={0} max={duration} value={seconds} step="any"
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          style={{ background: `linear-gradient(to right, #b9fb69 ${100 * seconds / duration}%, #405572 0) center / 100% 5px no-repeat` }} />
        <div className={styles.transport}>
          <button type="button" aria-label="이전 틱" title="이전 틱" onClick={() => step(-1)} disabled={seconds === 0}>
            <Icon name="previous" />
          </button>
          <button type="button" className={styles.primary} aria-label={playLabel} title={playLabel}
            onClick={() => setClock({ playing: !playing, elapsed: complete ? 0 : elapsed })}>
            <Icon name={playing ? "pause" : "play"} />
          </button>
          <button type="button" aria-label="다음 틱" title="다음 틱" onClick={() => step(1)} disabled={frame.ended}>
            <Icon name="next" />
          </button>
          <div className={styles.rates} role="group" aria-label="재생 속도">
            {[0.5, 1, 2].map((speed) => (
              <button type="button" key={speed} aria-pressed={rate === speed} onClick={() => setRate(speed)}>{speed}×</button>
            ))}
          </div>
          <button type="button" aria-label="다시 보기" title="다시 보기" className={styles.replay}
            onClick={() => setClock({ playing: true, elapsed: 0 })}>
            <Icon name="replay" /><span>다시 보기</span>
          </button>
        </div>
      </div>
      <Standings recording={recording} frame={frame} />
    </>
  );
}

function RaceSession({ options, start }: { options: PreviewOptions; start: (options: PreviewOptions) => void }) {
  const [selection, setSelection] = useState(options);
  const [session, setSession] = useState<Session>({ status: "loading", message: "서버에서 경주를 계산하고 있습니다." });
  const host = useRef<HTMLDivElement>(null);
  const loading = session.status === "loading";

  useEffect(() => {
    const abort = new AbortController();
    let scene: Scene | undefined;
    function fail(message: string) {
      if (abort.signal.aborted) return;
      abort.abort();
      scene?.dispose();
      setSession({ status: "error", message });
    }
    async function prepare() {
      // 개발 모드에서 즉시 정리되는 첫 이펙트는 서버 호출을 시작하지 않는다.
      await Promise.resolve();
      if (abort.signal.aborted) return;
      let failure = "서버에서 경주 결과를 받지 못했습니다.";
      try {
        const response = await requestRace(options, abort.signal);
        if (abort.signal.aborted) return;
        failure = "리플레이를 읽거나 경주 결과와 낙하 기록을 대조하지 못했습니다.";
        const recording = await decodeRecording(options, response);
        if (abort.signal.aborted) return;
        failure = "3D 화면을 불러오지 못했습니다.";
        const { createScene } = await import("./scene");
        if (abort.signal.aborted) return;
        failure = "3D 화면을 열 수 없습니다. 브라우저의 WebGL 2 지원과 하드웨어 가속 설정을 확인해 주세요.";
        scene = createScene(host.current!, recording, () => fail("WebGL 연결이 끊어졌습니다."));
        failure = "레이서의 3D 모델을 불러오지 못했습니다.";
        setSession({ status: "loading", message: "트랙과 3D 모델을 불러오고 있습니다." });
        await scene.load();
        if (!abort.signal.aborted) setSession({ status: "ready", recording, scene });
      } catch {
        fail(failure);
      }
    }
    void prepare();
    return () => {
      abort.abort();
      scene?.dispose();
    };
  }, [options]);

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <div className={styles.title}>
            <svg aria-hidden="true" width="36" height="32" viewBox="0 0 36 32" fill="currentColor">
              <path d="M0 27 11 5h6L6 27zm10 0L21 5h6L16 27zm10 0L31 5h5L25 27z" />
            </svg>
            <h1>경주 리플레이</h1><span>개발용</span>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); if (!loading) start(selection); }}>
            <select aria-label="트랙 선택" disabled={loading} value={selection.track}
              onChange={(event) => setSelection({ track: event.target.value as PreviewOptions["track"], layout: "default" })}>
              {Object.entries(trackNames).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
            </select>
            <label>
              <input type="checkbox" disabled={loading || selection.track !== "STANDARD"}
                checked={selection.layout === "overtime"}
                onChange={(event) => setSelection({ ...selection, layout: event.target.checked ? "overtime" : "default" })} />
              연장 예시
            </label>
            <button type="submit" className={styles.primary} disabled={loading}><Icon name="calculate" />다시 계산</button>
          </form>
        </header>
        <section className={styles.inspector} aria-label="3D 경주 검사" aria-busy={loading}>
          <div className={styles.viewport} ref={host} role="img" aria-label="경주 트랙과 레이서의 이동 및 낙하 장면" />
          {session.status === "ready" ? (
            <Player recording={session.recording} scene={session.scene} options={options} />
          ) : (
            <div className={styles.notice} role={loading ? "status" : "alert"}>
              {loading && <div className={styles.spinner} />}
              <p>{session.message}</p>
              {!loading && <button type="button" className={styles.primary} onClick={() => start(options)}>다시 시도</button>}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export function RacePreview() {
  const [run, setRun] = useState<{ id: number; options: PreviewOptions }>({
    id: 0, options: { track: "STANDARD", layout: "default" },
  });
  return <RaceSession key={run.id} options={run.options} start={(options) => setRun({ id: run.id + 1, options })} />;
}
