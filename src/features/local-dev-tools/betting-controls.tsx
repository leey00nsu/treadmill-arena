import { useState } from "react";
import { stakes, type BetAction, type BetOrder, type Distribution, type Stake } from "@/shared/local-dev/betting";
import { MAX_SPECTATORS } from "@/shared/local-dev/crowd";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import type { CrowdStatus } from "./crowd.server";
import { choices, PanelInput, PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

export function BettingControls({ status, busy, change }: {
  status: CrowdStatus; busy: boolean; change: (action: BetAction) => void;
}) {
  const { race, pending, last } = status.betting;
  const [op, setOp] = useState<BetOrder["op"]>("now");
  const [value, setValue] = useState("20");
  const [stake, setStake] = useState<Stake>(5);
  const [mode, setMode] = useState<Distribution["mode"]>("random");
  const [lane, setLane] = useState(1);
  const [percent, setPercent] = useState("70");
  const [direct, setDirect] = useState("10, 5, 5");
  const count = Number(value);
  const counts = direct.split(",").map(n => /^\d+$/.test(n.trim()) ? Number(n) : NaN);
  const distribution: Distribution = mode === "direct" ? { mode, counts }
    : mode === "focus" ? { mode, lane, percent: Number(percent) }
    : mode === "random" ? { mode } : { mode, lane };
  const names = op === "now" ? race?.names ?? [] : Array<string>(8).fill("");
  const valid = Number.isInteger(count) && count >= 1 && count <= MAX_SPECTATORS &&
    (!("lane" in distribution) || lane <= names.length) &&
    (mode !== "focus" || (Number.isInteger(+percent) && +percent > 0 && +percent < 100)) &&
    (mode !== "direct" || (counts.length <= names.length && counts.reduce((sum, n) => sum + n, 0) === count));
  return <>
    <strong>입장 {status.online}명</strong>
    {race && <>
      <span>#{race.round} {race.open ? "접수 중" : "마감"} · 전체 {race.participants}명 · {race.total}P</span>
      <div className={styles.group}>
        <PanelSelect label="베팅 시점" value={op} onChange={setOp} options={choices({ now: "이번 경기", next: "다음 경기" })} />
        <PanelInput label="베팅 인원" type="number" min={1} max={MAX_SPECTATORS} value={value}
          onChange={e => setValue(e.target.value)} />
        <PanelSelect label="베팅 금액" value={stake} onChange={setStake} options={stakes.map(value => ({
          value, label: value === "random" ? "랜덤 1·5·10P" : value === "all" ? "전액" : value + "P",
        }))} />
        <PanelSelect label="베팅 분포" value={mode} onChange={setMode} options={choices({
          random: "랜덤", single: "한 명 지정", focus: "집중", exclude: "제외", direct: "직접 분포",
        })} />
        {"lane" in distribution && <PanelSelect label="대상 레인" value={lane} placeholder="레인 선택"
          onChange={setLane} options={names.map((name, i) => ({ value: i + 1, label: `${i + 1}번 ${name}` }))} />}
        {mode === "focus" && <PanelInput label="집중률 (%)" type="number" min={1} max={99} value={percent}
          onChange={e => setPercent(e.target.value)} />}
        {mode === "direct" && <PanelInput label={`1번 레인부터 인원 · 합계 ${count || 0}명`} value={direct}
          placeholder="10, 5, 5" onChange={e => setDirect(e.target.value)} />}
        <PixelButton variant="default" size="sm" disabled={busy || !valid || (op === "now" ? !race.open : !!pending)}
          onClick={() => change({ action: "bet", op, count, distribution, stake, raceId: race.id })}>
          {op === "now" ? "즉시 베팅" : "다음 경기 예약"}
        </PixelButton>
      </div>
      {op === "next" && <span>다음 경기 편성 후 실행 · 레인 지정은 공통 1~8번 · 퇴장 시 예약 해제</span>}
    </>}
    {pending && <div className={styles.group}>
      <strong>예약 {pending.count}명 · {pending.paused ? "일시정지" : "대기 중"}</strong>
      {!!pending.shortage && <span role="alert">{pending.shortage}명 부족 · 입장 상태와 잔액 확인</span>}
      <PixelButton size="sm" disabled={busy} onClick={() => change({
        action: "bet", op: pending.paused ? "resume" : "pause", reservationId: pending.id,
      })}>{pending.paused ? "예약 재개" : "예약 일시정지"}</PixelButton>
      <PixelButton size="sm" disabled={busy} onClick={() => change({
        action: "bet", op: "stop", reservationId: pending.id,
      })}>예약 중지</PixelButton>
    </div>}
    {last && <div role="status" className={styles.group}>
      <strong>#{last.round} 접수 {last.accepted} / {last.requested}명 · {last.amount}P</strong>
      {!!last.shortage && <span>{last.shortage}명 부족</span>}
      {!!last.duplicate && <span>중복 {last.duplicate}명</span>}
      {!!last.poor && <span>잔액 부족 {last.poor}명</span>}
      {!!last.closed && <span>마감 {last.closed}명</span>}
      {!!last.missing && <span>미출전 {last.missing}명</span>}
      {!!last.limit && <span>한도 초과 {last.limit}명</span>}
    </div>}
    {status.error && <span role="alert">{status.error}</span>}
  </>;
}
