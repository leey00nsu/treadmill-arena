export type Grade = "common" | "rare" | "epic" | "legendary";

export type CollectionItem = {
  id: string;
  name: string;
  kind: "avatar" | "title";
} & (
  | { source: "free"; grade: "basic" }
  | { source: "shop"; grade: Grade; price: number; endsAt: string | null }
  | { source: "achievement"; grade: Grade; condition: string; status: "coming_soon" }
);

export type Equipment = { avatar: string; title: string | null };
export type CollectionState = {
  points: number;
  owned: string[];
  equipped: Equipment;
};

export type CollectionAction =
  | { action: "buy"; itemId: string; expectedPrice: number }
  | { action: "equip"; itemId: string }
  | { action: "clearTitle" };
