import { useState } from "react";
import type { ArenaFrame } from "./playback";
import styles from "./all-out.module.css";

type AllOutPhase = NonNullable<ArenaFrame["allOut"]>["kind"];
export type Refund = { scope: string; amount: number | null; streak: number };

type Banner = { phase: AllOutPhase; quiet: boolean };

// Restore the current text on join, without replaying its entrance.
export function useAllOut(active: boolean) {
  const [banner, setBanner] = useState<Banner>();
  if (!active && banner) setBanner(undefined);
  function drawBanner(sample: ArenaFrame | null, first: boolean) {
    const phase = sample?.allOut?.kind;
    if (phase !== banner?.phase) setBanner(phase && { phase, quiet: first });
  }
  return { banner, drawBanner };
}

export function AllOut({ banner: { phase, quiet }, refund, reduced, home = false }: {
  banner: Banner; refund?: Refund; reduced: boolean; home?: boolean;
}) {
  const out = phase === "allOut";
  const streak = refund?.streak ?? 0;
  return (
    <div className={styles.result} data-home={home} data-reduced={reduced || quiet} role="status" aria-atomic="true">
      <div key={phase} className={styles.banner} data-arena-banner={phase} data-phase={phase}>
        <strong>{out ? "ALL OUT!" : "NO WINNER"}</strong>
        <span>{out ? "전원 탈락" : "경기 무효"}</span>
        {!out && refund && <div className={styles.receipt}>
          {refund.amount === null ? "베팅 포인트 반환 처리 중" :
            <>베팅 포인트 반환 <b>+{refund.amount.toLocaleString("ko-KR")}P</b></>}
          <small>{streak > 0 ? streak + "연승 유지" : streak < 0 ? -streak + "연패 유지" : "연속 기록 없음"}</small>
        </div>}
      </div>
    </div>
  );
}
