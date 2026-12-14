import { useState, type KeyboardEvent } from "react";
import type {
  AdminAchievementRequest, AdminAchievements, AdminPointRequest, AdminUser,
} from "@/entities/admin/types";
import { MAX_POINTS } from "@/entities/wallet/limits";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { kst, points } from "./client";
import styles from "./dashboard.module.css";

export type Change = {
  body: AdminAchievementRequest | AdminPointRequest;
  summary: string;
  impact?: string;
};

type Props = { member: AdminUser; review: (change: Change) => void };

export function PointForm({ member, review }: Props) {
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const credit = direction === "credit";
  const after = member.points + (credit ? 1 : -1) * Number(amount);
  const error = !/^[1-9]\d*$/.test(amount) || Number(amount) > MAX_POINTS ? "금액은 1P 이상 정수로 입력하세요."
    : after < 0 ? "차감할 잔액이 부족합니다." : after > MAX_POINTS ? "지급 후 잔액이 상한을 넘습니다." : "";
  const valid = !error && !!reason.trim();

  return <form className={styles.tool} onSubmit={event => {
    event.preventDefault();
    if (valid) review({
      body: {
        requestId: crypto.randomUUID(), targetId: member.userId, direction, amount: Number(amount),
        expectedPoints: member.points, reason: reason.trim(),
      },
      summary: (credit ? "지급 " : "차감 ") + points(amount) + " · " + points(member.points) + " → " + points(after),
    });
  }}>
    <h3>포인트 조정</h3>
    <div className={styles.group} role="group" aria-label="조정 방향">
      <button type="button" className={styles.choice} aria-pressed={credit} onClick={() => setDirection("credit")}>지급</button>
      <button type="button" className={styles.choice} aria-pressed={!credit} onClick={() => setDirection("debit")}>차감</button>
    </div>
    <label>조정 금액 (P)
      <input value={amount} aria-label="조정 금액" inputMode="numeric" placeholder="1 이상 정수" required
        aria-invalid={!!amount && !!error} onChange={e => setAmount(e.target.value)} />
    </label>
    <label>조정 사유
      <input required value={reason} placeholder="관리자 조치에 기록할 사유" onChange={e => setReason(e.target.value)} />
    </label>
    <p aria-live="polite" className={amount && error ? styles.debit : styles.gold}>
      {!amount ? "현재 잔액 " + points(member.points) : error || points(member.points) + " → " + points(after)}
    </p>
    <PixelButton type="submit" disabled={!valid} variant="default" size="sm">변경 내용 확인</PixelButton>
  </form>;
}

function moveSwitch(e: KeyboardEvent<HTMLDivElement>) {
  const buttons = Array.from(e.currentTarget.querySelectorAll("button"));
  const index = buttons.indexOf(e.target as HTMLButtonElement);
  let next: number;
  switch (e.key) {
    case "ArrowDown": next = Math.min(index + 1, buttons.length - 1); break;
    case "ArrowUp": next = Math.max(0, index - 1); break;
    case "Home": next = 0; break;
    case "End": next = buttons.length - 1; break;
    default: return;
  }
  e.preventDefault();
  buttons[next]?.focus();
}

const off = "대표 슬롯과 미확인 알림에서 제거됩니다. 보상과 장착은 유지됩니다. 이후 관련 활동에서 조건을 충족하면 자동으로 다시 달성합니다. 누적 조건을 이미 채웠다면 다음 관련 활동 한 번으로 재달성할 수 있습니다.";
const on = "아직 보유하지 않은 보상만 지급합니다. 재달성 시 최초 달성일로 랭킹에 한 번만 반영됩니다.";

export function AchievementForm({ member, items, review }: Props & Pick<AdminAchievements, "items">) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const [focusId, setFocusId] = useState("");
  const visible = items.filter(item => [item.name, item.id, item.condition, item.rewardName,
    item.category === "hidden" ? "히든" : item.category].some(s => s.toLowerCase().includes(query.trim().toLowerCase())));
  const focus = visible.find(item => item.id === focusId) ?? visible[0];
  const goal = visible.find(item => item.id === selected);
  const summary = goal ? goal.name + (goal.enabled ? " · ON → OFF" : " · OFF → ON") : "";
  const impact = goal?.enabled ? off : on;
  const valid = goal && !!reason.trim();

  function select(id: string) {
    setSelected(id);
    setReason("");
  }

  return <form className={styles.tool} onSubmit={e => {
    e.preventDefault();
    if (valid) review({
      body: {
        requestId: crypto.randomUUID(), targetId: member.userId, achievementId: goal.id,
        expectedEnabled: goal.enabled, enabled: !goal.enabled, reason: reason.trim(),
      },
      summary, impact,
    });
  }}>
    <h3>회원별 업적 ON/OFF</h3>
    <p>선택한 회원의 업적 한 개만 변경합니다. 스위치로 선택하고 사유를 입력한 뒤 확정하세요.</p>
    <div className={styles.line}>
      <small>달성 {items.filter(item => item.enabled).length} / {items.length}</small>
      <small>↑ ↓ 이동 · Space 전환</small>
    </div>
    <input type="search" aria-label="업적 검색" placeholder="업적 이름, 조건, 보상 또는 히든" value={query}
      onChange={e => { setQuery(e.target.value); select(""); setFocusId(""); }} />
    <div className={styles.goals} role="group" aria-label="회원별 업적" onKeyDown={moveSwitch}>
      {visible.map(item => {
        const pending = item === goal;
        const checked = pending ? !item.enabled : item.enabled;
        return <div className={styles.goal} key={item.id} data-pending={pending}>
          <div>
            <b>{item.name}</b>{item.category === "hidden" && <small> · 히든</small>}
            <p>{item.condition} · 보상 {item.rewardName}</p>
            {item.firstCompletedAt && <small>최초 달성 {kst(item.firstCompletedAt)} (KST)</small>}
          </div>
          <button type="button" className={styles.choice} role="switch" aria-label={item.name} aria-checked={checked}
            tabIndex={item === focus ? 0 : -1} onFocus={() => setFocusId(item.id)}
            onClick={() => select(pending ? "" : item.id)}>{checked ? "ON" : "OFF"}</button>
        </div>;
      })}
      {!visible.length && <p role="status">검색한 업적이 없습니다.</p>}
    </div>
    <div aria-live="polite">
      {goal ? <><b className={styles.gold}>{summary}</b><p>{impact}</p></> : <p>변경할 업적을 선택하세요.</p>}
    </div>
    <label>업적 변경 사유
      <input required value={reason} placeholder="달성 상태를 바꾸는 이유" onChange={e => setReason(e.target.value)} />
    </label>
    <PixelButton size="sm" type="submit" variant="default" disabled={!valid}>업적 변경 내용 확인</PixelButton>
  </form>;
}
