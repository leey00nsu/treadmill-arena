import { useState } from "react";
import {
  adminCategories, pointTypes, type AdminCategory, type AdminPage, type AdminPointType, type AdminUser,
} from "@/entities/admin/types";
import { PixelButton, PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { kst } from "./client";
import { PeriodButtons, Retry, UserSearch, type Period } from "./controls";
import { labels, RecordRow, Totals } from "./records";
import { useHistory } from "./use-history";
import styles from "./dashboard.module.css";

function dates(page: Pick<AdminPage<unknown>, "startsAt" | "endsBefore">) {
  if (!page.startsAt || !page.endsBefore) return "전체 기간";
  const from = kst(page.startsAt).slice(0, 10);
  const to = kst(Date.parse(page.endsBefore) - 1).slice(0, 10);
  return from === to ? from : from + " ~ " + to;
}

const filterTypes = (Object.keys(pointTypes) as AdminPointType[]).filter(
  type => process.env.NODE_ENV === "development" || !type.startsWith("LOCAL_"),
);

function TypeButtons({ type, change }: { type: string; change: (type: AdminPointType | "") => void }) {
  return <div className={styles.group} role="group" aria-label="거래 유형">
    <button className={styles.choice} aria-pressed={!type} onClick={() => change("")}>전체</button>
    {filterTypes.map(key =>
      <button className={styles.choice} key={key} aria-pressed={key === type}
        onClick={() => change(key)}>{pointTypes[key]}</button>)}
  </div>;
}

export function History({ view, version }: { view: "points" | "logs"; version: number }) {
  const ledger = view === "points";
  const name = ledger ? "포인트 내역" : "서버 로그";
  const [period, setPeriod] = useState<Period>({ period: ledger ? "today" : "all" });
  const [category, setCategory] = useState<AdminCategory | "">("");
  const [type, setType] = useState<AdminPointType | "">("");
  const [user, setUser] = useState<AdminUser>();
  const [round, setRound] = useState("");
  const [automatic, setAutomatic] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const params = new URLSearchParams(period);
  const range = params.toString();
  if (category) params.set("category", category);
  if (type) params.set("pointType", type);
  if (user) params.set("userId", user.userId);
  const invalid = !!round && (!/^[1-9]\d*$/.test(round) || !Number.isSafeInteger(Number(round)));
  if (round && !invalid) params.set("round", round);
  const { page, failed, pollFailed, pending, retry, more, box, jump, restarted } = useHistory({
    path: invalid ? "" : view + "?" + params, period: range, revision: version + "-" + refresh,
  }, automatic);
  const filters = <TypeButtons type={type} change={setType} />;
  const rows = !invalid && page && <>
    <div ref={box} role="region" aria-label={ledger ? "거래 목록" : "서버 로그 목록"} tabIndex={0}
      className={ledger ? styles.ledger : styles.terminal}>
      {page.items.map(item => <RecordRow key={item.key} item={item} ledger={ledger} />)}
      {!page.items.length && <p role="status">조건에 맞는 {ledger ? "거래가" : "로그가"} 없습니다.</p>}
    </div>
    <div className={styles.line}>
      <small role="status">{page.items.length.toLocaleString("ko-KR")}건 표시 · 최신순</small>
      {page.nextCursor && <PixelButton size="sm" busy={pending} onClick={more}>
        {ledger ? "이전 거래 더 보기" : "이전 로그 더 보기"}
      </PixelButton>}
    </div>
  </>;
  return <section aria-label={name}>
    <PixelPanel className={styles.panel}>
      <div className={styles.line}>
        <h2>{name}</h2>
        <PeriodButtons label={name + " 기간"} value={period} change={next => { setPeriod(next); setRefresh(v => v + 1); }} at={page?.asOf} />
      </div>
      <div className={styles.line}>
        <small>{page && dates(page) + " · " + kst(page.asOf) + " 기준 (KST)"}</small>
        <div className={styles.group}>
          {jump && <button className={styles.choice} onClick={jump}>최신 목록으로 이동</button>}
          <button className={styles.choice} aria-pressed={automatic} aria-label={name + " 자동 갱신"}
            onClick={() => setAutomatic(value => !value)}>
            자동 갱신 {automatic ? "ON" : "OFF"} · 5초
          </button>
          <button className={styles.choice} disabled={pending || invalid} onClick={() => setRefresh(v => v + 1)}>
            {ledger ? "내역 새로고침" : "최신 로그 확인"}
          </button>
        </div>
      </div>
      {ledger && restarted && page && <small role="status">늦게 반영된 거래가 있어 합계와 첫 페이지를 다시 불러왔습니다.</small>}
      {!ledger && <>
        <div className={styles.group} role="group" aria-label="로그 분류">
          <button className={styles.choice} aria-pressed={!category} onClick={() => { setCategory(""); setType(""); }}>전체</button>
          {adminCategories.map(key => <button key={key} className={styles.choice} data-category={key}
            aria-pressed={category === key} onClick={() => { setCategory(key); setType(""); }}>{labels[key]}</button>)}
        </div>
        {category === "points" && filters}
        <div className={styles.filters}>
          <UserSearch forLogs value={user} change={setUser} />
          <input type="search" inputMode="numeric" aria-label="라운드 번호" placeholder="일일 라운드 번호" maxLength={16}
            value={round} onChange={e => setRound(e.target.value)} aria-invalid={invalid} />
        </div>
        {invalid && <p role="alert">라운드 번호는 1 이상의 정수로 입력하세요.</p>}
        <p>로그인·시스템 로그는 30일 보관합니다. 원장·경기·업적·관리자 조치 이력은 유지합니다.</p>
        {page && "collectionStartedAt" in page && <small>
          {page.real.asOf !== page.asOf && <>가입·로그인·시스템은 실제 시각 {kst(page.real.asOf)} 기준 (KST) · {dates(page.real)}<br /></>}
          {kst(page.collectionStartedAt)} (KST) 수집 시작 · 수집 전 로그인·시스템 기록은 없습니다.
          {page.real.endsBefore && Date.parse(page.real.endsBefore) <= Date.parse(page.collectionStartedAt)
            ? " 선택 기간은 수집 전입니다."
            : page.real.endsBefore && Date.parse(page.real.endsBefore) <= Date.parse(page.retentionCutoff)
              ? " 선택 기간의 로그인·시스템 기록은 보관 기간이 지났습니다." : ""}
        </small>}
      </>}
      {pollFailed && <small role="alert">자동 갱신에 실패했습니다. {automatic ? "5초 후 다시 시도합니다." : "수동으로 새로고침하세요."}</small>}
      {pending && <small role="status">{name} 조회 중…</small>}
      {failed && <Retry retry={retry}>{name + " 조회에 실패했습니다."}</Retry>}
      {ledger ? <>
        {page && "totals" in page && <Totals totals={page.totals} />}
        <details className={styles.transactions}>
          <summary>거래 상세{type && " · " + pointTypes[type]}</summary>
          {filters}
          {rows}
        </details>
      </> : rows}
    </PixelPanel>
  </section>;
}
