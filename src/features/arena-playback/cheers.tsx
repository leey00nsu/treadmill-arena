import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { CHEER_COOLDOWN_MS, CHEER_PHRASES, type CheerRequest } from "@/shared/cheers";
import { simulationTickAtViewingTime, viewingSecondsAtTick } from "@/shared/replay/timing";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { PixelSelect } from "@/shared/ui/pixel/pixel-select";
import { LoginDialog } from "../sign-in/auth-entry";
import type { CheerBoard } from "./cheer-board";
import type { Rect } from "./labels";
import type { ArenaRace } from "./scene";
import { serverTimeAt, type ArenaSync } from "./sync";
import { nextCheerChoice, type CheerSelection } from "./cheer-selection";
import type { Bet, BetBook } from "./use-bets";
import styles from "./cheers.module.css";

type Phrase = CheerRequest["phrase"];
const icons = {
  WIN: <><path fill="#e4402c" d="M5 0h2v2h2v3h1V3h1v3h1v4h-2v2H2v-2H0V6h2V4h1v2h1V3h1z"/>
    <path fill="#ffb61c" d="M5 4h2v3h2v4H3V8h2z"/>
    <path fill="#fff6ac" d="M5 8h2v3H5z"/></>,
  HOLD_ON: <><path fill="#63dfee" d="M2 0h8v2h2v8h-2v2H2v-2H0V2h2z"/>
    <path fill="#131313" d="M2 3h2v3H2zm6 0h2v3H8zM4 8h4v3H4z"/></>,
  PUSH: <><path fill="#fb7153" d="M0 1l5 2L7 0l1 4 4-2-2 5 2 4-5-1-4 2V9H0l2-4z"/>
    <path fill="#ffd43b" d="M4 4h4v4H4z"/></>,
  ALL_IN: <><path fill="#6be9aa" d="M0 2h12v8H0z"/>
    <path fill="#195438" d="M1 3h10v6H1z"/>
    <path fill="#ffe456" d="M5 3h2v1h1v4H7v1H5V8H4V4h1z"/></>,
};

function Icon({ phrase }: { phrase: Phrase }) {
  return <svg aria-hidden="true" viewBox="0 0 12 12" shapeRendering="crispEdges">{icons[phrase]}</svg>;
}

export function CheerLayer({ board, reduced, signal, bounds }: {
  board: CheerBoard;
  reduced: boolean;
  signal?: string;
  bounds: RefObject<Rect[]>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const items = useSyncExternalStore(board.subscribe, board.getSnapshot);
  // Reserve the final boxes for nameplates without reading layout on each frame.
  useLayoutEffect(() => {
    const root = layer.current!;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-slot]"));
    if (!nodes.length) return;
    const observer = new ResizeObserver(() => {
      bounds.current = nodes.map(node => ({
        left: node.offsetLeft, top: node.offsetTop,
        right: node.offsetLeft + node.offsetWidth, bottom: node.offsetTop + node.offsetHeight + 8,
      }));
    });
    observer.observe(root);
    nodes.forEach(node => observer.observe(node));
    return () => {
      observer.disconnect();
      bounds.current = [];
    };
  }, [bounds, items, signal]);
  return (
    <div ref={layer} className={styles.layer} data-reduced={reduced} data-signal={signal} role="log" aria-label="실시간 응원">
      {items.map(({ slot, racerId, phrase, name, combo }) => (
        <div key={racerId + ":" + phrase} data-slot={slot} data-phrase={phrase} className={styles.bubble}>
          <Icon phrase={phrase} />
          <span>{name} {CHEER_PHRASES[phrase]}</span>
          <b key={combo}>×{combo}</b>
        </div>
      ))}
    </div>
  );
}

function targets(race: ArenaRace, now: number) {
  if (race.status !== "RACING" || now >= Date.parse(race.raceEndsAt)) return null;
  const start = Date.parse(race.raceStartsAt);
  if (now < start) return null;
  const tick = simulationTickAtViewingTime((now - start) / 1000, race.timing.endTick);
  const out = race.eliminations.filter(item => item.tick <= tick);
  const next = race.eliminations[out.length];
  return {
    out: new Set(out.map(item => item.racerId)),
    until: next ? start + viewingSecondsAtTick(next.tick) * 1000 : Date.parse(race.raceEndsAt),
  };
}

function PhraseButton({ phrase, guest, sending, disabled, onSend }: {
  phrase: Phrase;
  guest: boolean;
  sending: boolean;
  disabled: boolean;
  onSend: (phrase: Phrase) => void;
}) {
  const button = (
    <PixelButton variant={phrase === "WIN" ? "default" : "secondary"}
      busy={sending} disabled={disabled} onClick={guest ? undefined : () => onSend(phrase)}>
      <Icon phrase={phrase} />{CHEER_PHRASES[phrase]}
    </PixelButton>
  );
  return guest ? <LoginDialog trigger={button} /> : button;
}

export function CheerControls({ race, book, bet, selection, sync }: {
  race: ArenaRace;
  book: BetBook;
  bet: Bet | null;
  selection: CheerSelection;
  sync: ArenaSync;
}) {
  const [previous, select] = selection;
  const [message, report] = useState("");
  const [sending, setSending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const [until, setUntil] = useState(0);
  const [at, setAt] = useState(() => performance.now());
  const now = serverTimeAt(sync, Math.max(at, sync.receivedAt));
  const live = targets(race, now);
  const deadline = live?.until;
  const remaining = Math.max(0, until - at);
  const guest = book.phase === "guest";
  const scope = book.account?.scope;
  const owner = guest ? null : scope;
  const betId = scope ? bet?.racerId : undefined;
  const choice = live ? nextCheerChoice(previous, race.raceId, owner, betId, live.out) : null;
  const visible = choice?.scope === owner ? choice : null;
  const selected = race.entries.find(entry => entry.racerId === visible?.racerId)?.racerId ?? null;
  useLayoutEffect(() => {
    if (choice !== previous) select(choice);
  }, [choice, previous, select]);

  // Wake at the elimination tick, independently of the landing animation.
  useEffect(() => {
    if (deadline === undefined && !remaining) return;
    const delay = deadline === undefined ? Infinity : deadline - serverTimeAt(sync, performance.now());
    const timer = window.setTimeout(() => setAt(performance.now()),
      Math.max(0, Math.ceil(Math.min(delay, remaining ? Math.min(100, remaining) : Infinity))));
    return () => window.clearTimeout(timer);
  }, [deadline, remaining, sync, at]);

  useEffect(() => {
    function reset() {
      request.current?.abort();
      request.current = null;
      setSending(false);
      setUntil(0);
      report("");
    }
    window.addEventListener("arena-session-changed", reset);
    return () => {
      window.removeEventListener("arena-session-changed", reset);
      request.current?.abort();
    };
  }, []);

  async function send(phrase: Phrase) {
    const time = performance.now();
    const current = targets(race, serverTimeAt(sync, time));
    if (!scope || !selected || request.current || time < until || !current || current.out.has(selected)) return;
    const attempt = new AbortController();
    request.current = attempt;
    setSending(true);
    report("");
    try {
      const body: CheerRequest = { raceId: race.raceId, racerId: selected, phrase };
      const response = await fetch("/api/races/cheers", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Wallet-Scope": scope },
        signal: AbortSignal.any([attempt.signal, AbortSignal.timeout(5000)]),
        redirect: "error", body: JSON.stringify(body),
      });
      const result = await response.json();
      if (attempt.signal.aborted) return;
      if (((response.ok && result.accepted) || response.status === 429) && Number.isFinite(result.retryAtMs)) {
        const received = performance.now();
        setAt(received);
        // 응답이 이동한 시간만큼 제한을 연장하지 않는다.
        const left = result.retryAtMs - serverTimeAt(sync, received);
        setUntil(received + Math.max(0, Math.min(CHEER_COOLDOWN_MS, left)));
      } else if (response.status === 401 || result.code === "SESSION_CHANGED") {
        book.refresh();
      } else if (result.code === "RACER_UNAVAILABLE") {
        select({ raceId: race.raceId, scope, kind: "lost", racerId: null });
      } else if (result.code === "CHEERING_CLOSED") {
        report("응원이 마감됐습니다");
      } else throw new Error();
    } catch {
      if (!attempt.signal.aborted) report("전송 실패 · 다시 눌러 주세요");
    } finally {
      if (request.current === attempt) {
        request.current = null;
        setSending(false);
      }
    }
  }

  const status = !live ? race.status === "RESULT" || race.status === "RACING" ? "응원 마감" : "경주 중 응원 가능"
    : sending ? "응원 전송 중…" : visible?.kind === "lost" ? "탈락 · 다시 선택하세요"
    : message || (guest ? "로그인 후 응원" : !scope ? "계정 확인 중…"
    : remaining ? "다시 응원 " + (Math.ceil(remaining / 100) / 10).toFixed(1) + "초"
    : selected ? "응원 가능" : "대상을 선택하세요");
  return (
    <PixelPanel className={styles.panel}>
      <div className={styles.row}>
        <strong>응원 대상</strong>
        <PixelSelect label="응원 대상" placeholder="선택" className={styles.target}
          disabled={!live || sending} value={selected}
          options={race.entries.map(({ racerId, name }) => ({
            value: racerId, label: name, disabled: live?.out.has(racerId),
            badge: racerId === betId ? "내 베팅" : undefined,
          }))}
          onChange={racerId => {
            select({ raceId: race.raceId, scope: owner, kind: "manual", racerId });
            report("");
          }} />
        {book.phase === "error" ? <PixelButton size="sm" onClick={book.refresh}>계정 다시 조회</PixelButton> :
          <span role="status" data-ready={!!live && !message && !remaining && !!selected && !!scope}>{status}</span>}
      </div>
      <div className={styles.phrases}>
        {(Object.keys(CHEER_PHRASES) as Phrase[]).map(phrase => (
          <PhraseButton key={phrase} phrase={phrase} guest={guest} sending={sending} onSend={send}
            disabled={!live || (!guest && (!scope || !selected || remaining > 0))} />
        ))}
      </div>
      <div className={styles.meter} aria-hidden="true">
        <div style={{ width: live && !sending ? (1 - remaining / CHEER_COOLDOWN_MS) * 100 + "%" : "0%" }} />
      </div>
    </PixelPanel>
  );
}
