import * as Dialog from "@radix-ui/react-dialog";
import Image from "next/image";
import { useRef, useState } from "react";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { LoginDialog } from "../sign-in/auth-entry";
import type { BetBook } from "./use-bets";
import styles from "./arena-account.module.css";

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

export function ArenaAccount({ book }: { book: BetBook }) {
  const { account, phase } = book;
  const trigger = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [failedScope, setFailedScope] = useState<string>();

  if (phase === "guest") {
    return <LoginDialog trigger={
      <PixelButton ref={trigger} className={styles.avatar} aria-label="계정 로그인"><Avatar /></PixelButton>
    } />;
  }
  if (!account) {
    return (
      <PixelButton className={styles.avatar} busy={phase === "loading"} onClick={book.refresh}
        aria-label={phase === "loading" ? "계정 확인 중" : "계정 다시 조회"}>
        <Avatar />
      </PixelButton>
    );
  }

  async function logout() {
    setPending(true);
    setFailedScope(undefined);
    try {
      await book.logout();
    } catch {
      setFailedScope(account?.scope);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.anchor}>
      <Dialog.Root key={account.scope}>
        <Dialog.Trigger asChild>
          <PixelButton ref={trigger} className={styles.avatar} aria-label="계정 메뉴">
            <Avatar key={account.profile.image} image={account.profile.image} />
          </PixelButton>
        </Dialog.Trigger>
        <Dialog.Overlay className={styles.outside} />
        <Dialog.Content asChild onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus();
        }}>
          <PixelPanel className={styles.menu}>
            <Dialog.Title dir="auto">{account.profile.name}</Dialog.Title>
            <Dialog.Description aria-live="polite">
              <PixelArt name="coin" size={20} />잔액 {account.points.toLocaleString("ko-KR")}P
            </Dialog.Description>
            <PixelButton busy={pending} onClick={logout}>{pending ? "로그아웃 중…" : "로그아웃"}</PixelButton>
            {failedScope === account.scope && <p role="alert">로그아웃하지 못했습니다. 다시 시도해 주세요.</p>}
          </PixelPanel>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
