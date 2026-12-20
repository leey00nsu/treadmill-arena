import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { AccountMenu } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import type { ArenaState } from "./controller";
import type { BetBook } from "./use-bets";
import styles from "./arena.module.css";

export function ArenaAccount({ book, status }: { book: BetBook; status: ArenaState["status"] }) {
  const { account, phase } = book;
  // Keep a guest login in progress mounted while the live stream reconnects.
  if (phase === "guest" && status !== "updating") return <LoginDialog />;
  if (status === "live") {
    if (account) return <AccountMenu key={account.scope} profile={account.profile} points={account.points}
      guestScope={account.guest ? account.scope : undefined} onLogout={book.logout} logoutError={book.logoutError} />;
  }

  // Never expose a cached profile while the broadcast or session is unverified.
  const retry = status === "live" && phase === "error";
  const busy = phase !== "error" && (status === "connecting" || status === "live");
  return (
    <PixelButton className={styles.accountStatus} busy={busy} disabled={!retry} onClick={retry ? book.refresh : undefined}
      aria-label={busy ? "계정 확인 중" : retry ? "계정 다시 조회" : "계정 사용 불가"}>
      {busy ? <i className={styles.spinner} aria-hidden="true" /> : <PixelIcon name="square-alert" />}
    </PixelButton>
  );
}
