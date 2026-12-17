import { useState } from "react";
import { resetTargets, type Preview, type ResetAction, type ResetTarget } from "@/shared/local-dev/reset";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { choices, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function ResetControls({ nickname, busy, change }: {
  nickname?: string; busy: boolean; change: (action: ResetAction) => Promise<Preview | undefined>;
}) {
  const [target, setTarget] = useState<ResetTarget>(nickname ? "self" : "spectators");
  const [preview, setPreview] = useState<Preview>();
  const [value, setValue] = useState("");
  const all = target === "all";
  function cancel() {
    setValue("");
    setPreview(undefined);
  }
  return <>
    <div className={styles.group}>
      <PanelSelect label="초기화 범위" value={target} disabled={busy} onChange={value => {
        cancel();
        setTarget(value);
      }} options={choices(resetTargets).map(option => ({ ...option, disabled: option.value === "self" && !nickname }))} />
      {target === "self" && <span>{nickname} · 모든 세션 종료 후 같은 역할의 새 계정으로 전환</span>}
      {target === "spectators" && <span>보관 중인 가상 계정도 초기화 · 현재 인원 수만큼 새 계정 준비</span>}
      {all && <strong className={styles.warning}>Google 계정 포함 · 모든 계정과 세션, 게임 기록, 리플레이 영구 삭제</strong>}
      {!preview && <PixelButton size="sm" disabled={busy}
        onClick={async () => setPreview(await change({ action: "reset", target, op: "preview" }))}>영향 범위 확인</PixelButton>}
    </div>
    {preview ? <>
      <div className={styles.group}>
        {!all && !!preview.unresolved && <strong className={styles.warning}>종료 경기 확성기 송출 미확인 {preview.unresolved}건 · 자동 환급 없이 이전 계정과 거래 내역 보존</strong>}
        <strong>{preview.database} · 127.0.0.1:{preview.port}</strong>
        <span>대상 {preview.accounts}명 · 세션 {preview.sessions}개 · 원장 {preview.entries}건 {all ? "삭제" : "보존"}</span>
        {all && <span>경기 {preview.races}건 · 리플레이 폴더 {preview.replays}개 삭제 · 실행기 재시작 후 1라운드</span>}
        <span>리플레이 {all ? "삭제" : "유지"} · {preview.root}</span>
      </div>
      <div className={styles.group}>
        <span>{new Date(preview.expires).toLocaleTimeString("ko-KR", { hour12: false })}까지 유효</span>
        {all && <PanelInput label="‘전체 삭제’ 입력" autoComplete="off" value={value} disabled={busy}
          onChange={e => setValue(e.target.value)} />}
        <PixelButton size="sm" disabled={busy} onClick={cancel}>취소</PixelButton>
        <PixelButton size="sm" className={styles.danger} disabled={busy || (all && value !== "전체 삭제")} onClick={() => {
          cancel();
          void change({ action: "reset", op: "confirm", target, confirmation: preview.confirmation });
        }}>{resetTargets[target]} {all ? "영구 삭제" : "초기화"}</PixelButton>
      </div>
    </> : <span>{all ? "스키마·기본 레이서·환경 설정은 유지됩니다. 삭제 후 되돌릴 수 없습니다." :
      "정산 이력과 원장은 이전 계정에 남습니다. 데이터 유지 퇴장은 관중, 대기 광고 취소는 전광판에서 실행하세요."}</span>}
  </>;
}
