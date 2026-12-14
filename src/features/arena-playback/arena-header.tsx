import Link from "next/link";
import type { ReactNode } from "react";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import type { usePixelFeedback } from "@/shared/ui/pixel/use-pixel-effects";
import { ArenaSettings } from "./arena-settings";
import styles from "./arena.module.css";

const pages = [
  { href: "/", label: "홈" },
  { href: "/arena", label: "경기장" },
  { href: "/racers", label: "레이서" },
  { href: "/shop", label: "상점" },
  { href: "/rankings", label: "랭킹" },
] as const;

export function ArenaHeader({ page, feedback, children }: {
  page: typeof pages[number]["label"] | "내 프로필" | "내 업적";
  feedback: ReturnType<typeof usePixelFeedback>;
  children: ReactNode;
}) {
  const Logo = page === "경기장" ? "h1" : "div";
  return (
    <PixelPanel className={styles.header} role="banner">
      <Logo className={styles.logo}>
        <PixelArt name="header" label={page === "경기장" ? "트레드밀 아레나 경기장" : ""} size={216} />
      </Logo>
      <nav className={styles.navigation} aria-label="주 메뉴">
        {pages.map(({ href, label }) => (
          <Link key={href} href={href} prefetch={false} aria-current={page === label ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <div className={styles.actions}>
        <ArenaSettings feedback={feedback} />
        {children}
      </div>
    </PixelPanel>
  );
}
