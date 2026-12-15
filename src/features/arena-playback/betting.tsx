import { useEffect, useRef, useState, type RefObject } from "react";
import { maximumPayout, PAYOUT_MULTIPLIERS, settleBet } from "@/entities/betting/rules";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { MAX_POINTS } from "@/entities/wallet/limits";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { HistoryPages } from "../point-wallet/history-pages";
import { LoginDialog } from "../sign-in/auth-entry";
import type { ArenaRace } from "./scene";
import { serverTimeAt, type ArenaSync } from "./sync";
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
          <><strong>합계 {points(total)} 예상 지급</strong> · 원금 포함 · 합산 후 소수점 버림</>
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

const labels = { PENDING: "정산 대기", WON: "지급 · 승", DRAW: "지급 · 무승부", LOST: "미지급 · 패", REFUNDED: "취소 환불" };

function Result({ bet }: { bet: Bet }) {
  return (
    <div className={styles.result} data-status={bet.status}>
      <div>
        <span>#{bet.roundNumber} {bet.name} {bet.finalRank && bet.finalRank + "위"}</span>
        <strong>{labels[bet.status]}</strong>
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

function AccountStatus({ book, raceId }: { book: BetBook; raceId?: string }) {
  if (book.phase === "guest") return (
    <LoginDialog trigger={<PixelButton variant="default">로그인하고 베팅하기</PixelButton>} />
  );
  if (book.phase === "loading") return <p role="status">내 베팅 확인 중…</p>;
  if (book.phase === "error") return (
    <>
      <p role="alert">내 베팅을 불러오지 못했습니다.</p>
      <PixelButton onClick={book.refresh}>다시 조회</PixelButton>
    </>
  );
  const { submission } = book;
  if (!submission) return null;
  const { status, ticket, message } = submission;
  if (raceId && ticket.body.raceId !== raceId && (status === "accepted" || status === "rejected")) return null;
  return (
    <>
      <p role={status === "unknown" || status === "rejected" ? "alert" : "status"} data-state={status}>
        #{ticket.round} {ticket.name} · {message}
      </p>
      {status === "unknown" && book.canRetry &&
        <PixelButton onClick={() => book.send(ticket)}>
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
        <ol>{account.history.map(bet => <li key={bet.raceId}><Result bet={bet} /></li>)}</ol>
      </>}
    </section>
  );
}

function isOpen(race: ArenaRace, sync: ArenaSync) {
  return race.bettingOpen && serverTimeAt(sync, performance.now()) < Date.parse(race.bettingEndsAt);
}

export function useBettingOpen(race: ArenaRace, sync: ArenaSync) {
  const [closed, close] = useState(() => !isOpen(race, sync));
  useEffect(() => {
    if (closed) return;
    const delay = Date.parse(race.bettingEndsAt) - serverTimeAt(sync, performance.now());
    const timer = window.setTimeout(() => close(true), Math.max(0, Math.ceil(delay)));
    return () => window.clearTimeout(timer);
  }, [closed, sync, race.bettingEndsAt]);

  return !closed && race.bettingOpen;
}

export function Betting({ race, sync, book, bet, target, observed, open, blocked, amounts }: {
  race: ArenaRace;
  sync: ArenaSync;
  book: BetBook;
  bet: Bet | null;
  target?: Entry;
  observed?: Entry;
  open: boolean;
  blocked: boolean;
  amounts: RefObject<HTMLDivElement | null>;
}) {
  const { account, submission } = book;
  const current = account?.currentRaceId === race.raceId ? account : null;
  const confirm = useRef<HTMLButtonElement>(null);
  const [choice, setChoice] = useState<{ stake: Stake; amount: number } | "changed">();
  const busy = submission?.status === "sending";
  const enabled = open && !blocked && !!target;
  if (choice && !enabled) setChoice(undefined);
  else if (choice && choice !== "changed" &&
    (choice.amount > (current?.points ?? 0) || (choice.stake === "ALL-IN" && choice.amount !== current?.points))) {
    setChoice("changed");
  }
  const { stake, amount } = choice && choice !== "changed" ? choice : {};
  const total = (bet?.amount ?? 0) + (amount ?? 0);
  const exceedsLimit = !!amount && maximumPayout(total) > MAX_POINTS;
  const valid = enabled && current && target && amount && amount <= current.points && !exceedsLimit;
  function submit() {
    if (!valid || !stake || !isOpen(race, sync)) return;
    void book.send({
      scope: current.scope, round: race.roundNumber, name: target.name,
      body: {
        raceId: race.raceId, racerId: target.racerId, amount: stake, expectedBet: bet?.amount ?? 0, requestId: crypto.randomUUID(),
        ...(stake === "ALL-IN" ? { displayedPoints: current.points } : {}),
      },
    });
  }

  return (
    <section className={styles.box} aria-label="경기 베팅">
      <div className={styles.balance}>
        {open && <span>
          {bet ? "내 베팅" : "베팅 대상"} <b data-confirmed={!!bet}>{target?.name ?? "카드를 선택하세요"}</b>
          {bet && " · 누적 " + points(bet.amount)}
        </span>}
        {current && <strong role="status"><PixelArt name="coin" size={20} />잔액 {points(current.points)}</strong>}
      </div>
      {open && observed && <>
        {observed !== target && <div className={styles.observed}>{observed.name} 능력치</div>}
        <Stats entry={observed} />
      </>}
      {!open && bet && <div role="status"><Result bet={bet} /></div>}
      {current && <div ref={amounts} role="group" aria-label="베팅 금액" className={styles.amounts}>
        {([1, 5, 10, "ALL-IN"] as const).map(value => (
          <PixelButton key={value} size="sm" aria-pressed={stake === value}
            disabled={!enabled || current.points < (value === "ALL-IN" ? 1 : value)}
            onClick={() => {
              setChoice({ stake: value, amount: value === "ALL-IN" ? current.points : value });
              requestAnimationFrame(() => confirm.current?.scrollIntoView({ block: "nearest" }));
            }}>
            {value === "ALL-IN" ? value : points(value)}
          </PixelButton>
        ))}
      </div>}
      <Payouts total={valid ? total : undefined} />
      {current && <>
        <PixelButton ref={confirm} size="sm" variant="default" disabled={!valid} busy={busy} onClick={submit}>
          {busy ? "접수 중…" : !open ? "베팅 마감" : !target ? "베팅 대상을 선택하세요" :
            !amount ? "금액을 선택하세요" :
              target.name + " · " + points(amount) + (bet ? " 추가 베팅 확정" : " 베팅 확정")}
        </PixelButton>
        {exceedsLimit && <p role="alert">베팅 한도를 초과했습니다.</p>}
        {open && choice === "changed" && <p role="alert">잔액이 바뀌었습니다. 금액을 다시 선택하세요.</p>}
        {open && !current.points && <p>잔액이 부족합니다. 출석 보상을 확인하세요.</p>}
      </>}
      <AccountStatus book={book} raceId={race.raceId} />
    </section>
  );
}
