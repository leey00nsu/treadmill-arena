import type { EditAction } from "@/shared/local-dev/access";
import { faultKinds, faultLifetime, feedDelay, type Fault, type FaultEdit, type FaultState } from "@/shared/local-dev/faults";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import styles from "./panel.module.css";

const labels: Record<Fault, string> = {
  stream: "SSE 차단", delay: `SSE·경기 조회 ${feedDelay / 1000}초 지연`,
  replay: "리플레이 실패", bet: "다음 베팅 응답 유실", review: "전광판 검수 오류",
};

export function FaultControls({ scope, nickname, faults, busy, change }: {
  scope: string; nickname: string; faults: FaultState; busy: boolean; change: (command: EditAction) => void;
}) {
  const send = (edit: FaultEdit) => change({ action: "fault", scope, ...edit });
  return <>
    <strong>{nickname} · 이 로그인 세션의 모든 탭</strong>
    <div className={styles.group}>
      {faultKinds.map(fault => {
        const until = faults[fault];
        return <PixelButton key={fault} size="sm" disabled={busy} aria-pressed={!!until}
          onClick={() => send({ mode: until ? "disable" : "enable", fault })}>
          {labels[fault]}{until && " 해제"}
        </PixelButton>;
      })}
      <PixelButton size="sm" disabled={busy || !Object.keys(faults).length}
        onClick={() => send({ mode: "clear" })}>전체 해제</PixelButton>
      <PixelButton className={styles.danger} size="sm" disabled={busy} onClick={() => send({ mode: "expire" })}>세션 즉시 만료</PixelButton>
    </div>
    <span>각 장애는 실제 {faultLifetime / 1000}초 후 해제됩니다. 베팅은 접수 후 응답만 한 번 유실됩니다.
      세션 만료 후 계정 탭에서 기존 계정을 다시 선택하세요.</span>
  </>;
}
