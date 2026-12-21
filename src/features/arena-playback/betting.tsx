import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { formatDailyRound } from "@/shared/daily-round";
import { ticketLabel } from "./bet-ticket";
import { betStatusLabel, maximumPayout, PAYOUT_MULTIPLIERS, settleBet } from "@/entities/betting/rules";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { MAX_POINTS } from "@/entities/wallet/limits";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { HistoryPages } from "../point-wallet/history-pages";
import { LoginDialog } from "../sign-in/auth-entry";
import type { ArenaRace } from "./scene";
import { raceDelay, serverTimeAt, type ArenaSync } from "./sync";
import type { Bet, BetBook, Stake } from "./use-bets";
import styles from "./betting.module.css";

function points(value: number) {
  return value.toLocaleString("ko-KR") + "P";
}

function Payouts({ total }: { total?: number }) {
  const ranks = ["1위", "2위", "3위", "4위", "5위 이하"];
  const payouts = total && PAYOUT_MULTIPLIERS.map((_, i) => points(settleBet(total, i + 1).payout));
  const vertical = payouts && payouts[0].length > 5;
  return (
    <table className={styles.payouts} aria-live="polite">
      <caption>
        {total ? (
          <strong>{points(total)} 예상 지급</strong>
        ) : "베팅 테이블"}
      </caption>
      {vertical ? (
        <tbody>{ranks.map((rank, i) => (
          <tr key={rank}>
            <th scope="row">{rank}</th><td>{PAYOUT_MULTIPLIERS[i]}배</td>
            <td className={styles.estimate}>{payouts[i]}</td>
          </tr>
        ))}</tbody>
      ) : <>
        <thead><tr>{ranks.map(rank => <th scope="col" key={rank}>{rank}</th>)}</tr></thead>
        <tbody>
          <tr>{PAYOUT_MULTIPLIERS.map(rate => <td key={rate}>{rate}배</td>)}</tr>
          {payouts && <tr>{payouts.map((payout, i) =>
            <td className={styles.estimate} key={ranks[i]}>{payout}</td>)}</tr>}
        </tbody>
      </>}
    </table>
  );
}

type Entry = ArenaRace["entries"][number];

function Stats({ entry }: { entry: Entry }) {
  const stats = [
    ["무게", entry.mass, 1.6], ["접지력", entry.friction, 1], ["탄성", entry.restitution, 1],
    ["구름성", entry.rollingScore, 100], ["안정성", entry.stabilityScore, 100],
  ] as const;
  return (
    <dl className={styles.stats} aria-label={entry.name + " 레이서 능력치"}>
      {stats.map(([name, value, max]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            <span aria-hidden="true">
              {[1, 2, 3, 4, 5].map(n => <i key={n} data-filled={n <= Math.round(5 * value / max)} />)}
            </span>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}


function Result({ bet, date }: { bet: Bet; date?: string }) {
  return (
    <div className={styles.result} data-status={bet.status}>
      <div>
        <span>{date ? formatDailyRound(bet, date) : "#" + bet.dailyRoundNumber} {bet.name} {bet.finalRank && bet.finalRank + "위"}</span>
        <strong>{betStatusLabel(bet)}</strong>
      </div>
      <div>
        <span>베팅 {points(bet.amount)}</span>
        {bet.status !== "PENDING" && bet.payout !== null && bet.net !== null && <>
          <span>{bet.status === "REFUNDED" ? "환불" : "지급"} {points(bet.payout)}</span>
          <span>{bet.net > 0 ? "+" : ""}{points(bet.net)}</span>
        </>}
      </div>
    </div>
  );
}

// A wallet refresh (including a bet in another tab) can remove a focused control.
function keepPanelFocus(button: HTMLButtonElement | null) {
  if (!button) return;
  return () => {
    if (button === document.activeElement) button.closest("section")?.focus({ preventScroll: true });
  };
}

function AccountStatus({ book, raceId }: { book: BetBook; raceId?: string }) {
  if (book.phase === "guest") return (
    <LoginDialog trigger={<PixelButton variant="default">계정 확인하고 베팅하기</PixelButton>} />
  );
  if (book.phase === "loading") return <p role="status">내 베팅 확인 중…</p>;
  if (book.phase === "error") return (
    <>
      <p role="alert">내 베팅을 불러오지 못했습니다.</p>
      <PixelButton ref={raceId ? keepPanelFocus : undefined} onClick={book.refresh}>다시 조회</PixelButton>
    </>
  );
  const { submission } = book;
  if (!submission) return null;
  const { status, ticket, message } = submission;
  if (raceId && status === "accepted" && book.account?.currentBet?.raceId === raceId) return null;
  if (raceId && ticket.body.raceId !== raceId && (status === "accepted" || status === "rejected")) return null;
  return (
    <>
      <p role={status === "unknown" || status === "rejected" ? "alert" : "status"} data-state={status}>
        {ticketLabel(ticket, book.currentRound, book.account?.date)} {status === "rejected" ? "" : ticket.name + " · "}{message}
      </p>
      {status === "unknown" && book.canRetry &&
        <PixelButton ref={raceId ? keepPanelFocus : undefined} onClick={() => book.send(ticket)}>
          {points(ticket.body.displayedPoints ?? Number(ticket.body.amount))} 같은 요청 재시도
        </PixelButton>}
    </>
  );
}

export function BetHistory({ book }: { book: BetBook }) {
  const { account, phase } = book;
  const record = account?.record;
  const streak = record?.currentStreak ?? 0;
  return (
    <section className={styles.box} aria-label="개인 베팅 내역">
      <h2><PixelIcon name="clock" />내 베팅 내역</h2>
      <AccountStatus book={book} />
      {account && record && <>
        <div role="status" className={styles.record}>
          <div><span>{record.betWins}승 {record.betLosses}패</span>
            <span>적중률 {record.hitRate === null ? "기록 없음" : (record.hitRate * 100).toLocaleString("ko-KR", { maximumFractionDigits: 1 }) + "%"}</span>
          </div>
          <div><span>현재 {streak > 0 ? "+" + streak + "연승" : streak < 0 ? Math.abs(streak) + "연패" : "기록 없음"}</span>
            <span>최다 {record.maxWinStreak}연승</span>
          </div>
          <div>잔액 {points(account.points)}</div>
        </div>
        <HistoryPages label="베팅 내역" page={account} busy={phase === "moving"}
          failed={phase === "moveError"} onMove={book.move} />
        {!account.history.length && <p>아직 베팅 내역이 없습니다.</p>}
        <ol>{account.history.map(bet => <li key={bet.raceId}><Result date={account.date} bet={bet} /></li>)}</ol>
      </>}
    </section>
  );
}

function isOpen(race: ArenaRace, sync: ArenaSync) {
  return race.bettingOpen && serverTimeAt(sync, performance.now()) < Date.parse(race.bettingEndsAt);
}

export function useBettingOpen(race: ArenaRace, sync: ArenaSync) {
  const version = race.clock?.version ?? 0;
  const [closedAt, close] = useState(() => isOpen(race, sync) ? null : version);
  const closed = closedAt === version;
  useEffect(() => {
    if (closed) return;
    const delay = raceDelay(sync, Date.parse(race.bettingEndsAt) - serverTimeAt(sync, performance.now()));
    if (!Number.isFinite(delay)) return;
    const timer = window.setTimeout(() => close(version), delay);
    return () => window.clearTimeout(timer);
  }, [closed, sync, race.bettingEndsAt, version]);

  return !closed && race.bettingOpen;
}

type BettingProps = {
  race: ArenaRace;
  sync: ArenaSync;
  book: BetBook;
  bet: Bet | null;
  target?: Entry;
  observed?: Entry;
  open: boolean;
  editable: boolean;
  amounts: RefObject<HTMLDivElement | null>;
};

function StakeControls({ race, sync, book, current, target, amounts }: Pick<BettingProps,
  "race" | "sync" | "book" | "target" | "amounts"> & { current: NonNullable<BetBook["account"]> }) {
  const rule = useId();
  const confirm = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => keepPanelFocus(confirm.current), []);
  const [choice, setChoice] = useState<{ stake: Stake; amount: number } | "changed">();
  if (choice && choice !== "changed" &&
    (choice.amount > current.points || (choice.stake === "ALL-IN" && choice.amount !== current.points))) {
    setChoice("changed");
  }
  const { stake, amount } = choice && choice !== "changed" ? choice : {};
  const exceedsLimit = !!amount && maximumPayout(amount) > MAX_POINTS;
  const valid = target && amount && amount <= current.points && !exceedsLimit;
  function submit() {
    if (!valid || !stake || !isOpen(race, sync)) return;
    void book.send({
      display: { roundDate: race.roundDate, dailyRoundNumber: race.dailyRoundNumber },
      scope: current.scope, round: race.roundNumber, name: target.name,
      body: {
        raceId: race.raceId, racerId: target.racerId, amount: stake, expectedBet: 0, requestId: crypto.randomUUID(),
        ...(stake === "ALL-IN" ? { displayedPoints: current.points } : {}),
      },
    });
  }

  return (
    <>
      <div ref={amounts} role="group" aria-label="베팅 금액" className={styles.amounts}>
        {([1, 5, 10, "ALL-IN"] as const).map(value => (
          <PixelButton key={value} ref={keepPanelFocus} size="sm" aria-pressed={stake === value}
            disabled={!target || current.points < (value === "ALL-IN" ? 1 : value)}
            onClick={() => {
              setChoice({ stake: value, amount: value === "ALL-IN" ? current.points : value });
              requestAnimationFrame(() => confirm.current?.scrollIntoView({ block: "nearest" }));
            }}>
            {value === "ALL-IN" ? value : points(value)}
          </PixelButton>
        ))}
      </div>
      <Payouts total={valid ? amount : undefined} />
      <p id={rule} className={styles.rule}>경기당 1회 베팅 가능 (변경 불가)</p>
      <PixelButton ref={confirm} size="sm" variant="default" disabled={!valid} aria-describedby={rule} onClick={submit}>
        {!target ? "베팅 대상을 선택하세요" : !amount ? "금액을 선택하세요" :
          target.name + " · " + points(amount) + " 베팅 확정"}
      </PixelButton>
      {exceedsLimit && <p role="alert">베팅 한도를 초과했습니다.</p>}
      {choice === "changed" && <p role="alert">잔액이 바뀌었습니다. 금액을 다시 선택하세요.</p>}
      {!current.points && <p>잔액이 부족합니다. 출석 보상을 확인하세요.</p>}
    </>
  );
}

export function Betting({ race, sync, book, bet, target, observed, open, editable, amounts }: BettingProps) {
  const current = book.account?.currentRaceId === race.raceId ? book.account : null;
  const checking = book.submission?.ticket.body.raceId === race.raceId &&
    (book.submission.status === "sending" || book.submission.status === "unknown");
  const confirmed = open && !checking ? bet : null;

  return (
    <section className={styles.box} aria-label="경기 베팅" tabIndex={-1}>
      <div className={styles.balance} role="status" aria-atomic="true">
        {confirmed ? <>
          <span className={styles.done}><PixelIcon name="check" size={18} />#{confirmed.dailyRoundNumber} 베팅 완료</span>
          <b data-confirmed="true">{confirmed.name} <span>{points(confirmed.amount)}</span></b>
        </> : editable && <span>베팅 대상 <b>{target?.name ?? "카드를 선택하세요"}</b></span>}
        {current && <strong><PixelArt name="coin" size={20} />잔액 {points(current.points)}</strong>}
      </div>
      {open && observed && !confirmed && <>
        {!target && <div className={styles.observed}>{observed.name} 능력치</div>}
        <Stats entry={observed} />
      </>}
      {!open && bet && <div role="status"><Result bet={bet} /></div>}
      {editable && current ? <StakeControls key={JSON.stringify([current.scope, target?.racerId])}
        race={race} sync={sync} book={book} current={current} target={target} amounts={amounts} />
        : <Payouts total={confirmed?.amount} />}
      {confirmed && observed && <>
        <div className={styles.observed}><PixelIcon name="eye" size={16} />{observed.name} 능력치</div>
        <Stats entry={observed} />
      </>}
      {!open && current && <p>베팅 마감</p>}
      <AccountStatus book={book} raceId={race.raceId} />
    </section>
  );
}
