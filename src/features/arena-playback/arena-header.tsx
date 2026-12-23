import Link from "next/link";
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { PixelPanel } from "@/shared/ui/pixel/pixel-ui";
import { ArenaSettings } from "./arena-settings";
import styles from "./arena.module.css";

export const publicPages = [
  { href: "/", label: "홈" },
  { href: "/arena", label: "경기장" },
  { href: "/racers", label: "레이서" },
  { href: "/shop", label: "상점" },
  { href: "/rankings", label: "랭킹" },
] as const;

export const HeaderSlot = createContext<HTMLDivElement | null>(null);

// Session controls and dialogs still unmount with their page.
export function HeaderAccount({ children }: { children: ReactNode }) {
  const slot = useContext(HeaderSlot);
  return slot && createPortal(children, slot);
}

export function ArenaHeader({ path, accountRef, account }: {
  account: ReactNode;
  path: string;
  accountRef: Ref<HTMLDivElement>;
}) {
  const navigation = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    // Back and Forward can leave focus on a link for the previous page.
    const nav = navigation.current;
    if (nav?.contains(document.activeElement)) {
      nav.querySelector<HTMLAnchorElement>('[aria-current="page"]')?.focus({ preventScroll: true });
    }
  }, [path]);
  return (
    <PixelPanel className={styles.header} role="banner">
      <div className={styles.logo}>
        <PixelArt name="header" label="" size={216} />
      </div>
      <nav ref={navigation} aria-label="주 메뉴" className={styles.navigation}>
        {publicPages.map(({ href, label }) => (
          <Link key={href} href={href} prefetch={false} aria-current={path === href ? "page" : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      <div className={styles.actions}>
        <ArenaSettings path={path} />
        <div className={styles.account}>{account}<div ref={accountRef} /></div>
      </div>
    </PixelPanel>
  );
}
