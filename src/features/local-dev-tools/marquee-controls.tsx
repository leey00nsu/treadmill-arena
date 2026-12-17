import { useState } from "react";
import { MAX_SPECTATORS } from "@/shared/local-dev/crowd";
import { marqueePhrases, reviewModes, type MarqueeAction, type ReviewMode } from "@/shared/local-dev/marquee";
import { MARQUEE_DURATION_MS, MARQUEE_PRICE } from "@/shared/marquee";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { CrowdStatus } from "./crowd.server";
import { REVIEW_DELAY_MS } from "./marquee";
import { choices, intervals, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function MarqueeControls({ status, busy, change }: {
  status: CrowdStatus; busy: boolean; change: (action: MarqueeAction) => void;
}) {
  const [value, setValue] = useState("10");
  const [phrase, setPhrase] = useState<number | "cycle">("cycle");
  const [review, setReview] = useState<ReviewMode>("approve");
  const [intervalMs, setIntervalMs] = useState(0);
  const [selected, setSelected] = useState("");
  const { last, orders } = status.marquee;
  const waiting = orders.filter(order => order.status === "WAITING");
  const active = orders.find(order => order.status === "ACTIVE");
  const target = waiting.find(order => order.id === selected);
  const count = Number(value);
  const valid = Number.isInteger(count) && count > 0 && count <= MAX_SPECTATORS;

  function submit() {
    if (review === "paid") {
      setReview("approve");
      if (!window.confirm(`실제 유료 검수를 최대 ${count}건 요청합니다. 승인 시 각 계정에서 ${MARQUEE_PRICE}P가 차감됩니다. 진행할까요?`)) return;
    }
    change({ action: "marquee", op: "submit", count, phrase, review, intervalMs });
  }

  return <>
    <strong>입장 {status.online}명</strong>
    <span>건당 {MARQUEE_PRICE}P · {MARQUEE_DURATION_MS / 1000}초</span>
    <div className={styles.group}>
      <PanelInput label="신청 인원" type="number" min={1} max={MAX_SPECTATORS} value={value}
        onChange={e => setValue(e.target.value)} />
      <PanelSelect wide label="전광판 문구" value={phrase} onChange={setPhrase} options={[
        { value: "cycle", label: `준비 문구 ${marqueePhrases.length}종 순환` },
        ...marqueePhrases.map((label, value) => ({ value, label })),
      ]} />
      <PanelSelect label="신청 간격" value={intervalMs} onChange={setIntervalMs}
        options={intervals("즉시 신청", [500, 1000, 3000, 5000])} />
      <PanelSelect label="검수 모드" value={review} onChange={setReview} options={choices(reviewModes)} />
      {review === "delay" && <span>{REVIEW_DELAY_MS / 1000}초 후 미결제 종료</span>}
      <PixelButton size="sm" variant={review === "paid" ? "secondary" : "default"}
        className={review === "paid" ? styles.danger : undefined} disabled={busy || !valid || !status.online || !!last?.pending} onClick={submit}>
        {review === "paid" ? "유료 검수 신청" : "전광판 신청"}
      </PixelButton>
    </div>
    {last && <div role="status" className={styles.group}>
      <strong>{reviewModes[last.review]} · 접수 {last.accepted} / {last.requested}건</strong>
      {!!last.pending && <span>처리 중 {last.pending}건</span>}
      {!!last.shortage && <span>{last.shortage}명 부족</span>}
      {!!last.departed && <span>연결 종료 {last.departed}명</span>}
      {!!last.poor && <span>잔액 부족 {last.poor}명</span>}
      {!!last.rejected && <span>반려 {last.rejected}건</span>}
      {!!last.delayed && <span>검수 지연 {last.delayed}건 · 미결제</span>}
      {!!last.failed && <span>검수 오류 {last.failed}건 · 미결제</span>}
      {!!last.limited && <span>검수 한도 초과 {last.limited}건</span>}
    </div>}
    <div className={styles.group}>
      <strong>가상 관중 대기 {waiting.length}건</strong>
      {active && <span>송출 중 · {active.nickname} · {active.message}</span>}
      {!!waiting.length && <>
        <PanelSelect wide label="대기 광고" value={target?.id ?? ""} onChange={setSelected} options={[
          { value: "", label: "취소할 광고 선택" },
          ...waiting.map(o => ({ value: o.id, label: `${o.position}번 · ${o.nickname} · ${o.message}` })),
        ]} />
        <PixelButton size="sm" disabled={busy || !target?.online}
          onClick={() => target && change({ action: "marquee", op: "cancel", orderId: target.id })}>
          대기 취소 · {MARQUEE_PRICE}P 반환
        </PixelButton>
        {target && !target.online && <span>해당 관중이 재입장하면 취소할 수 있습니다.</span>}
      </>}
    </div>
    {status.error && <span role="alert">{status.error}</span>}
  </>;
}
