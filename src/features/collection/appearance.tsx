import type { CollectionItem, Equipment } from "@/entities/collection/types";
import styles from "./appearance.module.css";

export type Catalog = readonly CollectionItem[];
export const grades = { basic: "기본", common: "일반", rare: "희귀", epic: "영웅", legendary: "전설" };
export const kinds = { avatar: "아바타", title: "칭호" };

export function outfit(catalog: Catalog, equipment: Equipment) {
  const avatar = catalog.find(item => item.id === equipment.avatar) ?? catalog.find(item => item.id === "default")!;
  const title = catalog.find(item => item.id === equipment.title);
  return { avatar, title };
}

export function Medal() {
  return (
    <svg role="img" aria-label="업적 전용" className={styles.medal} viewBox="0 0 12 14" shapeRendering="crispEdges">
      <use href="/pixel/collection.svg#medal" />
    </svg>
  );
}

export function Avatar({ item, size, label }: { item: CollectionItem; size: number; label?: string }) {
  return (
    <svg className={styles.face} width={size} height={size} viewBox="0 0 24 24" shapeRendering="crispEdges"
      aria-hidden={!label} role={label ? "img" : undefined} aria-label={label}>
      <use href={"/pixel/collection.svg#" + item.id} />
    </svg>
  );
}

function Ornament({ item }: { item?: CollectionItem }) {
  return <>
    {item?.grade === "legendary" && <i aria-hidden="true" className={styles.shine} />}
    {item?.source === "achievement" && <Medal />}
  </>;
}

export function TitleBadge({ item }: { item?: CollectionItem }) {
  return (
    <span className={styles.badge} data-grade={item?.grade ?? "basic"}>
      <Ornament item={item} />{item?.name ?? "칭호 없음"}
    </span>
  );
}

export function Appearance({ avatar, title, compact = false }: ReturnType<typeof outfit> & { compact?: boolean }) {
  return (
    <div className={styles.look} data-compact={compact}>
      {(!compact || title) && <TitleBadge item={title} />}
      <span className={styles.frame} data-grade={avatar.grade} data-runner={avatar.id === "avatar-cyber-runner"}>
        <Avatar item={avatar} size={compact ? 72 : 120} label={avatar.name} />
        <Ornament item={avatar} />
      </span>
      {compact && <small>{grades[avatar.grade]} 아바타{title && " · " + grades[title.grade] + " 칭호"}</small>}
    </div>
  );
}
