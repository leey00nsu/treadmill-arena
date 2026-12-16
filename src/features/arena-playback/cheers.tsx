import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { CHEER_COOLDOWN_MS, CHEER_PHRASES, reactionKind, type CheerRequest, type Phrase } from "@/shared/cheers";
import { simulationTickAtViewingTime, viewingSecondsAtTick } from "@/shared/replay/timing";
import { CheerButtons, CheerIcon } from "@/shared/ui/pixel/cheer-buttons";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { PixelSelect } from "@/shared/ui/pixel/pixel-select";
import type { CollectionItem } from "@/entities/collection/types";
import { goldenLayout } from "./golden-layout";
import { GoldenControls } from "./golden-controls";
import { AudienceAuthor } from "./audience-author";
import { LoginDialog } from "../sign-in/auth-entry";
import { bubblePosition, type CheerBoard } from "./cheer-board";
import type { Rect } from "./labels";
import { seatPosition, type SeatedAudience } from "./seating";
import type { ArenaRace, RenderedFrame } from "./scene";
import { serverTimeAt, type ArenaSync } from "./sync";
import { nextCheerChoice, type CheerSelection } from "./cheer-selection";
import type { Bet, BetBook } from "./use-bets";
import styles from "./cheers.module.css";

export type BubbleLayer = { reactionSize: (frame: RenderedFrame) => { width: number; height: number } | undefined; draw: (frame: RenderedFrame, blocked?: readonly Rect[]) => Rect[] };

export function CheerLayer({ items, titles, selfKey, ref, hidden }: {
  items: ReturnType<CheerBoard["getSnapshot"]>;
  titles: ReadonlyMap<number, CollectionItem>;
  selfKey?: string;
  ref: Ref<BubbleLayer>;
  hidden: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  function measure(frame: RenderedFrame) {
    const root = layer.current;
    if (!root || hidden || !items.length) return [];
    if (root.dataset.view !== frame.view.mode) root.dataset.view = frame.view.mode;
    // Batch all direction changes before reading either line. The same frame
    // must reserve space for free reactions and place them around the gold.
    const live = items.flatMap(({ senderKey, until }, i) => {
      const node = root.children[i] as HTMLElement;
      const point = frame.projectSeat(senderKey);
      if (!point || frame.at >= until) {
        node.style.visibility = "hidden";
        return [];
      }
      if (node.dataset.edge !== (point.edge ?? "")) node.dataset.edge = point.edge ?? "";
      return [{ node, point }];
    });
    const measured = live.map(item => ({ ...item, size: item.node.getBoundingClientRect() }));
    const { projectSeat, width, height, beltHalfWidth } = frame;
    const self = selfKey && projectSeat(selfKey);
    const localSeat = self ? seatPosition(self, frame) : undefined;
    const position = ({ point, size }: typeof measured[number]) =>
      bubblePosition(point, width, height, size.width, size.height, beltHalfWidth, localSeat, frame.view.mode);
    // The aisle limit depends on the seat and line height, never the old width.
    const resized = measured.filter(item => {
      const { maxWidth } = position(item);
      const limit = maxWidth ? maxWidth + "px" : "";
      if (item.node.style.maxWidth === limit) return false;
      item.node.style.maxWidth = limit;
      return true;
    });
    for (const item of resized) item.size = item.node.getBoundingClientRect();
    return measured.map(item => ({ ...item, preferred: position(item) }));
  }

  useImperativeHandle(ref, () => ({
    reactionSize(frame) {
      // Free reactions can share a fallback slot. Include the same inset as draw.
      const live = measure(frame);
      if (!live.length) return;
      return {
        width: Math.max(...live.map(({ size }) => Math.ceil(size.width))) + 8,
        height: Math.max(...live.map(({ size }) => Math.ceil(size.height))) + 8,
      };
    },
    draw(frame, blocked) {
      const reserved: Rect[] = [];
      const live = measure(frame);
      live.forEach(item => {
        const { node, point, size: { width: w, height: h } } = item;
        const { preferred } = item;
        let { left, top, tail, below, sideTail } = preferred;
        if (blocked?.some(r => left - 4 < r.right && left + w + 4 > r.left && top - 4 < r.bottom && top + h + 4 > r.top)) {
          // Free reactions may overlap one another, never the announcement.
          const [slot] = goldenLayout(frame, blocked, [{ width: w + 8, height: h + 8, point }]);
          if (!slot) {
            // Retry on the next frame as soon as the reserved area clears.
            node.style.visibility = "hidden";
            return;
          }
          left = slot.left + 4;
          top = slot.top + 4;
          if (!point.edge) {
            const anchor = point.y + point.size / 2;
            sideTail = anchor < top || anchor > top + h ? undefined
              : point.x < left ? "left" : point.x > left + w ? "right" : undefined;
            below = !sideTail && anchor < top + h / 2;
          }
          tail = Math.max(7, Math.min(w - 7, point.x - left));
        }
        node.style.visibility = "visible";
        node.style.transform = `translate(${left}px, ${top}px)`;
        node.style.setProperty("--tail", tail + "px");
        node.style.setProperty("--angle", point.angle + "rad");
        if (node.dataset.sideTail !== (sideTail ?? "")) node.dataset.sideTail = sideTail ?? "";
        if (node.dataset.below !== String(below)) node.dataset.below = String(below);
        reserved.push({ left, top, right: left + w, bottom: top + h });
      });
      return reserved;
    },
  }));
  return (
    <div ref={layer} hidden={hidden} className={styles.layer} role="log" aria-label="실시간 응원과 야유">
      {items.map(({ sequence, senderKey, nickname, phrase, name }) => {
        const title = titles.get(sequence);
        return (
          <div key={sequence} data-sender={senderKey} data-phrase={phrase} data-kind={reactionKind(phrase)} className={styles.bubble}>
            <i aria-hidden="true" />
            <div className={styles.lines}>
              <AudienceAuthor nickname={nickname} title={title} />
              <div className={styles.reaction}>
                <CheerIcon phrase={phrase} />
                <span>{name} {CHEER_PHRASES[phrase]}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function targets(race: ArenaRace, now: number) {
  if (race.status !== "RACING" || now >= Date.parse(race.raceEndsAt)) return null;
  const start = Date.parse(race.raceStartsAt);
  if (now < start) return null;
  const tick = simulationTickAtViewingTime((now - start) / 1000, race.timing.endTick, race.timing.overtimePlaybackRate);
  const out = race.eliminations.filter(item => item.tick <= tick);
  const next = race.eliminations[out.length];
  return {
    out: new Set(out.map(item => item.racerId)),
    until: next ? start + viewingSecondsAtTick(next.tick, race.timing.overtimePlaybackRate) * 1000 : Date.parse(race.raceEndsAt),
  };
}

export function CheerControls({ audience, race, book, bet, selection, sync }: {
  audience: SeatedAudience;
  race: ArenaRace;
  book: BetBook;
  bet: Bet | null;
  selection: CheerSelection;
  sync: ArenaSync;
}) {
  const connected = useSyncExternalStore(audience.subscribe, audience.getCheerProof);
  const [previous, select] = selection;
  const [message, report] = useState("");
  const [sending, setSending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const retry = useRef<(CheerRequest & { scope: string }) | null>(null);
  const [until, setUntil] = useState(0);
  const [at, setAt] = useState(() => performance.now());
  const now = serverTimeAt(sync, Math.max(at, sync.receivedAt));
  const live = targets(race, now);
  const deadline = live?.until;
  const golden = book.golden.state;
  const pending = !!golden.pending;
  const remaining = Math.min(CHEER_COOLDOWN_MS, Math.max(0, until - at, golden.retryAtMs - now));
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
      retry.current = null;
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

  function available() {
    const time = performance.now();
    const serverNow = serverTimeAt(sync, time);
    const current = targets(race, serverNow);
    const latest = book.golden.sender.getSnapshot();
    if (!scope || !selected || request.current || latest.pending || time < until ||
        serverNow < latest.retryAtMs || !current || current.out.has(selected)) return;
    return serverNow;
  }

  async function send(phrase: Phrase) {
    const proof = audience.getCheerProof();
    if (!proof || proof !== connected) return;
    if (!scope || !selected || available() === undefined) return;
    const attempt = new AbortController();
    request.current = attempt;
    setSending(true);
    report("");
    try {
      // An interrupted response can follow a successful commit. Repeat the same
      // action with its original ID, even if the audience proof has rotated.
      const pending = retry.current;
      const requestId = pending?.scope === scope && pending.raceId === race.raceId &&
        pending.racerId === selected && pending.phrase === phrase ? pending.requestId : crypto.randomUUID();
      const body: CheerRequest = { raceId: race.raceId, racerId: selected, phrase, proof, requestId };
      retry.current = { ...body, scope };
      const response = await fetch("/api/races/cheers", {
        method: "POST", headers: { "Content-Type": "application/json", "X-Wallet-Scope": scope },
        signal: AbortSignal.any([attempt.signal, AbortSignal.timeout(5000)]),
        redirect: "error", body: JSON.stringify(body),
      });
      const result = await response.json();
      if (attempt.signal.aborted) return;
      if (response.status < 500 && result.code !== "INVALID_AUDIENCE") retry.current = null;
      if (((response.ok && result.accepted) || response.status === 429) && Number.isFinite(result.retryAtMs)) {
        const received = performance.now();
        setAt(received);
        // 응답이 이동한 시간만큼 제한을 연장하지 않는다.
        const left = result.retryAtMs - serverTimeAt(sync, received);
        setUntil(received + Math.max(0, Math.min(CHEER_COOLDOWN_MS, left)));
      } else if (response.status === 401 || result.code === "SESSION_CHANGED") {
        book.refresh();
      } else if (result.code === "INVALID_AUDIENCE") {
        report("좌석 확인 중 · 잠시 후 다시 눌러 주세요");
      } else if (result.code === "RACER_UNAVAILABLE") {
        select({ raceId: race.raceId, scope, kind: "lost", racerId: null });
      } else if (result.code === "CHEERING_CLOSED") {
        report("전송이 마감됐습니다");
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

  const status = !live ? race.status === "RESULT" || race.status === "RACING" ? "응원·야유 마감" : "경주 중 응원·야유 가능"
    : pending ? "황금 응원 확인 중…" : sending ? "전송 중…" : visible?.kind === "lost" ? "탈락 · 다시 선택하세요"
    : message || (guest ? "로그인 후 전송" : !scope ? "계정 확인 중…" : !connected ? "좌석 확인 중…"
    : remaining ? "다시 전송 " + (Math.ceil(remaining / 100) / 10).toFixed(1) + "초"
    : selected ? "응원·야유 가능" : "대상을 선택하세요");
  return (
    <PixelPanel className={styles.panel}>
      <div className={styles.row}>
        <strong>응원 대상</strong>
        <PixelSelect label="응원 대상" placeholder="선택" className={styles.target}
          disabled={!live || sending || pending} value={selected}
          options={race.entries.map(({ racerId, name }) => ({
            value: racerId, label: name, disabled: live?.out.has(racerId),
            badge: racerId === betId ? "내 베팅" : undefined,
          }))}
          onChange={racerId => {
            select({ raceId: race.raceId, scope: owner, kind: "manual", racerId });
            report("");
          }} />
        {book.phase === "error" ? <PixelButton size="sm" onClick={book.refresh}>계정 다시 조회</PixelButton> :
          <span role="status" data-ready={!!live && !pending && !message && !remaining && !!selected && !!scope && !!connected}>{status}</span>}
      </div>
      <GoldenControls audience={audience} book={book} race={race} selected={selected} live={!!live}
        busy={sending} cooldown={remaining > 0} available={available} report={report} />
      <CheerButtons Trigger={guest ? LoginDialog : undefined} sending={sending} onSend={send}
        disabled={!live || pending || (!guest && (!connected || !scope || !selected || remaining > 0))} />
      <div className={styles.meter} aria-hidden="true">
        <div style={{ width: live && !sending ? (1 - remaining / CHEER_COOLDOWN_MS) * 100 + "%" : "0%" }} />
      </div>
    </PixelPanel>
  );
}
