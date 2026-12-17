import { useState } from "react";
import {
  activities, arenaPresets, dataPresets, personalities, type Activity, type ArenaPreset,
} from "@/shared/local-dev/automation";
import type { PanelAction } from "@/shared/local-dev/access";
import type { DataPreset } from "@/shared/local-dev/data";
import type { EditorState } from "./editor.server";
import { MAX_SPECTATORS } from "@/shared/local-dev/crowd";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { CrowdStatus } from "./crowd.server";
import { choices, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

const descriptions = {
  new: "새 일반 계정을 만들어 전환합니다. 기존 계정은 보존됩니다.",
  rich: "현재 테스트 계정 잔액을 10,000P로 설정합니다.",
  broke: "현재 테스트 계정 잔액을 0P로 설정합니다.",
  achievement: "단골손님 6/7일 · 다음 실제 출석으로 달성합니다.",
  ranking: "준비 전적을 2패 후 8승으로 교체합니다. 실제 전적은 유지됩니다.",
};

export function AutomationControls({ status, editor, canCreate, busy, change }: {
  editor: EditorState | null; canCreate: boolean;
  status: CrowdStatus; busy: boolean; change: (action: PanelAction) => void;
}) {
  const { revision, pending, last } = status.automation;
  const [preset, setPreset] = useState<ArenaPreset | DataPreset>("normal");
  const data = Object.hasOwn(dataPresets, preset) ? preset as DataPreset : null;
  function applyPreset() {
    if (!data) change({ action: "automation", revision, op: "preset", preset: preset as ArenaPreset });
    else if (data === "new") change({ action: "create", role: "user" });
    else if (editor) change({ action: "data", scope: editor.scope, mode: "preset", preset: data });
  }
  const [activity, setActivity] = useState<Activity>("bet");
  const [value, setValue] = useState("10");
  const [chances, setChances] = useState(["20", "60", "100"]);
  const [repeat, setRepeat] = useState(false);
  const [next, setNext] = useState(false);
  const count = Number(value), rates = chances.map(Number);
  const limit = activity === "ad" ? 10 : MAX_SPECTATORS;
  const valid = Number.isInteger(count) && count >= 1 && count <= limit &&
    chances.every(n => /^\d+$/.test(n) && +n <= 100);
  return <>
    <strong>가상 관중 {status.online}명 입장</strong>
    {pending ? <div className={styles.group}>
      <strong>{pending.preset ? arenaPresets[pending.preset] : activities[pending.settings.activity]}</strong>
      <span>{pending.paused ? "일시정지" : pending.next ? "다음 경기 대기" : "실행 대기"} · 예약 {pending.count}명
        {pending.settings.repeat && " · 매 경기 반복"}</span>
      {!pending.preset && <span>성향별 참여율 {pending.settings.rates.join(" / ")}% · 대상 {pending.members}명</span>}
      <PixelButton size="sm" disabled={busy} onClick={() => change({
        action: "automation", revision, op: pending.paused ? "resume" : "pause",
      })}>{pending.paused ? "재개" : "일시정지"}</PixelButton>
      <PixelButton size="sm" disabled={busy} onClick={() => change({ action: "automation", revision, op: "stop" })}>
        중지
      </PixelButton>
      <span>중지하면 예약만 폐기합니다. 입장과 접수된 거래는 유지됩니다.</span>
    </div> : <>
      <div className={styles.group}>
        <PanelSelect wide label="프리셋" value={preset} onChange={setPreset} options={[
          ...choices(arenaPresets), ...choices(dataPresets).map(option => ({ ...option, badge: "데이터 준비" })),
        ]} />
        <PixelButton variant="default" size="sm" disabled={busy || (data === "new" ? !canCreate : !!data && !editor)}
          onClick={applyPreset}>프리셋 실행</PixelButton>
        <span>{!data ? "입장 인원을 맞추고 부족한 계정은 생성합니다. 마감 시 다음 경기로 예약합니다." :
          data === "new" && !canCreate ? "계정 탭에서 로그인 상태를 확인하세요." :
          data !== "new" && !editor ? "계정 탭에서 테스트 계정으로 로그인하세요." : descriptions[data]}</span>
        {data && editor && <span role="status">현재 {editor.points.toLocaleString("ko-KR")}P · {editor.data.wins}승 {editor.data.losses}패
          · 단골손님 {editor.data.goals.find(goal => goal.id === "weekly")?.current}/7일</span>}
      </div>
      <div className={styles.group}>
        <PanelSelect label="자동 행동" value={activity} onChange={setActivity} options={choices(activities)} />
        <PanelInput label="최대 인원" type="number" min={1} max={limit} value={value}
          onChange={e => setValue(e.target.value)} />
        <PanelSelect label="자동 참여 시작" value={next} onChange={setNext}
          options={[{ value: false, label: "가능한 첫 경기" }, { value: true, label: "다음 경기부터" }]} />
        <PanelSelect label="자동 참여 반복" value={repeat} onChange={setRepeat}
          options={[{ value: false, label: "한 번" }, { value: true, label: "매 경기 반복" }]} />
        <div className={styles.rates} role="group" aria-label="입장한 계정의 성향별 참여율">
          {personalities.map((label, i) => <PanelInput key={label} label={label + " (%)"} type="number" min={0} max={100}
            value={chances[i]} onChange={e => setChances(chances.map((n, j) => i === j ? e.target.value : n))} />)}
        </div>
        <PixelButton variant="default" size="sm" disabled={busy || !valid || !status.online} onClick={() => change({
          action: "automation", revision, op: "start", activity, count, rates, repeat, next,
        })}>자동 참여 시작</PixelButton>
      </div>
    </>}
    {last && <span role="status">#{last.round} {activities[last.activity]} · {last.missed ? "기한 경과로 건너뜀"
      : last.accepted === undefined ? (status.error ? "결과 확인 필요" : "처리 중")
      : !last.requested ? "참여 대상 없음" : `접수 ${last.accepted} / ${last.requested ?? 0}건`}
      {!!last.shortage && ` · ${last.shortage}명 부족`}</span>}
    {status.error && <span role="alert">{status.error}</span>}
  </>;
}
