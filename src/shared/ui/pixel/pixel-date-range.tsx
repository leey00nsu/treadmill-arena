"use client";

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { PixelButton } from "./pixel-ui";
import styles from "./pixel-date-range.module.css";

export type DateRange = { start: string; end: string };

function dateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

// Treat YYYY-MM-DD as calendar coordinates, independent of the browser time zone.
function move(key: string, months: number, days = 0) {
  const date = new Date(key);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0)).getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + months, Math.min(date.getUTCDate(), lastDay) + days);
  return dateKey(date);
}

export function PixelDateRange({ today, initial, onApply, onCancel }: {
  today: string; initial?: DateRange; onApply: (range: DateRange) => void; onCancel: () => void;
}) {
  const [cursor, setCursor] = useState(initial?.end ?? today);
  const [start, setStart] = useState(initial?.start ?? "");
  const [end, setEnd] = useState(initial?.end ?? "");
  const active = useRef<HTMLButtonElement>(null);
  const month = cursor.slice(0, 7);
  const first = new Date(month + "-01");
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const reversed = !!end && end < start;

  useLayoutEffect(() => { active.current?.focus(); }, [cursor]);

  function go(months: number, days = 0) {
    const next = move(cursor, months, days);
    setCursor(next < "1000-01-01" ? "1000-01-01" : next > today ? today : next);
  }

  function navigate(event: KeyboardEvent) {
    const weekday = new Date(cursor).getUTCDay();
    switch (event.key) {
      case "ArrowLeft": go(0, -1); break;
      case "ArrowRight": go(0, 1); break;
      case "ArrowUp": go(0, -7); break;
      case "ArrowDown": go(0, 7); break;
      case "Home": go(0, -weekday); break;
      case "End": go(0, 6 - weekday); break;
      case "PageUp": go(-1); break;
      case "PageDown": go(1); break;
      default: return;
    }
    event.preventDefault();
  }

  function choose(day: string) {
    setCursor(day);
    if (!start || end) {
      setStart(day);
      setEnd("");
    } else setEnd(day);
  }

  return <div role="group" aria-label="기간 지정 달력" className={styles.calendar}
    onKeyDown={e => { if (e.key === "Escape") onCancel(); }}>
    <div className={styles.line}>
      <PixelButton size="sm" aria-label="이전 달" disabled={month === "1000-01"} onClick={() => go(-1)}>◀</PixelButton>
      <b aria-live="polite">{first.getUTCFullYear()}년 {first.getUTCMonth() + 1}월</b>
      <PixelButton size="sm" aria-label="다음 달" disabled={month === today.slice(0, 7)} onClick={() => go(1)}>▶</PixelButton>
    </div>
    <div className={styles.grid} onKeyDown={navigate}>
      {Array.from("일월화수목금토", name => <span key={name} aria-hidden="true">{name}</span>)}
      {Array.from({ length: count }, (_, i) => {
        const key = month + "-" + String(i + 1).padStart(2, "0");
        const edge = key === start || key === end;
        const inside = key > start && key < end;
        return <button key={key} type="button" aria-label={key} tabIndex={key === cursor ? 0 : -1}
          ref={key === cursor ? active : null} style={i ? undefined : { gridColumnStart: first.getUTCDay() + 1 }}
          aria-pressed={edge || inside} aria-current={key === today ? "date" : undefined}
          disabled={key > today} className={edge ? styles.edge : inside ? styles.inside : undefined}
          onClick={() => choose(key)}>{i + 1}</button>;
      })}
    </div>
    <p aria-live="polite">{start || "시작일 선택"} ~ {end || "종료일 선택"}</p>
    {reversed && <p role="alert">시작일이 종료일보다 늦습니다. 시작일부터 다시 선택하세요.</p>}
    <div className={styles.line}>
      <PixelButton size="sm" onClick={onCancel}>취소</PixelButton>
      <PixelButton size="sm" variant="default" disabled={!end || reversed}
        onClick={() => onApply({ start, end })}>적용</PixelButton>
    </div>
  </div>;
}
