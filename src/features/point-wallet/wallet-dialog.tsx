"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { formatDailyRound } from "@/shared/daily-round";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import { HistoryPages } from "./history-pages";
import { useWallet } from "./use-wallet";
import styles from "./wallet.module.css";

const time = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short",
});

function points(amount: number) {
  return amount.toLocaleString("ko-KR") + "P";
}

export function WalletTrigger() {
  return (
    <DialogTrigger asChild>
      <PixelButton className={styles.trigger}><PixelArt name="coin" />출석 보상 · 내 포인트</PixelButton>
    </DialogTrigger>
  );
}

type WalletProps = { login: ReactNode; preview?: { scope: string; points: number } };

function Wallet({ login, preview }: WalletProps) {
  const { phase, wallet, notice, claim, retry, move, moveError } = useWallet();
  const pending = preview && preview.scope === wallet?.scope ? preview : undefined;
  return (
    <div className={`${styles.body} ${pixel.scroll}`} tabIndex={wallet?.entries.length ? 0 : undefined}>
      <DialogDescription className={styles.description}>매일 자정에 새로 받아요 (한국 시간)</DialogDescription>
      {wallet && (
        <p className={styles.balance}>
          {pending ? "임시 잔액" : "내 포인트"} <strong><PixelArt name="coin" />{points(pending?.points ?? wallet.points)}</strong>
        </p>
      )}
      <PixelPanel className={styles.reward}>
        <div className={styles.coins} aria-hidden="true">
          <PixelArt name="coin" size={40} />
          <PixelArt name="coin" size={40} />
          <PixelArt name="coin" size={60} />
        </div>
        <div>
          <h3>일일 출석 보상</h3>
          <strong>+10P</strong>
          {wallet && <time dateTime={wallet.date}>{wallet.date} (KST)</time>}
        </div>
        <div className={styles.actions} aria-live="polite">
          {phase === "loading" && <p role="status">지갑 확인 중…</p>}
          {phase === "guest" && <><p>플레이 계정을 확인한 뒤 수령해 주세요.</p>{login}</>}
          {wallet && (
            <PixelButton variant="default" busy={phase === "claim"} onClick={claim}
              className={wallet.claimedToday ? styles.complete : undefined}
              disabled={phase !== "ready" || wallet.claimedToday}>
              {wallet.claimedToday ? <><PixelIcon name="check" />오늘 수령 완료</>
                : phase === "claim" ? "수령 처리 중…" : "출석 10P 받기"}
            </PixelButton>
          )}
          {notice && <p role={phase === "error" ? "alert" : "status"}>{notice}</p>}
          {phase === "error" && <PixelButton onClick={retry}>다시 조회</PixelButton>}
        </div>
      </PixelPanel>
      {phase === "refresh" && <p role="status">내역 갱신 중…</p>}
      {wallet && phase !== "refresh" && phase !== "error" && (
        <section className={styles.history}>
          <h3><PixelIcon name="clock" size={20} />포인트 내역 <span>한국 시간</span></h3>
          <HistoryPages label="포인트 내역" page={wallet} busy={phase !== "ready"}
            failed={!!moveError} onMove={move} />
          {!wallet.entries.length && <p>아직 포인트 내역이 없습니다.</p>}
          <ol>
            {wallet.entries.map(entry => (
              <li key={entry.id}>
                <div>
                  {entry.roundDate && <strong>{formatDailyRound(entry, wallet.date)}</strong>}
                  <strong>{entry.description}</strong>
                  <time dateTime={entry.createdAt}>{time.format(new Date(entry.createdAt))}</time>
                </div>
                <div>
                  <strong data-credit={entry.amount > 0}>{entry.amount > 0 ? "+" : ""}{points(entry.amount)}</strong>
                  <span>잔액 {points(entry.balanceAfter)}</span>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

export function WalletDialog({ children, login, preview, suspended }: WalletProps & { children: ReactNode; suspended?: boolean }) {
  const [open, setOpen] = useState(false);
  if (open && suspended) setOpen(false);
  useEffect(() => {
    function close() { setOpen(false); }
    window.addEventListener("arena-session-changed", close);
    return () => window.removeEventListener("arena-session-changed", close);
  }, []);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {children}
      <DialogContent className={`${theme.theme} ${pixel.frame} ${pixel.dialog} ${styles.dialog} overflow-visible rounded-none border-0 p-0`}>
        <DialogTitle>보상 센터</DialogTitle>
        <Wallet login={login} preview={preview} />
      </DialogContent>
    </Dialog>
  );
}
