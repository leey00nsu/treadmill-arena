export type Grade = "common" | "rare" | "epic" | "legendary";

export type CollectionItem = {
  id: string;
  name: string;
  kind: "avatar" | "title";
} & (
  | { source: "free"; grade: "basic" }
  | { source: "shop"; grade: Grade; price: number; endsAt: string | null }
  | { source: "achievement"; grade: Grade; condition: string; appearanceId?: string }
);

export type Equipment = { avatar: string; title: string | null };
export type CollectionState = {
  points: number;
  owned: string[];
  // Owner-only additions to the fixed shop catalog, discarded with the session.
  extraItems?: CollectionItem[];
  equipped: Equipment;
};

export type CollectionAction =
  | { action: "buy"; itemId: string; expectedPrice: number }
  | { action: "equip"; itemId: string }
  | { action: "clearTitle" };
