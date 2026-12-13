import { useState } from "react";
import type { CollectionItem, CollectionState, Equipment } from "@/entities/collection/types";
import { PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { Avatar, grades, kinds, Medal, TitleBadge, type Catalog } from "./appearance";
import art from "./appearance.module.css";
import styles from "./shop.module.css";

const sources = { all: "전체", free: "무료", shop: "상점", achievement: "업적" };
type Source = keyof typeof sources;
const time = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium",
});

export function period(item: Extract<CollectionItem, { source: "shop" }>) {
  return item.endsAt ? time.format(new Date(item.endsAt)) + "까지 (한국 시간)" : "상시 판매";
}

export function CatalogGrid({ catalog, state, preview, onPreview }: {
  catalog: Catalog;
  state?: CollectionState;
  preview: Equipment;
  onPreview: (item: CollectionItem, button: HTMLButtonElement, keyboard: boolean) => void;
}) {
  const [kind, setKind] = useState<CollectionItem["kind"]>("avatar");
  const [source, setSource] = useState<Source>("all");
  const avatars = catalog.filter(item => item.kind === "avatar");
  const titles = catalog.filter(item => item.kind === "title");
  const items = { avatar: avatars, title: titles };
  const filtered = (by: Source) => items[kind].filter(item => by === "all" || item.source === by);
  return (
    <PixelPanel className={styles.catalog}>
      <div className={styles.between}>
        <h1 id="shop-items" tabIndex={-1}>아이템 상점</h1>
        <small>{avatars.length} × {titles.length} · {avatars.length * titles.length}가지 조합</small>
      </div>
      <div className={styles.categories} role="group" aria-label="종류">
        {(["avatar", "title"] as const).map(key => (
          <button key={key} type="button" aria-pressed={kind === key} onClick={() => {
            setKind(key);
            if (source !== "all" && !items[key].some(item => item.source === source)) setSource("all");
          }}>{kinds[key]} {items[key].length}</button>
        ))}
      </div>
      <div className={styles.filters} role="group" aria-label="획득처">
        {(Object.keys(sources) as Source[]).map(key => {
          const count = filtered(key).length;
          return count > 0 && <button key={key} type="button" aria-pressed={source === key}
            onClick={() => setSource(key)}>{sources[key]} {count}</button>;
        })}
      </div>
      <div className={styles.grid}>
        {filtered(source).map(item => {
          const selected = preview[kind] === item.id;
          const worn = state?.equipped[kind] === item.id;
          const owned = state?.owned.includes(item.id);
          const reward = item.source === "achievement";
          return (
            <button type="button" key={item.id} className={styles.card} data-kind={kind} aria-pressed={selected}
              onClick={event => onPreview(item, event.currentTarget, event.detail === 0)}>
              <small className={art.tone} data-grade={item.grade}>
                {reward && <Medal />}{grades[item.grade]}
              </small>
              {selected && <PixelIcon name="check" size={20} className={styles.check} />}
              {kind === "avatar" ? <><Avatar item={item} size={72} /><strong>{item.name}</strong></>
                : <TitleBadge item={item} />}
              {reward && <span className={styles.condition}>{item.condition}</span>}
              {item.source === "shop" && item.endsAt && <span className={styles.condition}>{period(item)}</span>}
              <b data-locked={reward && !owned}>
                {worn ? "착용 중" : item.source === "free" ? "무료" : owned ? "보유"
                  : item.source === "achievement" ? "업적 잠금" : item.price + "P"}
              </b>
            </button>
          );
        })}
      </div>
    </PixelPanel>
  );
}
