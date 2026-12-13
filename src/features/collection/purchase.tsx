import { useEffect, useState } from "react";
import type { CollectionItem, CollectionState } from "@/entities/collection/types";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton } from "@/shared/ui/pixel/pixel-ui";
import { kinds, outfit, type Catalog } from "./appearance";
import { period } from "./catalog-grid";
import styles from "./shop.module.css";

type Offer = Extract<CollectionItem, { source: "shop" }>;

export function Purchase({ catalog, item, state, busy, onBuy }: {
  catalog: Catalog;
  item: Offer;
  state: CollectionState;
  busy: boolean;
  onBuy: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [expired, setExpired] = useState(false);
  const deadline = item.endsAt;
  useEffect(() => {
    if (!deadline) return;
    const end = Date.parse(deadline);
    let timer: number;
    function check() {
      const remaining = end - Date.now();
      if (remaining <= 0) setExpired(true);
      else timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
    }
    timer = window.setTimeout(check, 0);
    return () => window.clearTimeout(timer);
  }, [deadline]);

  const other = item.kind === "avatar" ? "title" : "avatar";
  const keep = outfit(catalog, state.equipped)[other];
  const after = state.points - item.price;
  if (expired) return <PixelButton size="sm" disabled>판매 종료</PixelButton>;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PixelButton size="sm" variant="default" disabled={busy}
          aria-label={item.name + " " + kinds[item.kind] + " " + item.price + "P 구매"}>{item.price}P 구매</PixelButton>
      </DialogTrigger>
      <DialogContent className={`${theme.theme} ${styles.receipt} rounded-none`}>
        <DialogTitle className="pr-8">구매하고 장착할까요?</DialogTitle>
        <DialogDescription className={styles.details}>
          <strong>{item.name} · {kinds[item.kind]} · {item.price}P</strong>
          <span>{period(item)}</span>
          <span>잔액 {state.points.toLocaleString("ko-KR")}P → {after < 0
            ? <b>부족 ({-after}P 더 필요)</b> : after.toLocaleString("ko-KR") + "P"}</span>
          <span>구매 즉시 {kinds[item.kind]} 자동 장착</span>
          <span>기존 {kinds[other]} 유지 · {keep?.name ?? "칭호 없음"}</span>
        </DialogDescription>
        <div className={styles.between}>
          <PixelButton onClick={() => setOpen(false)}>취소</PixelButton>
          <PixelButton variant="default" disabled={after < 0 || busy} onClick={() => {
            setOpen(false);
            onBuy();
          }}>구매 확정</PixelButton>
        </div>
      </DialogContent>
    </Dialog>
  );
}
