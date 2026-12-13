import type { CollectionItem, CollectionState, Equipment } from "@/entities/collection/types";

export type Catalog = readonly CollectionItem[];

export function accountCatalog(catalog: Catalog, state?: CollectionState): Catalog {
  return [...catalog, ...(state?.extraItems ?? [])];
}

export function avatarSymbol(item: CollectionItem) {
  return item.source === "achievement" ? item.appearanceId ?? item.id : item.id;
}

export function outfit(catalog: Catalog, equipment: Equipment) {
  const avatar = catalog.find(item => item.id === equipment.avatar) ?? catalog.find(item => item.id === "default")!;
  const title = catalog.find(item => item.id === equipment.title);
  return { avatar, title };
}
