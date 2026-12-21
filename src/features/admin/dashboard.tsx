"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Activity, useEffect, useMemo, useState } from "react";
import { request as account, SessionChanged } from "../player-profile/account-request";
import { checkSession, sessionBlocked, sessionNotifier, watchSession } from "../sign-in/session-events";
import { formatDailyRound } from "@/shared/daily-round";
import type { AdminOverview } from "@/entities/admin/types";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { AdminAccess, kst, request } from "./client";
import { History } from "./history";
import { MemberTools } from "./member-tools";
import { Retention } from "./retention";
import styles from "./dashboard.module.css";

const phases = {
  WAITING: "경기 대기", BETTING: "베팅 중", LOCKED: "베팅 마감",
  RACING: "경주 중", RESULT: "경기 결과", CANCELLED: "경기 취소",
};

function Overview({ data }: { data: AdminOverview }) {
  const cards = [
    [phases[data.status], formatDailyRound(data) || "—", "flag"],
    ["관전 연결", data.viewerCount, "eye"],
    ["표시 좌석", data.seatCount + " / " + data.seatCapacity, "monitor"],
    ["베팅 참여자", data.participantCount != null ? data.participantCount.toLocaleString("ko-KR") + "명" : "—", "users"],
  ] as const;

  return <>
    <header className={styles.line}>
      <h1>관리자 대시보드</h1>
      <div className={styles.group}>
        <small role="status">{kst(data.asOf)} 기준 (KST)</small>
        <PixelButton size="sm" onClick={checkSession}>현황 새로고침</PixelButton>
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
  const client = useQueryClient();
  const [overview, setOverview] = useState<AdminOverview>();
  const [accessState, setAccessState] = useState<"checking" | "ready" | "failed">("checking");
  const [revoked, setRevoked] = useState(false);
  const [version, setVersion] = useState(0);
  const access = useMemo(() => ({
    scope, client,
    revoke() {
      sessionNotifier();
      setRevoked(true);
    },
  }), [client, scope]);
  useEffect(() => {
    if (revoked) {
      window.location.reload();
      return;
    }
    let active: AbortController | undefined;
    let expiry: number | undefined;
    function hide() {
      active?.abort();
      window.clearTimeout(expiry);
      setAccessState("checking");
    }
    async function refresh() {
      hide();
      if (sessionBlocked()) return;
      active = new AbortController();
      const { signal } = active;
      try {
        // Admin GETs verify the role. The scoped menu also verifies that the
        // cookie still matches the login that owns forms and pending retries.
        const [data, login] = await Promise.all([
          request<AdminOverview>(access, "overview", signal),
          account<{ expiresAt: string }>(client, "/shop/account", signal, scope),
        ]);
        if (signal.aborted) return;
        expiry = window.setTimeout(checkSession, Math.min(2_147_483_647, Date.parse(login.expiresAt) - Date.now()));
        setOverview(data);
        setAccessState("ready");
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof SessionChanged) access.revoke();
        else setAccessState("failed");
      }
    }
    const first = window.setTimeout(refresh, 0);
    const stop = watchSession({ hide, refresh, resume: refresh });
    const restore = (event: PageTransitionEvent) => { if (event.persisted) access.revoke(); };
    window.addEventListener("arena-session-changed", access.revoke);
    window.addEventListener("pageshow", restore);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(expiry);
      active?.abort();
      stop();
      window.removeEventListener("arena-session-changed", access.revoke);
      window.removeEventListener("pageshow", restore);
    };
  }, [access, client, revoked, scope]);

  if (revoked) return null;
  return <AdminAccess.Provider value={access}>
    <main className={theme.theme + " " + styles.page}>
      {accessState === "checking" && <p role="status">현황 조회 중…</p>}
      {accessState === "failed" && <p role="alert">현황 조회 실패
        <PixelButton size="sm" onClick={checkSession}>다시 시도</PixelButton>
      </p>}
      {/* Keep filters and unconfirmed request IDs only for the original login. */}
      {overview && <Activity mode={accessState === "ready" ? "visible" : "hidden"}>
        <div className={styles.layout}>
          <Overview data={overview} />
          <Retention />
          <History view="points" version={version} />
          <History view="logs" version={version} />
          <MemberTools onSaved={() => setVersion(v => v + 1)} />
        </div>
      </Activity>}
    </main>
  </AdminAccess.Provider>;
}
