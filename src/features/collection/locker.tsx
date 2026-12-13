import Link from "next/link";
import type { CollectionItem, CollectionState } from "@/entities/collection/types";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { Avatar, TitleBadge, grades, kinds, type Catalog } from "./appearance";
import styles from "./locker.module.css";

export function Locker({ catalog, state, busy, onEquip, notice, profile = false }: {
  catalog: Catalog;
  state: CollectionState;
  busy: boolean;
  onEquip: (item?: CollectionItem) => void;
  notice: string;
  profile?: boolean;
}) {
  return (
    <PixelPanel className={styles.locker} role="region" aria-label="내 보관함">
      <div className={styles.heading}>
        <h2>내 보관함</h2>
        {profile ? <Link href="/shop" prefetch={false}>상점으로 →</Link> : <small>보유한 상품만 장착 가능</small>}
      </div>
      {(["avatar", "title"] as const).map(kind => (
        <div key={kind} className={styles.group} role="group" aria-label={kinds[kind] + " 장착"}>
          <h3>{kinds[kind]}</h3>
          {kind === "title" && <button type="button" aria-pressed={!state.equipped.title}
            aria-disabled={busy || !state.equipped.title} onClick={() => !busy && state.equipped.title && onEquip()}>
            칭호 없음
          </button>}
          {catalog.filter(item => item.kind === kind && state.owned.includes(item.id)).map(item => {
            const worn = state.equipped[kind] === item.id;
            return (
              <button key={item.id} type="button" aria-pressed={worn} aria-disabled={busy || worn}
                onClick={() => !busy && !worn && onEquip(item)}>
                <span className="sr-only">{grades[item.grade]} </span>
                {kind === "avatar" ? <><Avatar item={item} size={24} />{item.name}</> : <TitleBadge item={item} />}
                {worn && <span>착용 중</span>}
              </button>
            );
          })}
        </div>
      ))}
      <p role={profile ? "status" : undefined}>{notice}</p>
    </PixelPanel>
  );
}
