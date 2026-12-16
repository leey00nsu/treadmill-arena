"use client";

import { useEffect, useMemo, useState } from "react";
import type { AdminOverview } from "@/entities/admin/types";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { AdminAccess, kst, useRead } from "./client";
import { History } from "./history";
import { MemberTools } from "./member-tools";
import { Retention } from "./retention";
import styles from "./dashboard.module.css";

const phases = {
  WAITING: "경기 대기", BETTING: "베팅 중", LOCKED: "베팅 마감",
  RACING: "경주 중", RESULT: "경기 결과", CANCELLED: "경기 취소",
};

function Overview() {
  const { data, pending, failed, retry } = useRead<AdminOverview>("overview");
  useEffect(() => {
    const refresh = () => retry();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [retry]);

  const cards = [
    [data ? phases[data.status] : "라운드", data?.roundNumber != null ? data.roundNumber.toLocaleString("ko-KR") + " R" : "—", "flag"],
    ["관전 연결", data?.viewerCount ?? "—", "eye"],
    ["표시 좌석", data ? data.seatCount + " / " + data.seatCapacity : "—", "monitor"],
    ["베팅 참여자", data?.participantCount != null ? data.participantCount.toLocaleString("ko-KR") + "명" : "—", "users"],
  ] as const;

  return <>
    <header className={styles.line}>
      <h1>관리자 대시보드</h1>
      <div className={styles.group}>
        <small role="status">{data ? kst(data.asOf) + " 기준 (KST)" : pending ? "현황 조회 중…" : "현황 조회 실패"}</small>
        <PixelButton size="sm" busy={pending} onClick={retry}>{failed ? "다시 시도" : "현황 새로고침"}</PixelButton>
      </div>
    </header>
    <div className={styles.stats} aria-label="경기 현황">
      {cards.map(([name, value, icon]) => <PixelPanel key={icon} className={styles.panel}>
        <small><PixelIcon name={icon} size={18} /> {name}</small>
        <strong>{value}</strong>
      </PixelPanel>)}
    </div>
  </>;
}

export function AdminDashboard({ scope }: { scope: string }) {
  const [revoked, setRevoked] = useState(false);
  const [version, setVersion] = useState(0);
  const access = useMemo(() => ({ scope, revoke: () => setRevoked(true) }), [scope]);
  useEffect(() => {
    if (revoked) {
      window.location.reload();
      return;
    }
    const channel = window.BroadcastChannel ? new BroadcastChannel("arena-session") : null;
    const restore = (event: PageTransitionEvent) => { if (event.persisted) access.revoke(); };
    channel?.addEventListener("message", access.revoke);
    window.addEventListener("arena-session-changed", access.revoke);
    window.addEventListener("pageshow", restore);
    return () => {
      channel?.close();
      window.removeEventListener("arena-session-changed", access.revoke);
      window.removeEventListener("pageshow", restore);
    };
  }, [access, revoked]);

  if (revoked) return null;
  return <AdminAccess.Provider value={access}>
    <main className={theme.theme + " " + styles.page}>
      <div className={styles.layout}>
        <Overview />
        <Retention />
        <History view="points" version={version} />
        <History view="logs" version={version} />
        <MemberTools onSaved={() => setVersion(v => v + 1)} />
      </div>
    </main>
  </AdminAccess.Provider>;
}
