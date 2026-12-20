"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { PixelButton, PixelDialog, PixelPanel, PixelPoints } from "@/shared/ui/pixel/pixel-ui";
import { PrivacyPolicy } from "@/shared/ui/pixel/privacy-policy";
import { changeGuest, enterArena, GuestLimit, guestStatus, renewGuest, resumeHeld, type GuestStatus } from "./guest-client";
import { checkSession, refreshSession, sessionBlocked, watchSession } from "./session-events";
import styles from "./guest.module.css";

type Choice = { label: string; select: () => void };
const GuestChoice = createContext<Choice | undefined>(undefined);

export function GuestButton() {
  const choice = useContext(GuestChoice);
  return choice && <PixelButton variant="default" onClick={choice.select}>{choice.label}</PixelButton>;
}

function entryError(error: unknown) {
  if (error instanceof GuestLimit) {
    const time = new Date(Math.ceil(error.retryAtMs / 1000) * 1000).toLocaleString("ko-KR", {
      timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
    });
    return `게스트 생성 한도에 도달했어요. 한국 시간 ${time}부터 다시 시도할 수 있어요. 관전과 Google 로그인은 계속할 수 있어요.`;
  }
  if (error instanceof DOMException && error.name === "SecurityError") return "쿠키와 사이트 데이터 저장을 허용해 주세요.";
  switch (error instanceof Error && error.message) {
    case "COOKIES_REQUIRED":
    case "STORAGE_REQUIRED": return "쿠키와 사이트 데이터 저장을 허용한 뒤 다시 시도해 주세요.";
    case "LOGIN_PENDING": return "Google 로그인을 마친 뒤 다시 시도해 주세요.";
    default: return "플레이 계정을 확인하지 못했어요. 관전은 계속할 수 있어요.";
  }
}

export function GuestAccess({ arena, blocked, notifications, children }: {
  arena: boolean;
  blocked: boolean;
  notifications: ReactNode;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<GuestStatus>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const retry = useRef<(issue: boolean) => void>(() => {});
  const [changing, setChanging] = useState(false);
  const busy = useRef(false);
  const restore = useRef<"checking" | "failed" | null>(null);
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    if (!resumed) return;
    const timer = window.setTimeout(() => setResumed(false), 3000);
    return () => window.clearTimeout(timer);
  }, [resumed]);

  useEffect(() => {
    if (blocked) return;
    // Only a committed arena visit or explicit retry can spend this attempt.
    // Focus, broadcasts and sign-out may restore an account, never issue one.
    let enter = arena && !restore.current;
    let failedEntry = false;
    let entering = false;
    let recheck = false;
    let active: AbortController | undefined;
    function hide() {
      setStatus(undefined);
      if (entering && document.hidden) {
        recheck = true;
        return;
      }
      active?.abort();
      entering = false;
      recheck = false;
    }
    async function refresh() {
      // Coalesce focus and tab messages while the browser holds the lock.
      // A newer session check must still win over the returning response.
      if (entering) {
        setStatus(undefined);
        recheck = true;
        return;
      }
      hide();
      if (sessionBlocked()) return;
      const controller = new AbortController();
      active = controller;
      const { signal } = controller;
      const issuing = enter;
      entering = issuing;
      enter = false;
      try {
        let next = issuing ? await enterArena(signal, refreshSession) : await guestStatus(signal);
        if (signal.aborted) return;
        if (next.kind === "held") {
          if (restore.current === "failed") return;
          restore.current = "checking";
          entering = true;
          next = await resumeHeld(signal);
          if (signal.aborted) return;
        }
        if (restore.current) {
          restore.current = null;
          if (next.kind === "anonymous") throw new Error("SESSION_CHANGED");
          if (next.kind === "guest") {
            setResumed(true);
            setNotice(undefined);
            setError(undefined);
            refreshSession();
            return;
          }
        }
        if (recheck) return;
        setStatus(next);
        if (next.kind !== "anonymous" || !failedEntry) {
          failedEntry = false;
          setError(undefined);
        }
      } catch (reason) {
        if (!signal.aborted) {
          failedEntry = issuing && !restore.current;
          if (restore.current) restore.current = "failed";
          setError(entryError(reason));
        }
      } finally {
        if (!signal.aborted) {
          entering = false;
          if (recheck) {
            recheck = false;
            void refresh();
          }
        }
      }
    }
    retry.current = start => {
      if (entering || sessionBlocked()) return;
      // Retrying a failed session read (e.g. after logout) only retries the
      // read. Only an arena entry failure may retry a new-account request.
      enter = arena && !restore.current && (start || failedEntry);
      if (restore.current) restore.current = "checking";
      setError(undefined);
      void refresh();
    };
    const stop = watchSession({ hide, refresh, resume: refresh });
    window.addEventListener("arena-session-changed", refresh);
    const timer = window.setTimeout(refresh, 0);
    return () => {
      active?.abort();
      window.clearTimeout(timer);
      window.removeEventListener("arena-session-changed", refresh);
      stop();
    };
  }, [arena, blocked]);

  const memberExpiry = status?.kind === "member" ? status.expiresAt : undefined;
  useEffect(() => {
    if (!memberExpiry) return;
    const timer = window.setTimeout(checkSession, Math.max(1000, Date.parse(memberExpiry) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [memberExpiry]);

  const guestScope = status?.kind === "guest" ? status.scope : undefined;
  useEffect(() => {
    if (!guestScope || blocked) return;
    const scope = guestScope;
    let next = 0;
    function renew(event: Event) {
      if (!event.isTrusted || document.hidden || sessionBlocked() || Date.now() < next) return;
      next = Date.now() + 300_000;
      void renewGuest(scope).catch(() => { next = Date.now() + 10_000; });
    }
    window.addEventListener("pointerdown", renew, true);
    window.addEventListener("keydown", renew, true);
    return () => {
      window.removeEventListener("pointerdown", renew, true);
      window.removeEventListener("keydown", renew, true);
    };
  }, [guestScope, blocked]);

  const pending = status?.kind === "guest" ? status.pending : undefined;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => {
      // The dialog is gone. Resume only for this still-verified guest.
      setStatus(current => current?.kind === "guest" && current.pending === pending
        ? { kind: "guest", scope: current.scope } : current);
      setNotice("전환 시간이 지났어요. 계정 메뉴에서 다시 연결해 주세요.");
    }, Math.max(0, Date.parse(pending.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [pending]);

  async function change(action: "confirm" | "cancel") {
    if (busy.current || sessionBlocked()) return;
    busy.current = true;
    setChanging(true);
    setNotice(undefined);
    setError(undefined);
    try {
      await changeGuest(action, status?.kind === "guest" ? status : undefined);
    } catch {
      setNotice("처리 결과를 확인하지 못했어요. 계정을 다시 확인해 주세요.");
    } finally {
      busy.current = false;
      setChanging(false);
      refreshSession();
    }
  }

  const choice = !changing && (error || (arena && status?.kind === "anonymous"))
    ? { label: error ? "다시 시도" : "게스트로 시작하기", select: () => retry.current(!error) } : undefined;
  return (
    <GuestChoice.Provider value={choice}>
      {!blocked && !pending && resumed && status?.kind === "guest" &&
        <PixelPanel className={styles.banner}><span role="status">게스트로 전환되었습니다.</span></PixelPanel>}
      {!blocked && !pending && (notice || error || changing) &&
        <PixelPanel className={styles.banner}>
          {notice && <><span role="status">{notice}</span><PixelButton size="sm" onClick={() => setNotice(undefined)}>닫기</PixelButton></>}
          {error && <><span role="alert">{error}</span><GuestButton /></>}
          {changing && <span role="status">계정 확인 중…</span>}
        </PixelPanel>}
      {!blocked && pending && (
        <PixelDialog open onOpenChange={open => { if (!open) void change("cancel"); }}
          trigger={<button hidden />} title="기존 회원으로 전환할까요?"
          description="이미 가입한 Google 계정이에요. 두 계정의 포인트와 기록은 합칠 수 없어요.">
          <dl className={styles.balances}>
            <div><dt>현재 게스트</dt><dd><PixelPoints points={pending.guestPoints} /></dd></div>
            <div><dt>기존 회원</dt><dd><PixelPoints points={pending.memberPoints} /></dd></div>
          </dl>
          <p>전환하면 기존 회원의 기록으로 플레이해요. 진행 중인 게스트 베팅은 게스트 지갑에 정산돼요.</p>
          <p>로그아웃하거나 회원 세션이 만료되면 이 브라우저에서 지금의 게스트로 자동 복귀해요. 공용 기기에서는 다른 사람도 게스트 기록에 접근할 수 있어요.</p>
          <small>사이트 데이터를 지우거나 마지막 활동 후 90일이 지나면 돌아올 수 없어요. 전환 확인은 5분간 유효해요.</small>
          {notice && <p role="alert">{notice}</p>}
          <PixelButton disabled={changing} onClick={() => void change("cancel")}>취소하고 게스트 유지</PixelButton>
          <PixelButton variant="default" busy={changing} onClick={() => void change("confirm")}>기존 회원으로 전환</PixelButton>
          <PrivacyPolicy />
        </PixelDialog>
      )}
      {children}
      {/* Don't claim or acknowledge rewards until the tab has rechecked the
          cookie and any pending account comparison, including after focus. */}
      {!blocked && !changing && !pending && (status?.kind === "member" || status?.kind === "guest") &&
        notifications}
    </GuestChoice.Provider>
  );
}
