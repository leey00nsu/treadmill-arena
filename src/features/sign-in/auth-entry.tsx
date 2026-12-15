"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState, type ReactElement } from "react";
import { broadcastWaiting, onBroadcastWaitChange } from "@/shared/broadcast-wait";
import { cn } from "@/shared/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { AccountButton, AccountMenu, type AccountProfile } from "./account-menu";
import { googleAuthorizationURL, signOut } from "./auth-client";

const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60";
const loginError = "Google 로그인을 완료하지 못했습니다. 다시 시도해 주세요.";

export function LoginDialog({ loginFailed = false, defaultOpen = false, trigger }: {
  loginFailed?: boolean;
  defaultOpen?: boolean;
  trigger?: ReactElement;
}) {
  const [open, setOpen] = useState(loginFailed || defaultOpen);
  const [failed, setFailed] = useState(loginFailed);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);

  function onOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      request.current?.abort();
      request.current = null;
      setPending(false);
    }
    setOpen(nextOpen);
  }

  async function startGoogleLogin() {
    if (request.current) return;

    const attempt = new AbortController();
    request.current = attempt;
    setPending(true);
    setFailed(false);

    try {
      const url = await googleAuthorizationURL(attempt.signal);
      if (!attempt.signal.aborted) window.location.assign(url);
    } catch {
      if (!attempt.signal.aborted) setFailed(true);
    } finally {
      if (request.current === attempt) {
        request.current = null;
        setPending(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? <AccountButton aria-label="계정 로그인" />}
      </DialogTrigger>
      <DialogContent>
        <header className="grid gap-2 pr-10">
          <DialogTitle>로그인</DialogTitle>
          <DialogDescription>Google 계정으로 로그인하세요.</DialogDescription>
        </header>
        {failed && <p role="alert" className="text-sm text-destructive">{loginError}</p>}
        <button
          type="button"
          className={cn(buttonClass, "w-full bg-primary text-primary-foreground hover:bg-primary/90")}
          disabled={pending}
          onClick={startGoogleLogin}
        >
          {pending ? "Google 로그인 연결 중…" : "Google로 로그인"}
        </button>
      </DialogContent>
    </Dialog>
  );
}

async function endSession() {
  await signOut();
  window.location.replace("/");
}

// 첫 요청은 서버가 세션을 읽는다. 이후 같은 문서에서 돌아온 홈은 캐시된 결과일 수 있다.
let homeVisited = false;

export function AuthEntry({ profile, sessionVersion, loginFailed, notifySession = false }: {
  profile: AccountProfile | null;
  sessionVersion?: number;
  loginFailed: boolean;
  notifySession?: boolean;
}) {
  // Another home tab also announces its initial load. Only a verified
  // change of session should give this tab a new place in admission order.
  const previous = useRef(sessionVersion);
  useEffect(() => {
    if (notifySession && previous.current !== sessionVersion) {
      window.dispatchEvent(new Event("arena-session-changed"));
    }
    previous.current = sessionVersion;
  }, [notifySession, sessionVersion]);
  const router = useRouter();
  const [suspended, suspend] = useState(() => notifySession && broadcastWaiting());
  useEffect(() => {
    if (!notifySession) return;
    // A session broadcast can race the handoff, when RSC requests are blocked.
    // Hide the old menu until the resumed server has refreshed this tree.
    return onBroadcastWaitChange(() => {
      if (broadcastWaiting()) suspend(true);
      else startTransition(() => {
        router.refresh();
        suspend(false);
      });
    });
  }, [notifySession, router]);
  useEffect(() => {
    if (homeVisited && !broadcastWaiting()) router.refresh();
    homeVisited = true;

    function restore(event: PageTransitionEvent) {
      if (event.persisted && !broadcastWaiting()) router.refresh();
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [router]);

  useEffect(() => {
    if (!window.BroadcastChannel) return;
    const channel = new BroadcastChannel("arena-session");
    // 인증 후 복귀하는 홈만 알린다. 도감 방문은 다른 탭의 베팅을 중단시키지 않는다.
    if (notifySession) channel.postMessage("refresh");
    channel.onmessage = () => { if (!broadcastWaiting()) router.refresh(); };
    return () => channel.close();
  }, [sessionVersion, router, notifySession]);
  if (suspended) return <AccountButton busy aria-label="계정 확인 중" />;
  return profile
    ? <AccountMenu key={sessionVersion} profile={profile} onLogout={endSession} />
    : <LoginDialog loginFailed={loginFailed} />;
}
