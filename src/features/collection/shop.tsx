"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { CollectionAction, CollectionItem, Equipment } from "@/entities/collection/types";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton, PixelPanel, PixelPoints } from "@/shared/ui/pixel/pixel-ui";
import { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import { MarqueeShop } from "../live-marquee/marquee-shop";
import { ArenaHeader } from "../arena-playback/arena-header";
import arena from "../arena-playback/arena.module.css";
import { request, useAccountPage, type Profile } from "../player-profile/use-account-page";
import { AccountButton, AccountMenu, type AccountProfile } from "../sign-in/account-menu";
import { LoginDialog } from "../sign-in/auth-entry";
import { Appearance, Avatar, grades, kinds, Medal, outfit, type Catalog } from "./appearance";
import { accountCatalog } from "./catalog";
import { CatalogGrid, period } from "./catalog-grid";
import { Locker } from "./locker";
import { Purchase } from "./purchase";
import { useCollection, type CollectionSession } from "./use-collection";
import styles from "./shop.module.css";

async function loadShop({ scope }: Profile, signal: AbortSignal) {
  const [collection, account] = await Promise.all([
    request<CollectionSession["collection"]>("/api/collection", signal, scope),
    request<AccountProfile>("/shop/account", signal, scope),
  ]);
  return { collection, account };
}

export function Shop({ catalog }: { catalog: Catalog }) {
  const feedback = usePixelFeedback("home");
  const [advertising, setAdvertising] = useState(false);
  const { view, refresh, logout } = useAccountPage(loadShop);
  const session = view.phase === "ready" ? view : null;
  return (
    <div className={`${theme.theme} ${arena.arena}`} data-reduced={feedback.reduced}>
      <div className={arena.board}>
        <ArenaHeader page="상점" feedback={feedback}>
          {session ? <AccountMenu key={session.profile.scope} profile={session.account} onLogout={logout} />
            : view.phase === "guest" ? <LoginDialog />
              : <AccountButton busy={view.phase === "loading"} onClick={refresh}
                aria-label={view.phase === "loading" ? "계정 확인 중" : "계정 다시 조회"} />}
        </ArenaHeader>
        <div className={styles.departments} role="group" aria-label="상점 메뉴">
          <PixelButton aria-pressed={!advertising} onClick={() => {
            if (advertising && session) refresh();
            setAdvertising(false);
          }}>아이템 상점</PixelButton>
          <PixelButton aria-pressed={advertising} onClick={() => setAdvertising(true)}>전광판 광고</PixelButton>
        </div>
        {!advertising && <Storefront key={session?.generation ?? "public"} catalog={catalog}
          session={session} phase={view.phase} refresh={refresh} />}
        <MarqueeShop location="shop" visible={advertising} loading={view.phase === "loading"}
          owner={view.phase === "guest" ? null : session?.profile.scope} signal={session?.signal} refresh={refresh} />
      </div>
    </div>
  );
}

function Storefront({ catalog: baseCatalog, session, phase, refresh }: {
  catalog: Catalog;
  session: CollectionSession | null;
  phase: "ready" | "guest" | "loading" | "error";
  refresh: () => void;
}) {
  const router = useRouter();
  const { state, busy, notice, change } = useCollection(session, refresh);
  const catalog = accountCatalog(baseCatalog, state);
  const [preview, setPreview] = useState<Equipment>(state?.equipped ?? { avatar: "default", title: null });
  const [stalePrices, setStalePrices] = useState<Record<string, number>>({});
  const look = useRef<HTMLElement>(null);
  const lastCard = useRef<HTMLButtonElement>(null);
  const selected = outfit(catalog, preview);
  const worn = state && outfit(catalog, state.equipped);

  async function submit(action: CollectionAction, fromLocker = false) {
    const result = await change(action);
    if (!result) return;
    if (!fromLocker && document.activeElement === document.body) look.current?.focus({ preventScroll: true });
    if ("error" in result) {
      if (action.action === "buy" && ["PRICE_CHANGED", "NOT_FOR_SALE"].includes(result.error)) {
        setStalePrices(prices => ({ ...prices, [action.itemId]: action.expectedPrice }));
        router.refresh();
      }
      return;
    }
    setPreview(result.equipped);
  }

  function actionFor(kind: CollectionItem["kind"], item?: CollectionItem) {
    const owned = !item || item.source === "free" || state?.owned.includes(item.id);
    if (item?.source === "achievement" && !owned) return <PixelButton size="sm" disabled>업적 잠금</PixelButton>;
    if (phase === "error") return <PixelButton size="sm" onClick={refresh}>다시 조회</PixelButton>;
    if (phase === "loading") return <PixelButton size="sm" busy>확인 중</PixelButton>;
    if (!state) {
      const buy = item?.source === "shop";
      return <LoginDialog trigger={<PixelButton variant={buy ? "default" : "secondary"} size="sm">
        {buy ? item.price + "P 구매" : item ? "장착" : "칭호 해제"}
      </PixelButton>} />;
    }
    if (state.equipped[kind] === (item?.id ?? null)) return <PixelButton size="sm" disabled>착용 중</PixelButton>;
    if (!owned && item?.source === "shop") {
      if (stalePrices[item.id] === item.price) {
        return <PixelButton size="sm" onClick={() => window.location.reload()}>목록 새로고침</PixelButton>;
      }
      return <Purchase key={item.id + ":" + item.price + ":" + item.endsAt} catalog={catalog} item={item} state={state} busy={busy}
        onBuy={() => void submit({ action: "buy", itemId: item.id, expectedPrice: item.price })} />;
    }
    return <PixelButton size="sm" disabled={busy}
      onClick={() => void submit(item ? { action: "equip", itemId: item.id } : { action: "clearTitle" })}>
      {item ? "장착" : "칭호 해제"}
    </PixelButton>;
  }

  return (
    <main className={styles.layout}>
      <div className={styles.list}>
        <CatalogGrid catalog={catalog} state={state} preview={preview} onPreview={(item, button, keyboard) => {
          lastCard.current = button;
          setPreview(current => ({ ...current, [item.kind]: item.id }));
          const narrow = window.matchMedia("(max-width: 850px)").matches;
          if (keyboard || narrow) {
            look.current?.scrollIntoView({ block: narrow ? "start" : "nearest" });
            look.current?.focus({ preventScroll: true });
          }
        }} />
        {state && <Locker catalog={catalog} state={state} busy={busy} notice={notice}
          onEquip={item => void submit(item ? { action: "equip", itemId: item.id } : { action: "clearTitle" }, true)} />}
      </div>
      <aside ref={look} tabIndex={-1} className={styles.preview} aria-label="조합 미리보기">
        <PixelPanel>
          <div className={styles.between}>
            <h2>조합 미리보기</h2>
            {state ? <PixelPoints points={state.points} /> : <small>미리보기 무료</small>}
          </div>
          <div className={styles.stage}>
            <Appearance {...selected} />
            <strong dir="auto">{session?.profile.publicProfile.nickname ?? "관전자"}</strong>
          </div>
          {(["avatar", "title"] as const).map(kind => {
            const item = selected[kind];
            return (
              <div key={kind} className={styles.buy} role="group" aria-label={kinds[kind] + " 미리보기"}>
                <div>
                  <small>{kinds[kind]}{item && " · " + grades[item.grade]}</small>
                  <div>{item?.source === "achievement" && <Medal />}{item?.name ?? "칭호 없음"}</div>
                  {item?.source === "shop" && <small>{period(item)}</small>}
                  {item?.source === "free" && <small>무료</small>}
                  {item?.source === "achievement" && <>
                    <p>{item.condition}</p><small>{state?.owned.includes(item.id) ? "업적 보상 보유" : "달성 시 자동 지급"}</small>
                  </>}
                </div>
                {actionFor(kind, item)}
              </div>
            );
          })}
          <div className={styles.between}>
            <button type="button" className={styles.clear} onClick={() => {
              const card = lastCard.current;
              if (card?.isConnected) card.focus();
              else document.getElementById("shop-items")?.focus();
            }}>목록으로</button>
            {selected.title && <button className={styles.clear} type="button" onClick={() => {
              setPreview(current => ({ ...current, title: null }));
              look.current?.focus({ preventScroll: true });
            }}>칭호 없이 미리보기</button>}
          </div>
          {worn && <div className={styles.worn}>
            <Avatar item={worn.avatar} size={48} />
            <div><strong>착용 중</strong><br />{worn.avatar.name} · {worn.title?.name ?? "칭호 없음"}</div>
          </div>}
          <p className={styles.note}>구매한 종류만 자동 장착됩니다. 다른 종류는 현재 착용한 상태를 유지합니다.</p>
          {phase === "error" && <p role="alert">보관함을 불러오지 못했습니다. 다시 조회해 주세요.</p>}
          {phase === "guest" && <small>구매·장착과 내 보관함은 로그인 후 이용할 수 있어요.</small>}
          <p role="status">{notice}</p>
        </PixelPanel>
      </aside>
    </main>
  );
}
