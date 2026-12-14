import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { RaceSnapshot } from "../race-lifecycle/snapshot";
import type { UpdateState } from "./controller";
import styles from "./update-notice.module.css";

export function DrainNotice({ race }: { race: RaceSnapshot }) {
  const finished = race.status === "RESULT" || race.status === "CANCELLED";
  return (
    <p className={styles.banner} role="status">
      <PixelIcon name="clock" size={20} />
      {race.status === "WAITING" ? "잠시 후 업데이트합니다."
        : finished ? "결과 안내 후 업데이트합니다." : "이번 경기 후 업데이트합니다."}
    </p>
  );
}

export function UpdateNotice({ state }: { state: UpdateState }) {
  const { draining, delaySeconds, manualLoad, retry } = state;
  return (
    <div className={styles.update}>
      <PixelIcon name="settings-cog" size={40} />
      <h2>{draining ? "업데이트 예정" : "경기장 업데이트 중"}</h2>
      {draining?.status === "RESULT" && <strong>
        {draining.roundNumber}라운드 우승 {draining.entries.find(e => e.racerId === draining.winnerRacerId)?.name}
      </strong>}
      {draining?.status === "CANCELLED" && <strong>{draining.roundNumber}라운드 취소 · 전액 환불 대상입니다.</strong>}
      <p>{manualLoad ? "업데이트가 끝났습니다. 새로고침해 주세요."
        : delaySeconds ? `연결이 지연되고 있습니다. ${delaySeconds}초 후 다시 시도합니다.`
          : "중계가 준비되면 자동으로 연결합니다."}</p>
      <PixelButton variant="default" onClick={retry}>{manualLoad ? "새로고침" : "지금 다시 연결"}</PixelButton>
    </div>
  );
}
