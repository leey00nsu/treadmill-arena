import { notFound } from "next/navigation";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { AssetShowcase } from "./asset-showcase";
import { Showcase } from "./showcase";
import styles from "./showcase.module.css";

export const metadata = {
  title: "픽셀 디자인 시스템 · 트레드밀 아레나",
  robots: { index: false, follow: false },
};

export default function DesignPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return (
    <main className={`${theme.theme} ${styles.page}`}>
      <Showcase />
      <AssetShowcase />
    </main>
  );
}
