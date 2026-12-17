import { useState } from "react";
import { fieldSize, type Lineup, type LineupAction } from "@/shared/local-dev/lineup";
import { trackPresets, type TrackPreset } from "@/shared/replay/track";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { trackNames } from "../race-preview/contract";
import type { LineupStatus } from "./lineup.server";
import { choices, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export const scenarioNames = { normal: "일반 경기", cancel: "강제 취소", allOut: "강제 전원 탈락" };

export function LineupControls({ status, raceId, busy, change }: {
  status: LineupStatus; raceId: string; busy: boolean; change: (command: LineupAction) => void;
}) {
  const { candidates, current, pending, trackVersion } = status;
  const [track, setTrack] = useState(current.track);
  const [lanes, setLanes] = useState(current.lanes);
  const [seed, setSeed] = useState(String(current.seed));
  const [scenario, setScenario] = useState(current.scenario);
  const reserve = (lineup: Lineup) => change({ action: "lineup", op: "reserve", raceId, lineup });
  const valid = /^\d{1,10}$/.test(seed) && Number(seed) <= 0xffffffff;
  function setPreset(preset: TrackPreset) {
    setTrack(preset);
    const spare = candidates.map(racer => racer.id).filter(id => !lanes.includes(id));
    setLanes([...lanes, ...spare].slice(0, fieldSize(preset, candidates.length)));
  }
  function swap(index: number, id: string) {
    setLanes(lanes.map((lane, i) => i === index ? id : lane === id ? lanes[index] : lane));
  }
  const describe = (lineup: Lineup, version: number) =>
    `${trackNames[lineup.track]} v${version} · 시드 ${lineup.seed} · ${scenarioNames[lineup.scenario]}`;
  return <>
    <strong>현재 · {describe(current, trackVersion)}</strong>
    {pending ? <>
      <span role="status">다음 경기 예약 · {describe(pending.lineup, pending.trackVersion)}</span>
      <span>{pending.lineup.lanes.map(id => candidates.find(r => r.id === id)?.name ?? id).join(" → ")}</span>
      <PixelButton size="sm" disabled={busy}
        onClick={() => change({ action: "lineup", op: "clear", raceId, reservationId: pending.requestId })}>예약 해제</PixelButton>
    </> : <>
      <div className={styles.group}>
        <PanelSelect label="트랙" value={track} onChange={setPreset}
          options={trackPresets.map(value => ({ value, label: trackNames[value] }))} />
        <PanelInput label="시드" inputMode="numeric" value={seed} aria-invalid={!valid} onChange={e => setSeed(e.target.value)} />
        <PanelSelect label="결과" value={scenario} onChange={setScenario} options={choices(scenarioNames)} />
        {!valid && <span role="alert">시드는 0~4294967295 사이 정수입니다.</span>}
      </div>
      <div className={styles.lanes}>
        {lanes.map((id, index) => <PanelSelect key={index} label={`${index + 1}번 레인`} value={id}
          onChange={value => swap(index, value)}
          options={candidates.map(r => ({ value: r.id, label: r.name }))} />)}
      </div>
      <span>이미 출전하는 레이서를 고르면 레인을 맞바꿉니다. 예약은 다음 한 경기에만 적용됩니다.</span>
      <PixelButton variant="default" size="sm" disabled={busy || !valid}
        onClick={() => reserve({ track, lanes, seed: Number(seed), scenario })}>다음 경기 예약</PixelButton>
      <PixelButton size="sm" disabled={busy} onClick={() => change({ action: "lineup", op: "repeat", raceId })}>현재 조건 그대로 재실행</PixelButton>
    </>}
  </>;
}
