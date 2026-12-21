import type { AdminCategory, AdminLog, AdminTotals } from "@/entities/admin/types";
import { formatDailyRound } from "@/shared/daily-round";
import { kst, points } from "./client";
import styles from "./dashboard.module.css";

export const labels: Record<AdminCategory, string> = {
  race: "경기", user: "사용자", points: "포인트", achievement: "업적", usage: "이용 내역", system: "시스템",
};

const results: Record<string, string> = {
  SUCCESS: "성공", PREPARATION_FAILED: "준비 실패", PREPARATION_TIMEOUT: "준비 시간 초과",
  WON: "적중", LOST: "실패", REFUNDED: "환급", DRAW: "무승부",
  WEB: "웹 서버", RUNNER: "경기 실행기", ATTEMPT_1: "1차 실패", ATTEMPT_2: "2차 실패",
  TIMEOUT_1: "1차 시간 초과", TIMEOUT_2: "2차 시간 초과",
  RACE: "경기", SETTLEMENT: "정산", ACHIEVEMENTS: "업적", SPECTATORS: "관전",
  MARQUEE: "전광판", RETENTION: "기록 정리",
};

function actionValue(value: number | boolean) {
  return typeof value === "number" ? points(value) : value ? "ON" : "OFF";
}

export function RecordRow({ item, ledger }: { item: AdminLog; ledger: boolean }) {
  const { occurredAt, category, nickname, userId, detail, ledgerId } = item;
  const { amount, action, balanceAfter, scheduledAt } = detail;
  const at = kst(occurredAt);
  const result = results[item.result] ?? item.result;
  const summary = [
    formatDailyRound(item),
    nickname || userId, detail.itemName, detail.achievementName, item.summary,
    detail.resultReason === "ALL_OUT" && "전원 탈락 · 경기 무효",
    detail.winnerRacerId && detail.winnerRacerId + " 우승",
  ].filter(Boolean).join(" · ");

  return <details data-key={item.key} data-category={category}>
    <summary>
      <time dateTime={occurredAt}>{at.slice(5, 10)} {at.slice(11)}</time>
      {!ledger && <b>[{labels[category]}]</b>}
      <span>{summary}</span>
      <strong className={amount != null && amount < 0 && ledger ? styles.debit : undefined}>
        {amount != null ? points(amount, true) : result}
      </strong>
      {ledger && balanceAfter != null && <small>잔액 {points(balanceAfter)}</small>}
    </summary>
    <div className={styles.detail}>
      <p>발생 {at} (KST) · {result}{scheduledAt && " · 예정 " + kst(scheduledAt) + " (KST)"}</p>
      {userId && <p>회원 ID {userId}</p>}
      {detail.racerId && <p>응원 레이서 {detail.racerId}</p>}
      {detail.count != null && <p>기록 {detail.count.toLocaleString("ko-KR")}건</p>}
      {detail.achievementId && <p>업적 ID {detail.achievementId}</p>}
      {ledgerId && <p>원장 #{ledgerId}{balanceAfter != null && " · 처리 후 잔액 " + points(balanceAfter)}</p>}
      {action && <>
        <p>사유 {action.reason}</p>
        <p>처리자 {action.actorId} · {kst(action.occurredAt)} (KST)</p>
        <p>{actionValue(action.before)} → {actionValue(action.after)} · 조치 ID {action.id}</p>
      </>}
    </div>
  </details>;
}

export function Totals({ totals }: { totals: AdminTotals }) {
  const { issued, spent, byType, bets, payouts, refunds, adminCredit, adminDebit, net } = totals;
  const largest = Math.max(Number(issued), Number(spent), 1);
  return <>
    <div className={styles.money}>
      {([
        ["총 발행", issued, "출석 " + points(byType.DAILY) + " · 구제 " + points(byType.RELIEF)],
        ["총 소비", spent, "상점 " + points(byType.COLLECTION_PURCHASE) + " · 확성기 " +
          points(byType.GOLDEN_CHEER) + " · 전광판 " + points(byType.MARQUEE_PURCHASE)],
      ] as const).map(([label, value, breakdown]) => <article key={label}>
        <small>{label}</small>
        <strong>{points(value)}</strong>
        <div className={styles.meter}><div style={{ width: 100 * Number(value) / largest + "%" }} /></div>
        <p>{breakdown}</p>
      </article>)}
    </div>
    <div className={styles.line}>
      <span>베팅 {points(-BigInt(bets))}</span>
      <span>정산 지급 {points(payouts, true)}</span>
      <span>환급 {points(refunds, true)}</span>
      <span>관리자 지급 {points(adminCredit, true)}</span>
      <span>관리자 차감 {points(-BigInt(adminDebit))}</span>
      {byType.LOCAL_ADJUSTMENT != null && <span>개발 조정 순변동 {points(byType.LOCAL_ADJUSTMENT, true)}</span>}
      {byType.UNKNOWN != null && <span>미등록 거래 순변동 {points(byType.UNKNOWN, true)}</span>}
      <b className={styles.gold}>잔액 총변동 {points(net, true)}</b>
    </div>
    <p>정산 지급은 원금과 무승부를 포함합니다. 환급은 경기 취소·무효 {points(byType.REFUND)} · 전광판 {points(byType.MARQUEE_REFUND)}
      {byType.LOCAL_GOLDEN_REFUND != null && <> · 황금 확성기 미송출 {points(byType.LOCAL_GOLDEN_REFUND)}</>}입니다.</p>
  </>;
}
