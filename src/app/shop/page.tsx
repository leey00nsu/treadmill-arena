import { publicCatalog } from "@/entities/collection/catalog";
import { Shop } from "@/features/collection/shop";
import { pageMetadata } from "../site-metadata";

export function generateMetadata() {
  return pageMetadata("/shop");
}

export default function ShopPage() {
  return <Shop catalog={publicCatalog} />;
}
