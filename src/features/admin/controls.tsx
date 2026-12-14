import { useRef, useState } from "react";
import type { AdminPeriod, AdminUser, AdminUsers } from "@/entities/admin/types";
import { PixelDateRange, type DateRange } from "@/shared/ui/pixel/pixel-date-range";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { kst, useRead } from "./client";
import styles from "./dashboard.module.css";

export function Retry({ retry, children }: { retry: () => void; children: string }) {
  return <div className={styles.group} role="alert">
    {children}<PixelButton size="sm" onClick={retry}>다시 시도</PixelButton>
  </div>;
}

export type Period = { period: Exclude<AdminPeriod, "custom"> } | ({ period: "custom" } & DateRange);
const periods = { today: "오늘", week: "최근 7일", custom: "기간 지정", all: "전체" } as const;

export function PeriodButtons({ value, change, at, label }: {
  value: Period; change: (period: Period) => void; at?: string; label: string;
}) {
  const [today, setToday] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setToday("");
    trigger.current?.focus();
  }
  return <>
    <div role="group" aria-label={label} className={styles.group}>
      {(Object.keys(periods) as AdminPeriod[]).map(period => <button type="button" key={period}
        className={styles.choice} aria-pressed={(today ? "custom" : value.period) === period}
        ref={period === "custom" ? trigger : undefined}
        aria-expanded={period === "custom" ? !!today : undefined}
        onClick={() => {
          if (period === "custom") return today ? close() : setToday(kst(at ?? Date.now()).slice(0, 10));
          setToday("");
          change({ period });
        }}>{periods[period]}</button>)}
    </div>
    {today && <div className={styles.calendar}><PixelDateRange today={today} initial={value.period === "custom" ? value : undefined}
      onCancel={close} onApply={range => { change({ period: "custom", ...range }); close(); }} /></div>}
  </>;
}

export function UserSearch({ value, change, forLogs = false }: {
  value?: AdminUser; change: (user?: AdminUser) => void; forLogs?: boolean;
}) {
  const [text, setText] = useState("");
  const q = text.trim();
  const path = q ? "users?q=" + encodeURIComponent(q) : forLogs ? null : "users";
  const { data, failed, pending, retry } = useRead<AdminUsers>(value && forLogs ? null : path, q ? 200 : 0);
  const label = forLogs ? "로그 회원 검색" : "회원 검색";

  return <div className={styles.search}>
    <div className={styles.group}>
      <input type="search" aria-label={label} placeholder="닉네임 또는 회원 ID" maxLength={128}
        value={text} onChange={e => { setText(e.target.value); change(); }} />
      {value && forLogs && <button className={styles.choice} type="button" onClick={() => {
        setText(""); change();
      }}>{value.nickname && value.nickname + " · "}{value.userId} × 필터 해제</button>}
    </div>
    {pending && <small role="status">회원 조회 중…</small>}
    {failed && <Retry retry={retry}>회원 검색에 실패했습니다.</Retry>}
    {data && (data.items.length ? <>
      <div className={styles.results} role="group" aria-label={label + " 결과"}>
        {data.items.map(user => <button type="button" className={styles.choice} key={user.userId}
          aria-pressed={user.userId === value?.userId} onClick={() => {
            change(user);
            if (forLogs) setText("");
          }}>
          {user.nickname ?? "닉네임 미설정"}<span>{user.userId}</span>
        </button>)}
      </div>
      {data.hasMore && <small>상위 20명입니다. 닉네임이나 회원 ID로 범위를 좁혀 주세요.</small>}
    </> : <small role="status">검색한 회원이 없습니다.</small>)}
  </div>;
}
