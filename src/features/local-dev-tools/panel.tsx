"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { readQuery, runMutation } from "@/shared/lib/query/client";
import type { AccountAction, PanelAction } from "@/shared/local-dev/access";
import { syncGameTime } from "@/shared/game-deadline";
import type { ClockAction, RaceClock } from "@/shared/local-dev/clock";
import type { Operator } from "@/shared/local-dev/accounts.server";
import type { FaultState } from "@/shared/local-dev/faults";
import type { Preview } from "@/shared/local-dev/reset";
import { ResetControls } from "./reset-controls";
import { DiagnosticControls } from "./diagnostic-controls";
import { createLog, recordPlayback, type Entry } from "./diagnostics";
import { FaultControls } from "./fault-controls";
import { AutomationControls } from "./automation-controls";
import { LineupControls, scenarioNames } from "./lineup-controls";
import type { LineupStatus } from "./lineup.server";
import { MarqueeControls } from "./marquee-controls";
import { ReactionControls } from "./reaction-controls";
import { BettingControls } from "./betting-controls";
import type { CrowdStatus } from "./crowd.server";
import { CrowdControls } from "./crowd-controls";
import type { EditorState } from "./editor.server";
import { DataControls } from "./data-controls";
import { OperatorControls } from "./operator-controls";
import { announceSession, checkSession, refreshSession, sessionNotifier, watchSession } from "../sign-in/session-events";
import { formatDailyRound } from "@/shared/daily-round";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelBadge, PixelButton, PixelPanel, PixelTab, PixelTabContent, PixelTabList, PixelTabs } from "@/shared/ui/pixel/pixel-ui";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PanelSelect } from "./panel-fields";
import styles from "./panel.module.css";

const phases = {
  WAITING: "편성 대기", BETTING: "베팅 중", LOCKED: "베팅 마감", RACING: "경기 중", RESULT: "결과", CANCELLED: "취소",
};
type Status = {
  generation: string; events?: Entry[];
  resetResult?: string; clock: RaceClock & { sampleMs: number }; raceId: string | null;
  lineup: LineupStatus | null;
  crowd: CrowdStatus;
  editor: EditorState | null;
  faults: FaultState;
  current: string | null; operators: Operator[]; external?: boolean; unavailable?: boolean;
  database: string; host: string; port: string; viewerCount: number; roundNumber: number | null;
  roundDate: string | null; dailyRoundNumber: number | null;
  status: keyof typeof phases; asOf: string; csrf: string;
};
const endpoint = "/dev/tools";
type Reply = Status | { error: string } | { reset: { preview?: Preview; restarting?: boolean } } | null;

function panelRequest(client: QueryClient, scope: string | null | undefined, signal: AbortSignal,
  cursor?: number, csrf?: string, command?: PanelAction) {
  const identity = { area: "local" as const, endpoint, scope };
  async function send(transport: AbortSignal, write?: RequestInit): Promise<Reply> {
    const response = await fetch(endpoint, {
      cache: "no-store", signal: AbortSignal.any([transport, AbortSignal.timeout(8000)]),
      ...(cursor !== undefined && { headers: { "X-Arena-Events": String(cursor) } }),
      ...write,
    });
    if (response.status === 409) return { error: (await response.json()).error };
    if (!response.ok) return null;
    const data = await response.json();
    return command?.action === "reset" ? { reset: data } : data;
  }
  if (!csrf) return readQuery(client, { ...identity, params: { cursor } }, signal, send);
  const action = command ?? { action: "check" };
  const body = JSON.stringify({ ...action, requestId: crypto.randomUUID() });
  return runMutation(client, { ...identity, contract: action.action }, signal, transport => send(transport, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Arena-CSRF": csrf }, body,
  }));
}

function changesSession(command: PanelAction) {
  return command.action === "create" || command.action === "login" || command.action === "logout" ||
    (command.action === "fault" && command.mode === "expire") ||
    (command.action === "reset" && command.op === "confirm");
}

const storageKey = "arena.local-tools.panel";

function preferences() {
  try {
    const value = localStorage.getItem(storageKey);
    if (value) {
      const { open, tab } = JSON.parse(value);
      if (typeof open === "boolean" && ["live", "clock", "lineup", "crowd", "bet", "reaction", "marquee", "automation", "target", "account", "edit", "data", "fault", "diagnostics", "reset"].includes(tab)) return { open, tab };
    }
  } catch { /* Storage is optional. */ }
  return { open: !matchMedia("(max-width: 640px)").matches, tab: "live" };
}

function Accounts({ status, busy, change }: {
  status: Status; busy: boolean; change: (command: AccountAction) => void;
}) {
  const [selected, setSelected] = useState("");
  if (status.unavailable) return <span>BETTER_AUTH_SECRET을 32자 이상으로 설정한 뒤 다시 실행하세요.</span>;
  if (status.external) return <span>계정 메뉴에서 Google 로그아웃 후 전환하세요.</span>;
  const current = status.operators.find(item => item.userId === status.current);
  const choices = status.operators.filter(item => item !== current);
  const label = (item: Operator) => (item.role === "admin" ? "관리자" : "일반") + " · " + item.nickname;
  const target = choices.find(item => item.userId === selected);
  return <>
    <strong>{current ? label(current) : "게스트"}</strong>
    <div className={styles.group}>
      <PixelButton variant="default" size="sm" disabled={busy} onClick={() => change({ action: "create", role: "user" })}>
        새 일반 계정
      </PixelButton>
      <PixelButton size="sm" disabled={busy} onClick={() => change({ action: "create", role: "admin" })}>
        새 관리자
      </PixelButton>
      {choices.length > 0 && <>
        <PanelSelect wide label="기존 테스트 계정" disabled={busy} value={target?.userId ?? ""} onChange={setSelected}
          options={[{ value: "", label: "계정 선택" }, ...choices.map(item => ({ value: item.userId, label: label(item) }))]} />
        <PixelButton variant="default" size="sm" disabled={busy || !target}
          onClick={() => target && change({ action: "login", userId: target.userId })}>전환</PixelButton>
      </>}
      {current && <PixelButton size="sm" disabled={busy} onClick={() => change({ action: "logout" })}>
        로그아웃
      </PixelButton>}
    </div>
  </>;
}

function clockLabel(clock: RaceClock) {
  if (clock.advancing) return "다음 경기 이동 중";
  return clock.rate ? `경기 ×${clock.rate}` : `경기 정지 · ×${clock.speed}`;
}

const kstDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium",
});

function ClockControls({ status, busy, change }: {
  status: Status; busy: boolean; change: (command: ClockAction) => void;
}) {
  const { clock, raceId } = status;
  const gameMs = Date.parse(status.asOf);
  const offset = gameMs - clock.sampleMs;
  const time = <span>{kstDate.format(gameMs)} KST · 실제 대비 {offset > 0 ? "+" : ""}{offset / 1000}초</span>;
  if (!raceId) return <>{time}<span>다음 경기 편성 대기</span></>;
  const button = (op: ClockAction["op"], label: string) => (
    <PixelButton variant={op === "pause" || op === "resume" ? "default" : "secondary"}
      size="sm" disabled={busy || clock.advancing || clock.resetting}
      onClick={() => change({ action: "clock", op, version: clock.version, raceId })}>{label}</PixelButton>
  );
  return <>
    {time}
    <strong>전체 창 · {formatDailyRound(status)} (누적 #{status.roundNumber}) {phases[status.status]}</strong>
    <div className={styles.group}>
      {clock.rate ? button("pause", "일시정지") : button("resume", "재개")}
      {button("normal", "1배속")}{button("double", "2배속")}
      {button("ten", "마감 10초 전")}{button("close", "마감")}
      {button("result", "결과 1초 전")}{button("next", "다음 경기")}
      {button("end", "제어 종료")}
    </div>
    <div className={styles.group}>
      {button("hour", "+1시간")}{button("day", "+1일")}{button("week", "+7일")}
      {button("month", "다음 달 1일 0시")}
    </div>
    <span>장기 이동은 현재 경기 정산 후 다음 경기 하나만 편성합니다. 정지 상태는 유지됩니다.</span>
    <span>제어 종료와 재시작은 시차를 유지하고 1배속으로 재개합니다.</span>
  </>;
}

export function LocalDevPanel() {
  const client = useQueryClient();
  const scope = useRef<string | null | undefined>(undefined);
  const [panel, setPanel] = useState<{ open: boolean; tab: string }>();
  const [status, setStatus] = useState<Status | null>();
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(false);
  const toggleButton = useRef<HTMLButtonElement | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const [log] = useState(createLog);
  const [entries, setEntries] = useState<Entry[]>([]);
  const diagnostics = panel?.open && panel.tab === "diagnostics";
  useEffect(() => {
    if (panel?.open) return recordPlayback(log);
  }, [log, panel?.open]);
  const generation = useRef<string | null>(null);
  const [restarting, setRestarting] = useState<string>();
  const media = useRef("");
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setPanel(preferences()));
    function toggle(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.code !== "Backquote" || !event.altKey ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
          (event.target instanceof Element && event.target.closest("input,textarea,select,[role=listbox],[contenteditable]"))) return;
      event.preventDefault();
      toggleButton.current?.focus({ preventScroll: true });
      toggleButton.current?.click();
    }
    if (window.BroadcastChannel) {
      channel.current = new BroadcastChannel("arena-local-account");
      channel.current.onmessage = () => {
        sessionNotifier();
        window.location.reload();
      };
    }
    window.addEventListener("keydown", toggle);
    return () => {
      pending.current?.abort();
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("keydown", toggle);
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    if (!panel) return;
    try { localStorage.setItem(storageKey, JSON.stringify(panel)); } catch { /* Keep in memory. */ }
  }, [panel]);

  const refresh = useCallback(async (csrf?: string, command?: PanelAction): Promise<Preview | undefined> => {
    if (pending.current && !csrf) return;
    pending.current?.abort();
    // Hide both the panel and the game before a command can change the cookie.
    // Failed or ambiguous changes must verify the actual cookie again.
    const currentScope = scope.current;
    let restore = command && changesSession(command) ? sessionNotifier() : undefined;
    const controller = pending.current = new AbortController();
    if (csrf) {
      setChecking(true);
      setProblem("");
    }
    try {
      const cursor = diagnostics && !csrf ? log.cursor() : undefined;
      const next = await panelRequest(client, currentScope, controller.signal, cursor, csrf, command);
      if (controller.signal.aborted) return;
      if (next && "error" in next) {
        restore?.();
        restore = undefined;
        setProblem(next.error);
        return;
      }
      if (next && "reset" in next) {
        if (next.reset.preview) return next.reset.preview;
        restore = undefined;
        if (next.reset.restarting) setRestarting(csrf);
        else {
          channel.current?.postMessage("changed");
          window.location.reload();
        }
        return;
      }
      // A reset starts a new process generation for every browser, including
      // hidden tabs which may never have observed the connection breaking.
      if (next?.generation) {
        if (generation.current && next.generation !== generation.current) {
          window.location.reload();
          return;
        }
        generation.current = next.generation;
      }
      if (restarting) {
        if (next?.csrf && next.csrf !== restarting) window.location.reload();
        return;
      }
      const nextScope = next?.editor?.scope ?? (next && !next.external && !next.unavailable ? null : undefined);
      // A poll can discover expiry or a cookie replacement before a tab message.
      if (!command && next && currentScope !== undefined && currentScope !== nextScope) {
        checkSession();
        return;
      }
      if (diagnostics && next?.events) {
        log.merge(next.events);
        setEntries(log.snapshot());
      }
      if (next) {
        if (next.clock) syncGameTime(Date.parse(next.asOf), next.clock);
        const changed = (["stream", "delay", "replay"] as const).filter(key => next.faults[key]).join(",");
        if (changed !== media.current) {
          media.current = changed;
          window.dispatchEvent(new Event("arena-reload-media"));
        }
      }
      if (command && "op" in command && next) {
        if (next.crowd.shortage) setProblem(`요청 인원 중 ${next.crowd.shortage}명 부족 · 계정 수와 입장 상태를 확인하세요.`);
      } else if (command && next && "scope" in command && !(command.action === "fault" && command.mode === "expire")) {
        if (command.action !== "fault") refreshSession();
      } else if (command && next) {
        restore = undefined;
        announceSession();
        channel.current?.postMessage("changed");
        // Tear down the current stream and discard outstanding account reads.
        window.location.reload();
        return;
      }
      if (!controller.signal.aborted) {
        scope.current = nextScope;
        setStatus(next);
      }
    } catch {
      if (!controller.signal.aborted && !restarting) setStatus(null);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setChecking(false);
      }
      restore?.();
    }
  }, [client, diagnostics, log, restarting]);

  useEffect(() => {
    function hide() {
      pending.current?.abort();
      pending.current = null;
      setChecking(false);
      scope.current = undefined;
      setStatus(undefined);
      setProblem("");
    }
    function recheck() {
      hide();
      if (!document.hidden) void refresh();
    }
    const stop = watchSession({ hide, refresh: recheck, resume: recheck });
    window.addEventListener("arena-session-changed", recheck);
    return () => {
      stop();
      window.removeEventListener("arena-session-changed", recheck);
    };
  }, [refresh]);

  const pollingMs = !panel?.open ? 2000 : panel.tab === "clock" ? 500 : 1000;
  useEffect(() => {
    if (!panel) return;
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, pollingMs);
    const first = setTimeout(() => { if (!document.hidden) void refresh(); }, 0);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [panel, pollingMs, refresh]);

  if (!panel) return null;
  if (restarting) return <aside className={`${theme.theme} ${styles.panel}`} role="status">
    전체 초기화 확인 중 · 재시작 후 자동으로 새로고침합니다. 연결되지 않으면 터미널에서 복구 안내를 확인하세요.
  </aside>;
  const operator = status?.operators.find(item => item.userId === status.current);
  return (
    <aside className={`${theme.theme} ${styles.panel}`} aria-label="로컬 개발 도구">
      <div className={styles.bar}>
        <div className={styles.heading}>
          <button type="button" ref={toggleButton} className={styles.toggle} disabled={checking}
            aria-expanded={panel.open} aria-controls="arena-tools" aria-keyshortcuts="Alt+`"
            onClick={() => setPanel({ ...panel, open: !panel.open })}>
            <PixelBadge tone="action">LOCAL</PixelBadge>
            개발 도구 <i aria-hidden="true" />
            <kbd>Alt + `</kbd>
          </button>
          {status && <div className={styles.indicators}>
            <span><PixelIcon name="clock" size={18} />{clockLabel(status.clock)}</span>
            {!!Object.keys(status.faults).length && <span className={styles.warning}>
              <PixelIcon name="square-alert" size={18} />장애 {Object.keys(status.faults).length}개
            </span>}
            {status.lineup && status.lineup.current.scenario !== "normal" &&
              <span className={styles.warning}>{scenarioNames[status.lineup.current.scenario]}</span>}
          </div>}
          {panel.open && <div className={styles.check}>
            {status && <time dateTime={status.asOf}>{new Date(status.asOf).toLocaleTimeString("ko-KR", { hour12: false })}</time>}
            <PixelButton size="sm" busy={checking} onClick={() => refresh(status?.csrf)}>
              {checking ? "처리 중…" : status ? "연결 점검" : "다시 확인"}
            </PixelButton>
          </div>}
        </div>
        <PixelTabs id="arena-tools" aria-busy={checking} hidden={!panel.open} className={styles.controls} value={panel.tab}
          onValueChange={tab => { setProblem(""); setPanel({ ...panel, tab }); }}>
          <PixelTabList aria-label="개발 도구 보기">
            <PixelTab value="live">중계</PixelTab>
            <PixelTab value="clock">시계</PixelTab>
            <PixelTab value="lineup">재현</PixelTab>
            <PixelTab value="account">계정</PixelTab>
            <PixelTab value="edit">편집</PixelTab>
            <PixelTab value="data">데이터</PixelTab>
            <PixelTab value="crowd">관중</PixelTab>
            <PixelTab value="bet">베팅</PixelTab>
            <PixelTab value="reaction">응원</PixelTab>
            <PixelTab value="marquee">전광판</PixelTab>
            <PixelTab value="automation">자동</PixelTab>
            <PixelTab value="fault">장애</PixelTab>
            <PixelTab value="diagnostics">진단</PixelTab>
            <PixelTab value="reset">초기화</PixelTab>
            <PixelTab value="target">환경</PixelTab>
          </PixelTabList>
          <PixelPanel className={styles.body}>
            {status ? <>
              <PixelTabContent className={styles.details} value="live">
                <div className={styles.metrics}>
                  <span><PixelIcon name="monitor" />DB <strong>연결됨</strong></span>
                  <span><PixelIcon name="eye" />중계 <strong>{status.viewerCount}개 연결</strong></span>
                  <span><PixelIcon name="users" />가상 관중 <strong>{status.crowd.online}명</strong></span>
                  <span><PixelIcon name="flag" />{formatDailyRound(status)} <strong>{phases[status.status]}</strong></span>
                </div>
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="clock">
                <ClockControls status={status} busy={checking} change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="lineup">
                {status.lineup && status.raceId ? <LineupControls key={status.raceId} raceId={status.raceId}
                  status={status.lineup} busy={checking || status.clock.advancing || status.clock.resetting}
                  change={command => refresh(status.csrf, command)} /> : <span>다음 경기 편성 대기</span>}
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="account">
                <Accounts status={status} busy={checking} change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="edit">
                {operator && status.editor ? <OperatorControls key={status.editor.scope} editor={status.editor}
                  nickname={operator.nickname} busy={checking} change={command => refresh(status.csrf, command)} />
                  : <span>계정 탭에서 테스트 계정으로 로그인하세요.</span>}
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="data">
                {operator && status.editor ? <DataControls key={status.editor.scope} editor={status.editor}
                  nickname={operator.nickname} busy={checking} change={command => refresh(status.csrf, command)} />
                  : <span>계정 탭에서 테스트 계정으로 로그인하세요.</span>}
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="crowd">
                <span>실제 연결 {status.viewerCount}개</span>
                <CrowdControls status={status.crowd} busy={checking} change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="bet">
                <BettingControls status={status.crowd} busy={checking} change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="reaction">
                <ReactionControls key={status.crowd.betting.race?.id} status={status.crowd} busy={checking}
                  change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="marquee">
                <MarqueeControls status={status.crowd} busy={checking} change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="automation">
                <AutomationControls status={status.crowd} editor={status.editor} canCreate={!status.external && !status.unavailable}
                  busy={checking} change={command => refresh(status.csrf, command)} />
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="fault">
                {operator && status.editor ? <FaultControls scope={status.editor.scope} nickname={operator.nickname}
                  faults={status.faults} busy={checking} change={command => refresh(status.csrf, command)} />
                  : <span>계정 탭에서 테스트 계정으로 로그인하거나 기존 계정을 다시 선택하세요.</span>}
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="diagnostics">
                {diagnostics && <DiagnosticControls entries={entries} />}
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="reset">
                <ResetControls key={status.editor?.scope ?? "guest"} nickname={operator?.nickname}
                  busy={checking} change={command => refresh(status.csrf, command)} />
                {status.resetResult && <span role="status">{status.resetResult === "complete"
                  ? "최근 전체 초기화 완료 · 1라운드부터 재시작" : "전체 초기화 중단 · 원래 데이터 유지. 터미널과 대상을 확인하세요."}</span>}
              </PixelTabContent>
              <PixelTabContent className={styles.details} value="target">
                <span>웹 <strong>{status.host}</strong></span>
                <span>DB <strong>{status.database} · {status.port}</strong></span>
              </PixelTabContent>
            </> : <span role="status" className={status === null ? styles.warning : undefined}>
              {status === null ? "요청 실패 · 연결과 계정 상태를 다시 확인하세요" : "연결 확인 중"}
            </span>}
            {problem && <div role="alert"><PixelIcon name="square-alert" />{problem}</div>}
          </PixelPanel>
        </PixelTabs>
      </div>
    </aside>
  );
}
