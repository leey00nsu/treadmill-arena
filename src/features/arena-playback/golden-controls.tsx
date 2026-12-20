import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  GOLDEN_CHEER_PRICE, GOLDEN_PHRASES, goldenCheerId, goldenMessage, isPositivePhrase, type PositivePhrase,
} from "@/shared/cheers";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { LoginDialog } from "../sign-in/auth-entry";
import { watchSeatName } from "./audience-titles";
import type { ArenaRace } from "./scene";
import type { SeatedAudience } from "./seating";
import type { BetBook } from "./use-bets";
import styles from "./cheers.module.css";

const phrases = Object.keys(GOLDEN_PHRASES).filter(isPositivePhrase);
const reasons: Record<string, string> = {
  INSUFFICIENT_POINTS: "포인트가 부족합니다",
  GOLDEN_ALREADY_USED: "이번 경기에는 이미 사용했습니다",
  CHEER_COOLDOWN: "전송 간격은 3초입니다",
  CHEERING_CLOSED: "응원이 마감됐습니다",
  RACER_UNAVAILABLE: "탈락한 레이서입니다. 다시 선택하세요",
  INVALID_AUDIENCE: "좌석을 다시 확인해 주세요",
  LOGIN_REQUIRED: "로그인이 필요합니다",
  SESSION_CHANGED: "로그인 계정이 바뀌었습니다",
  PRICE_CHANGED: "비용이 바뀌었습니다. 다시 선택하세요",
  KEY_CONFLICT: "이전 요청과 다릅니다. 내역을 확인하세요",
};
type Choice = {
  scope: string; raceId: string; racerId: string; name: string; price: number; senderKey: string;
};

function Phrases({ choice, reason, points, close, submit }: {
  choice: Choice; reason: string; points?: number; close: () => void;
  submit: (phrase: PositivePhrase, key: { requestId: string; publicId: string }, nickname: string) => void;
}) {
  const client = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState<{ requestId: string; publicId: string }>();
  const [nickname, setNickname] = useState<string | null>();
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    async function prepare() {
      try {
        const requestId = crypto.randomUUID();
        setKey({ requestId, publicId: await goldenCheerId(requestId) });
      } catch {
        setError(true);
      }
    }
    void prepare();
    return watchSeatName(client, choice.senderKey, setNickname);
  }, [client, choice]);

  const warning = reason || (error ? "요청을 준비하지 못했습니다. 창을 다시 열어 주세요"
    : nickname === null ? "좌석 이름을 다시 확인하고 있습니다" : !key || !nickname ? "전송 준비 중…" : "");
  return (
    <dialog ref={dialog} aria-labelledby="golden-title" aria-describedby="golden-info"
      className={styles.dialog} onCancel={close} onClick={event => {
        if (event.target === event.currentTarget) close();
      }}>
      <div>
        <h2 id="golden-title">황금 확성기</h2>
        <p id="golden-info">
          <strong>{choice.name}</strong> 응원<br />
          잔액 {points === undefined ? "확인 중" : points.toLocaleString("ko-KR") + "P"} · 비용 {choice.price}P<br />
          문구를 누르면 즉시 전송합니다.
        </p>
        {warning && <p role="status">{warning}</p>}
        <div className={styles.options}>
          {phrases.map(phrase => (
            <PixelButton key={phrase} variant="default" disabled={!!warning} data-golden-phrase={phrase}
              onClick={() => { if (key && nickname && !warning) submit(phrase, key, nickname); }}>
              <span>{goldenMessage(phrase, choice.name)}</span>
            </PixelButton>
          ))}
        </div>
        <PixelButton onClick={close}>닫기</PixelButton>
      </div>
    </dialog>
  );
}

export function GoldenControls({ audience, book, race, selected, live, busy, cooldown, available, report }: {
  audience: SeatedAudience; book: BetBook; race: ArenaRace; selected: string | null;
  live: boolean; busy: boolean; cooldown: boolean; available: () => number | undefined;
  report: (message: string) => void;
}) {
  const roster = useSyncExternalStore(audience.subscribe, audience.getSnapshot);
  const [choice, choose] = useState<Choice>();
  const { account, golden } = book;
  const { state } = golden;
  const self = roster?.members.find(member => member.key === roster.selfKey);
  const target = race.entries.find(entry => entry.racerId === selected);
  const guest = book.phase === "guest";
  const current = account && state.scope === account.scope && state.raceId === race.raceId;
  const pending = current && state.pending;
  const reason = !live ? "경주 중에만 전송할 수 있습니다"
    : !current ? "계정 확인 중…" : !self || !audience.getCheerProof() ? "좌석 확인 중…"
    : state.goldenUsed ? "이번 경기 사용 완료"
    : account.points < GOLDEN_CHEER_PRICE ? "포인트가 부족합니다"
    : !target ? "응원 대상을 선택하세요" : cooldown ? "전송 대기 중" : busy ? "전송 중…" : "";
  const changed = choice && (choice.raceId !== race.raceId || choice.racerId !== selected ||
    choice.price !== GOLDEN_CHEER_PRICE || choice.senderKey !== self?.key);
  function open() {
    if (!account || reason || !target || !self) return;
    report("");
    choose({ scope: account.scope, raceId: race.raceId, racerId: target.racerId, name: target.name,
      price: GOLDEN_CHEER_PRICE, senderKey: self.key });
    void golden.check();
  }
  const trigger = (
    <PixelButton variant="default" size="sm" aria-haspopup="dialog" data-golden-open=""
      disabled={guest ? !live : !!reason || !!pending} onClick={guest ? undefined : open}>
      황금 확성기 {GOLDEN_CHEER_PRICE}P
    </PixelButton>
  );
  const status = pending ? state.phase === "unknown" ? "접수 미확정 · 확인 중" : "전송 확인 중…"
    : current && state.code && !choice ? reasons[state.code] ?? "전송하지 못했습니다. 다시 선택하세요"
    : guest ? "계정 확인 후 사용" : reason || "경기당 한 번";
  return (
    <div className={styles.goldenRow} data-golden-phase={current ? state.phase : "idle"}>
      {guest ? <LoginDialog trigger={trigger} /> : trigger}
      <span role="status">
        {account && <b data-golden-points="">{pending ? "임시 잔액 " : "잔액 "}{account.points.toLocaleString("ko-KR")}P</b>}
        {status}
      </span>
      {pending && state.phase === "unknown" &&
        <PixelButton size="sm" onClick={() => golden.retry(pending)}>같은 요청 다시 시도</PixelButton>}
      {choice && !guest && (!account || account.scope === choice.scope) &&
        <Phrases choice={choice} points={account?.points} close={() => choose(undefined)}
          reason={changed ? "대상이나 좌석이 바뀌었습니다. 닫고 다시 선택하세요" : reason}
          submit={(phrase, key, nickname) => {
            const proof = audience.getCheerProof();
            const now = available();
            const latest = audience.getSnapshot();
            const person = latest?.selfKey === choice.senderKey && latest.members.find(m => m.key === choice.senderKey);
            if (now === undefined || !account || !proof || !person || changed || reason) {
              choose(undefined);
              report("대상과 좌석을 다시 확인하세요");
              return;
            }
            const attempt = golden.sender.begin({
              publicId: key.publicId, senderKey: choice.senderKey,
              request: { raceId: choice.raceId, racerId: choice.racerId, scope: choice.scope, proof,
                requestId: key.requestId, golden: true, phrase, expectedPrice: choice.price },
            }, account.points, race, now);
            choose(undefined);
            if (!attempt) return;
            golden.board.optimistic(attempt, { nickname, avatar: person.avatar, title: person.title });
            void golden.send(attempt);
          }} />}
    </div>
  );
}
