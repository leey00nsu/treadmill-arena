import { useState } from "react";
import { MAX_SPECTATORS, type CrowdAction } from "@/shared/local-dev/crowd";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { CrowdStatus } from "./crowd.server";
import { intervals, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function CrowdControls({ status, busy, change }: {
  status: CrowdStatus; busy: boolean; change: (action: CrowdAction) => void;
}) {
  const [value, setValue] = useState("30");
  const [intervalMs, setIntervalMs] = useState(0);
  const count = /^\d+$/.test(value) ? Number(value) : NaN;
  const valid = count >= 0 && count <= MAX_SPECTATORS;
  const running = status.pending > 0;
  const disabled = busy || running;
  return <>
    <strong>가상 {status.online} / {status.size}명</strong>
    <span>좌석 {Math.min(status.total, status.capacity)} / {status.capacity} · 대기 {Math.max(0, status.total - status.capacity)}명</span>
    <div className={styles.group}>
      <PanelInput label="인원" type="number" min={0} max={MAX_SPECTATORS} value={value}
        onChange={event => setValue(event.target.value)} />
      <PixelButton variant="default" size="sm" disabled={disabled || !valid || count === status.size}
        onClick={() => change({ action: "crowd", op: "resize", count })}>계정 수 적용</PixelButton>
      <span>최대 {MAX_SPECTATORS}명 · 신규 100P · 축소 시 계정 보존</span>
    </div>
    <div className={styles.group}>
      <PanelSelect label="입퇴장 간격" value={intervalMs} onChange={setIntervalMs}
        options={intervals("즉시", [500, 1000, 3000])} />
      {(["enter", "leave"] as const).map(op =>
        <PixelButton variant={op === "enter" ? "default" : "secondary"} key={op} size="sm" disabled={disabled || !valid || !count}
          onClick={() => change({ action: "crowd", op, count, intervalMs })}>{op === "enter" ? "입장" : "퇴장"}</PixelButton>)}
      <PixelButton size="sm" disabled={disabled || status.total >= status.capacity}
        onClick={() => change({ action: "crowd", op: "fill" })}>가득 채우기</PixelButton>
      <PixelButton size="sm" disabled={busy}
        onClick={() => change({ action: "crowd", op: "clear" })}>전체 퇴장</PixelButton>
    </div>
    {running && <div className={styles.group}>
      <span>순차 대기 {status.pending}명</span>
      <PixelButton size="sm" disabled={busy} onClick={() => change({ action: "crowd", op: status.paused ? "resume" : "pause" })}>
        {status.paused ? "재개" : "일시정지"}
      </PixelButton>
      <PixelButton size="sm" disabled={busy} onClick={() => change({ action: "crowd", op: "stop" })}>중지</PixelButton>
    </div>}
    {status.error && <span role="alert">{status.error}</span>}
  </>;
}
