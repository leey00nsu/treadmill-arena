"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Image from "next/image";
import Link from "next/link";
import { useRef, useState, type ComponentProps } from "react";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import styles from "./account-menu.module.css";

function Avatar({ image }: { image?: string | null }) {
  const [failed, setFailed] = useState(false);
  if (image && !failed) {
    return <Image unoptimized src={image} alt="" width={32} height={32} referrerPolicy="no-referrer"
      onError={() => setFailed(true)} />;
  }
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 12 12" fill="currentColor">
      <path d="M4 1h4v1h1v3H8v1H4V5H3V2h1zM3 7h6v1h2v3H1V8h2z" />
    </svg>
  );
}

export function AccountButton({ image, ...props }: ComponentProps<typeof PixelButton> & { image?: string | null }) {
  return (
    <PixelButton className={styles.avatar} {...props}>
      <Avatar key={image} image={image} />
    </PixelButton>
  );
}

export type AccountProfile = { name: string; image?: string | null };

export function AccountMenu({ profile, points, onLogout, logoutError }: {
  profile: AccountProfile;
  points?: number;
  onLogout: () => Promise<void>;
  logoutError?: { dismiss: () => void };
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const profileLink = useRef<HTMLAnchorElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(!!logoutError);

  async function logout() {
    setPending(true);
    setFailed(false);
    try {
      await onLogout();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.anchor}>
      <Dialog.Root defaultOpen={!!logoutError} onOpenChange={open => {
        if (!open && logoutError) {
          setFailed(false);
          logoutError.dismiss();
        }
      }}>
        <Dialog.Trigger asChild>
          <AccountButton ref={trigger} aria-label="계정 메뉴" image={profile.image} />
        </Dialog.Trigger>
        <Dialog.Overlay className={styles.outside} />
        <Dialog.Content asChild onOpenAutoFocus={event => {
          event.preventDefault();
          profileLink.current?.focus();
        }} onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus();
        }}>
          <PixelPanel className={styles.menu}>
            <div className={styles.menuBody}>
              <Dialog.Title dir="auto">{profile.name}</Dialog.Title>
              {points === undefined ? (
                <Dialog.Description className="sr-only">로그인됨</Dialog.Description>
              ) : (
                <Dialog.Description aria-live="polite">
                  <PixelArt name="coin" size={20} />잔액 {points.toLocaleString("ko-KR")}P
                </Dialog.Description>
              )}
              <Dialog.Close asChild>
                <Link ref={profileLink} href="/me" prefetch={false} className={`${pixel.frame} ${pixel.button} ${pixel.gold}`}>
                  내 프로필
                </Link>
              </Dialog.Close>
              <Dialog.Close asChild>
                <Link href="/me/achievements" prefetch={false} className={`${pixel.frame} ${pixel.button} ${pixel.steel}`}>
                  내 업적
                </Link>
              </Dialog.Close>
              <PixelButton busy={pending} onClick={logout}>{pending ? "로그아웃 중…" : "로그아웃"}</PixelButton>
              {failed && <p role="alert">로그아웃하지 못했습니다. 다시 시도해 주세요.</p>}
            </div>
          </PixelPanel>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
