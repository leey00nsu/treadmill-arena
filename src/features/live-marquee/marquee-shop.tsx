"use client";

import { useEffect, useState } from "react";
import { MARQUEE_DURATION_MS, MARQUEE_PRICE, type MarqueeReceipt } from "@/shared/marquee";
import { MARQUEE_MAX_LENGTH, marqueeInputError, marqueeLength, marqueeReasons } from "@/shared/marquee-input";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelButton, PixelPanel, PixelPoints } from "@/shared/ui/pixel/pixel-ui";
import { LoginDialog } from "../sign-in/auth-entry";
import { estimateText, koreanTime, newPurchase, orderText, reviewLimitNotice } from "./shop";
import { useMarqueeShop, type ShopAccess } from "./use-marquee-shop";
import styles from "./marquee-shop.module.css";

type Shop = ReturnType<typeof useMarqueeShop>;

function Orders({ shop }: { shop: Shop }) {
  const [confirm, setConfirm] = useState<string>();
  const page = shop.snapshot?.page;
  const busy = !!shop.busy;
  function row(order: MarqueeReceipt) {
    const start = order.queue?.startsAtMs;
    const canCancel = order.status === "WAITING" && (start == null || start > shop.now);
    return (
      <li key={order.id} data-state={order.status}>
        <div className={styles.line}>
          <strong>{orderText(order, page!.marquee, shop.now)}</strong>
          <small>접수 {koreanTime(order.acceptedAtMs)}</small>
        </div>
        <p className={styles.message} dir="auto">{order.message}</p>
        {canCancel && <div className={styles.line}>
          <small>{start == null ? "복구 후 순서대로 시작" : "예상 시작 " + koreanTime(start)}</small>
          {confirm !== order.id && <PixelButton size="sm" disabled={busy || shop.failed}
            onClick={() => setConfirm(order.id)}>예약 취소</PixelButton>}
        </div>}
        {canCancel && confirm === order.id && <div className={styles.confirm}>
          <p>위 광고를 취소하고 {order.price}P를 돌려받을까요?</p>
          <div className={styles.line}>
            <PixelButton size="sm" disabled={busy} onClick={() => setConfirm(undefined)}>유지</PixelButton>
            <PixelButton size="sm" variant="default" disabled={busy || shop.failed} onClick={() => {
              setConfirm(undefined);
              void shop.act({ kind: "cancel", input: order });
            }}>{order.price}P 환급 확정</PixelButton>
          </div>
        </div>}
      </li>
    );
  }

  return <PixelPanel className={styles.orders}>
    <div className={styles.line}>
      <h2>내 주문</h2>
      <button type="button" className={styles.link} onClick={shop.reload} disabled={busy}>새로고침</button>
    </div>
    <div role="status" className={styles.feedback} data-error={shop.notice?.error}>
      {shop.busy === "cancel" ? "환급 확인 중…" : shop.notice?.cancel && shop.notice.text}
    </div>
    <p className={styles.hint}>시작 전까지 한 건씩 전액 환급됩니다. 모든 시각은 한국 시간입니다.</p>
    {!page ? <p>{shop.failed ? "주문을 불러오지 못했습니다." : "주문 확인 중…"}</p> :
      !page.items.length ? <p className={styles.empty}>아직 신청한 광고가 없어요.</p> : <ol>{page.items.map(row)}</ol>}
    {(shop.pageNumber > 1 || page?.nextCursor) && <div className={styles.line}>
      <PixelButton size="sm" disabled={busy || shop.pageNumber <= 1} onClick={() => shop.page()}>이전</PixelButton>
      <span>{shop.pageNumber}쪽</span>
      <PixelButton size="sm" disabled={busy || !page?.nextCursor}
        onClick={() => shop.page(page?.nextCursor ?? undefined)}>다음</PixelButton>
    </div>}
  </PixelPanel>;
}

function LimitMessage({ limit }: { limit: NonNullable<Shop["limit"]> }) {
  const [now, setNow] = useState(() => limit.serverTimeMs + (performance.now() - limit.receivedAt));
  const notice = reviewLimitNotice(limit, now);
  const nextMs = notice?.nextMs;
  useEffect(() => {
    if (nextMs === undefined) return;
    const time = () => limit.serverTimeMs + (performance.now() - limit.receivedAt);
    const timer = window.setTimeout(() => setNow(time()), Math.ceil(nextMs - time()));
    return () => window.clearTimeout(timer);
  }, [limit, nextMs, now]);
  return notice?.text ?? null;
}

type EditorProps = ShopAccess & { location: "shop" | "arena" };

export function MarqueeShop({ owner, loading, visible, ...props }: Omit<EditorProps, "scope"> & {
  owner: string | null | undefined;
  loading: boolean;
}) {
  // undefined is a session check, null is a confirmed guest. Hide private
  // content during the check and keep the draft only for the same account.
  const [scope, setScope] = useState(owner);
  if (owner !== undefined && owner !== scope) setScope(owner);
  return <>
    {visible && owner === undefined && <PixelButton busy={loading} onClick={props.refresh}>
      {loading ? "계정 확인 중…" : "계정 다시 조회"}
    </PixelButton>}
    {scope !== undefined && <Editor key={scope ?? "guest"} {...props} scope={scope ?? undefined}
      visible={visible && owner !== undefined} />}
  </>;
}

function Editor({ location, ...access }: EditorProps) {
  const shop = useMarqueeShop(access);
  const { snapshot, uncertain, busy, notice, priceChanged, failed } = shop;
  const [message, setMessage] = useState(uncertain?.message ?? "");
  if (!access.visible) return null;
  const Layout = location === "shop" ? "main" : "section";
  const Heading = location === "shop" ? "h1" : "h2";
  const reason = marqueeInputError(message);
  const display = snapshot?.page?.display;
  const next = snapshot?.marquee.next;
  const points = snapshot?.page?.points;
  const after = points == null ? null : points - MARQUEE_PRICE;
  const duration = MARQUEE_DURATION_MS / 1000;
  return (
    <Layout className={styles.layout} data-location={location}>
      <PixelPanel className={styles.editor}>
        <div className={styles.line}>
          <Heading className={styles.heading}><PixelIcon name="monitor" />전광판 광고</Heading>
          <strong className={styles.price}>{duration}초 · {MARQUEE_PRICE}P</strong>
        </div>
        <div className={styles.board} role="group" aria-label="경기장 공개 미리보기">
          <span>{display?.title && `[${display.title}] `}{display?.nickname ?? (access.scope ? "이름 확인 중" : "관전자")}</span>
          <b dir="auto" className={styles.message}>{!reason ? message : message ? "문구를 확인해 주세요" : "여기에 응원이 표시돼요!"}</b>
        </div>
        <div className={styles.line}>
          <label htmlFor="marquee-message">응원 문구</label>
          <small data-invalid={!!message && !!reason}>공백 포함 {marqueeLength(message)}/{MARQUEE_MAX_LENGTH}자</small>
        </div>
        <textarea id="marquee-message" rows={1} maxLength={513} value={message}
          placeholder="한 줄로 응원해 주세요" aria-describedby="marquee-rules"
          aria-invalid={!!message && !!reason} readOnly={!!busy || !!uncertain}
          onChange={event => { setMessage(event.currentTarget.value); shop.dismiss(); }} />
        <div id="marquee-rules" className={styles.hint}>
          {message && reason && <p role="alert">{marqueeReasons[reason]}</p>}
          <p>신청 시 문구를 AI를 통해 검토합니다. 승인되면 공개 닉네임, 칭호와 함께 경기장 관전자 모두에게 표시됩니다.</p>
        </div>

        <div className={styles.quote}>
          <div className={styles.line}>
            <span>지금 신청하면</span>
            <strong>{failed ? "조회 실패" : next ? estimateText(next, shop.now) : "순번 확인 중…"}</strong>
          </div>
          {!failed && next?.position != null && next.startsAtMs !== null && next.startsAtMs > shop.now &&
            <small>예상 시작 {koreanTime(next.startsAtMs)} (한국 시간)</small>}
          <small>검토가 끝난 순서에 따라 실제 순번이 달라질 수 있어요.</small>
          {access.scope && <div className={styles.balance}>
            <span>결제 전 {points != null && <PixelPoints points={points} />}</span>
            <span>결제 후 {after != null && (after < 0 ? <b>{-after}P 부족</b> : <PixelPoints points={after} />)}</span>
          </div>}
        </div>

        {failed && <div className={styles.line} role="alert">
          조회에 실패했습니다.<PixelButton size="sm" onClick={shop.reload}>다시 조회</PixelButton>
        </div>}
        {!access.scope ? <>
          <LoginDialog trigger={<PixelButton variant="default">로그인 후 신청</PixelButton>} />
          <p className={styles.hint}>로그인한 뒤 문구를 확인하고 직접 신청해 주세요.</p>
        </> : uncertain ? <div className={styles.confirm}>
          <p role="status">아직 접수 여부를 확인하지 못했습니다. 같은 신청을 다시 보내도 한 번만 결제됩니다.</p>
          <div className={styles.line}>
            <PixelButton size="sm" disabled={!!busy} onClick={() => void shop.act({ kind: "check", input: uncertain })}>결과 확인</PixelButton>
            <PixelButton size="sm" variant="default" disabled={!!busy}
              onClick={() => void shop.act({ kind: "buy", input: uncertain })}>같은 신청 재시도</PixelButton>
          </div>
          <small>새로 신청하면 이전 주문과 별도로 결제될 수 있습니다.</small>
          <button type="button" className={styles.link} disabled={!!busy} onClick={shop.forget}>새 신청 작성</button>
        </div> : priceChanged ? <PixelButton onClick={() => window.location.reload()}>가격 새로고침</PixelButton> :
          <PixelButton variant="default" busy={busy === "buy"}
            disabled={!!reason || !!busy || failed || after == null || after < 0}
            onClick={() => void shop.act({ kind: "buy", input: newPurchase(message) })}>
            {busy === "buy" ? "문구 검토 중…" : `${MARQUEE_PRICE}P 결제하고 신청`}
          </PixelButton>}
        <div role="status" className={styles.feedback} data-error={notice?.error}>
          {busy === "check" ? "접수 확인 중…" : !notice?.cancel && notice?.text}
        </div>
        {shop.limit && <div role="status" className={styles.feedback} data-error="true">
          <LimitMessage key={shop.limit.receivedAt} limit={shop.limit} />
        </div>}
      </PixelPanel>
      {(access.scope || location === "shop") && <div className={styles.side}>
        {access.scope && <Orders shop={shop} />}
        {location === "shop" && <PixelPanel className={styles.reward}>
          <PixelIcon name="flag" size={32} />
          <div><strong>방송국 사장</strong><p>광고 10건을 끝까지 송출하면 받는 칭호</p></div>
        </PixelPanel>}
      </div>}
    </Layout>
  );
}
