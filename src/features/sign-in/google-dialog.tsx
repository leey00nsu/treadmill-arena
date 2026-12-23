"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { PixelButton, PixelDialog } from "@/shared/ui/pixel/pixel-ui";
import { PrivacyPolicy } from "@/shared/ui/pixel/privacy-policy";
import { googleAuthorizationURL } from "./auth-client";
import { guestGoogleURL } from "./guest-client";
import { GuestButton } from "./guest-access";
import styles from "./guest.module.css";

const loginError = "Google 로그인을 완료하지 못했습니다. 다시 시도해 주세요.";

export function GoogleDialog({ guestScope, loginFailed = false, defaultOpen = false, onDismiss, trigger }: {
  guestScope?: string;
  loginFailed?: boolean;
  defaultOpen?: boolean;
  trigger: ReactElement;
  onDismiss?: () => void;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(loginFailed || defaultOpen);
  const [failed, setFailed] = useState(loginFailed);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  function onOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      onDismiss?.();
      request.current?.abort();
      request.current = null;
      setFailed(false);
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
      const url = guestScope ? await guestGoogleURL(guestScope, attempt.signal)
        : await googleAuthorizationURL(attempt.signal);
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
    <PixelDialog open={open} onOpenChange={onOpenChange}
      trigger={trigger} title={guestScope ? "Google 계정 연결" : "로그인"}
      description={guestScope ? "새 회원으로 가입하면 지금의 포인트와 전적, 수집품을 다른 기기에서도 그대로 쓸 수 있어요."
        : "경기장에서 게스트로 시작하거나 Google 계정으로 로그인하세요."}>
      {guestScope ? <>
        <p>새 회원은 이전 기록도 랭킹에 반영돼요. 공개 여부와 닉네임은 내 프로필에서 바꿀 수 있어요.</p>
        <p>이미 가입한 계정이라면 두 잔액을 확인한 뒤 전환할 수 있어요. 기록은 합쳐지지 않아요. 로그아웃하거나 회원 세션이 만료되면 이 브라우저에서 게스트로 자동 복귀해요.</p>
      </> : <>
        <GuestButton />
        {path !== "/arena" && <Link className={styles.enter} href="/arena" prefetch={false}
          onClick={() => onOpenChange(false)}>경기장 입장하기</Link>}
        <p>닉네임과 장착한 아바타·칭호는 공개돼요. 랭킹에는 Google 회원만 참여해요.</p>
      </>}
      <p>새 회원은 랭킹 공개가 기본으로 켜져 있어요. 참여 조건을 충족하면 베팅 수익과 보유 포인트도 공개돼요.</p>
      <small>게스트 기록은 서버에 저장되며 이 브라우저의 쿠키로 이어가요. 사이트 데이터를 지우거나 마지막 활동 후 90일이 지나면 복구할 수 없어요. 공용 기기에서는 다른 사람도 접근할 수 있어요.</small>
      {failed && <p role="alert">{guestScope ? "계정을 연결하지 못했어요. 게스트로 계속 플레이할 수 있어요." : loginError}</p>}
      <PixelButton variant="default" aria-disabled={pending} aria-busy={pending} onClick={startGoogleLogin}>
        <span aria-live="polite">
          {pending ? "Google 연결 중…" : failed ? "Google로 다시 시도" : guestScope ? "Google로 연결하기" : "Google로 로그인"}
        </span>
      </PixelButton>
      <PrivacyPolicy />
    </PixelDialog>
  );
}

export function ConnectGuest({ scope }: { scope: string }) {
  return <GoogleDialog guestScope={scope} trigger={<PixelButton variant="default" size="sm">Google 계정 연결</PixelButton>} />;
}
