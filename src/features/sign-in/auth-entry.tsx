"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { cn } from "@/shared/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { googleAuthorizationURL, signOut } from "./auth-client";

const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60";
const secondaryButtonClass = cn(buttonClass, "border border-border hover:bg-accent");
const loginError = "Google 로그인을 완료하지 못했습니다. 다시 시도해 주세요.";

export function LoginDialog({ loginFailed = false, trigger }: { loginFailed?: boolean; trigger?: ReactElement }) {
  const [open, setOpen] = useState(loginFailed);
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
        {trigger ?? <button type="button" className={secondaryButtonClass}>로그인</button>}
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

function SignedIn() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function endSession() {
    setPending(true);
    setFailed(false);

    try {
      await signOut();
      window.location.replace("/");
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm">로그인됨</span>
        <button type="button" className={secondaryButtonClass} onClick={endSession} disabled={pending}>
          {pending ? "로그아웃 중…" : "로그아웃"}
        </button>
      </div>
      {failed && <p role="alert" className="mt-2 text-sm text-destructive">로그아웃하지 못했습니다. 다시 시도해 주세요.</p>}
    </>
  );
}

export function AuthEntry({ signedIn, loginFailed }: { signedIn: boolean; loginFailed: boolean }) {
  useEffect(() => {
    // Other tabs may still have the previous account open after an auth redirect.
    if (!window.BroadcastChannel) return;
    const channel = new BroadcastChannel("arena-session");
    channel.postMessage("refresh");
    channel.close();
  }, [signedIn]);
  return <div className="mt-6">{signedIn ? <SignedIn /> : <LoginDialog loginFailed={loginFailed} />}</div>;
}
