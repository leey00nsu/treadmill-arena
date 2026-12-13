import { publicCatalog } from "@/entities/collection/catalog";
import { Shop } from "@/features/collection/shop";

export const metadata = { title: "아이템 상점 | Treadmill Arena" };

export default function ShopPage() {
  return <Shop catalog={publicCatalog} />;
}
