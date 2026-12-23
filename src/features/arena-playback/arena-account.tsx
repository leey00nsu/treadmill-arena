import { AccountButton, AccountMenu } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import type { ArenaState } from "./controller";
import type { BetBook } from "./use-bets";

export function ArenaAccount({ book, status }: { book: BetBook; status: ArenaState["status"] }) {
  const { account, phase } = book;
  // Keep a guest login in progress mounted while the live stream reconnects.
  if (phase === "guest" && status !== "updating") return <LoginDialog />;
  if (status === "live") {
    if (account) return <AccountMenu key={account.scope} profile={account.profile} points={account.points}
      session={account} onLogout={book.logout} logoutError={book.logoutError} />;
  }

  // Never expose a cached profile while the broadcast or session is unverified.
  const retry = status === "live" && phase === "error";
  const busy = phase !== "error" && (status === "connecting" || status === "live");
  return (
    <AccountButton busy={busy} disabled={!retry} onClick={retry ? book.refresh : undefined}
      aria-label={busy ? "계정 확인 중" : retry ? "계정 다시 조회" : "계정 사용 불가"} />
  );
}
