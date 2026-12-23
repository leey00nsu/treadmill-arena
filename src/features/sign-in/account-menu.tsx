"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type RefObject } from "react";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import { accountQuery } from "../player-profile/account-request";
import { ConnectGuest } from "./google-dialog";
import { sessionBlocked, watchSession } from "./session-events";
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

type Display = { scope: string; expiresAt: string; image?: string | null; guest?: boolean };
type Menu = Display & { open: boolean; setOpen: (open: boolean) => void };
export const AccountHeader = createContext<{
  trigger: RefObject<HTMLButtonElement | null>;
  bind: (menu: Menu | null) => () => void;
} | null>(null);

// The shell owns one stable image and focus target. Only the mounted page
// can open a menu. A click between pages belongs to that path and scope.
export function useAccountHeader(path: string) {
  const trigger = useRef<HTMLButtonElement>(null);
  const queued = useRef<string | null>(null);
  const [display, setDisplay] = useState<Display>();
  const [menu, setMenu] = useState<Menu | null>();
  const clear = useCallback(() => {
    queued.current = null;
    setDisplay(undefined);
  }, []);
  useLayoutEffect(() => watchSession({
    hide: clear, refresh: clear,
    confirmed(scope) {
      if (queued.current !== scope) queued.current = null;
      setDisplay(current => current?.scope === scope ? current : undefined);
    },
  }), [clear]);
  useLayoutEffect(() => {
    // While connected, the page owns expiry and session revalidation.
    if (!display || menu) return;
    const timer = window.setTimeout(clear, Math.min(2_147_483_647, Date.parse(display.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [display, menu, clear]);
  useLayoutEffect(() => { queued.current = null; }, [path]);
  const header = useMemo(() => ({
    trigger,
    bind(next: Menu | null) {
      setMenu(next);
      if (next) {
        const { scope, expiresAt, image, guest } = next;
        setDisplay({ scope, expiresAt, image, guest });
        if (queued.current === scope && !sessionBlocked() && Date.parse(expiresAt) > Date.now()) next.setOpen(true);
        queued.current = null;
      } else clear();
      return () => setMenu(current => current === next ? undefined : current);
    },
  }), [clear]);

  const button = menu !== null && (
    <PixelButton ref={trigger} className={styles.avatar} busy={!display}
      aria-label={!display ? "계정 확인 중" : display.guest ? "GUEST 계정 메뉴" : "계정 메뉴"}
      aria-haspopup="dialog" aria-expanded={!!menu?.open}
      onClick={() => {
        if (!display || sessionBlocked() || Date.parse(display.expiresAt) <= Date.now()) return;
        if (menu?.scope === display.scope) menu.setOpen(true);
        else queued.current = display.scope;
      }}>
      <Avatar key={display?.image} image={display?.image} />
    </PixelButton>
  );
  return { header, button };
}

export function AccountButton(props: ComponentProps<typeof PixelButton>) {
  const header = useContext(AccountHeader);
  const { busy } = props;
  useLayoutEffect(() => {
    if (!busy) return header?.bind(null);
  }, [header, busy]);
  if (busy && header) return null;
  return <PixelButton className={styles.avatar} {...props}><Avatar /></PixelButton>;
}

export type AccountProfile = { name: string; image?: string | null };

// Mounted only while the guest menu is open outside a live wallet view.
function GuestBalance({ scope }: { scope: string }) {
  const balance = useQuery(accountQuery<{ points: number }>(useQueryClient(), "/api/wallet", scope));
  return (
    <Dialog.Description aria-live="polite">
      {balance.isFetching || balance.isPending ? "잔액 확인 중…" : balance.isError ?
        <PixelButton size="sm" onClick={() => void balance.refetch()}>잔액 다시 조회</PixelButton> :
        <><PixelArt name="coin" size={20} />잔액 {balance.data.points.toLocaleString("ko-KR")}P</>}
    </Dialog.Description>
  );
}

export function AccountMenu({ profile, points, session, onLogout, logoutError }: {
  session: Pick<Display, "scope" | "expiresAt" | "guest">;
  profile: AccountProfile;
  points?: number;
  onLogout: () => Promise<void>;
  logoutError?: { dismiss: () => void };
}) {
  const header = useContext(AccountHeader);
  const { scope, expiresAt, guest } = session;
  const guestScope = guest ? scope : undefined;
  const [open, setOpen] = useState(!!logoutError);
  useLayoutEffect(() => header?.bind({ scope, expiresAt, guest, image: profile.image, open, setOpen }),
    [header, scope, expiresAt, guest, profile.image, open]);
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
      <Dialog.Root open={open} onOpenChange={open => {
        setOpen(open);
        if (!open && logoutError) {
          setFailed(false);
          logoutError.dismiss();
        }
      }}>
        <Dialog.Overlay className={styles.outside} />
        <Dialog.Content asChild onOpenAutoFocus={event => {
          event.preventDefault();
          profileLink.current?.focus();
        }} onCloseAutoFocus={event => {
          event.preventDefault();
          header?.trigger.current?.focus();
        }}>
          <PixelPanel className={styles.menu}>
            <div className={styles.menuBody}>
              <Dialog.Title dir="auto">{guestScope ? "GUEST" : profile.name}</Dialog.Title>
              {points === undefined && guestScope ? <GuestBalance scope={guestScope} /> : points === undefined ? (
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
              {guestScope ? <>
                <ConnectGuest scope={guestScope} />
                <small>이 브라우저의 사이트 데이터를 지우거나 90일 동안 활동하지 않으면 기록을 복구할 수 없어요.</small>
              </> : <>
                <small>이 브라우저에 이전 게스트가 남아 있으면 로그아웃 후 자동으로 돌아가요. 공용 기기에서는 다른 사람도 기록을 볼 수 있어요.</small>
                <PixelButton busy={pending} onClick={logout}>{pending ? "로그아웃 중…" : "로그아웃"}</PixelButton>
              </>}
              {failed && <p role="alert">로그아웃하지 못했습니다. 다시 시도해 주세요.</p>}
            </div>
          </PixelPanel>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
