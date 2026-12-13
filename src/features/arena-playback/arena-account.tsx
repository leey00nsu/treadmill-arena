import { AccountButton, AccountMenu } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import type { BetBook } from "./use-bets";

export function ArenaAccount({ book }: { book: BetBook }) {
  const { account, phase } = book;
  if (phase === "guest") return <LoginDialog />;
  if (!account) {
    return (
      <AccountButton busy={phase === "loading"} onClick={book.refresh}
        aria-label={phase === "loading" ? "계정 확인 중" : "계정 다시 조회"} />
    );
  }
  return <AccountMenu key={account.scope} profile={account.profile} points={account.points} onLogout={book.logout} />;
}
