import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { GalleryRacer } from "@/entities/racer/gallery";
import thumbnail from "@/entities/racer/thumbnail.module.css";
import styles from "./gallery.module.css";

export function Thumbnail({ racer }: { racer: GalleryRacer }) {
  return (
    <span className={`${thumbnail.art} ${styles.thumb}`} data-racer={racer.id}>
      <Image unoptimized width={160} height={160} src={racer.thumbnailUrl} alt="" draggable={false} />
    </span>
  );
}

export function Portrait({ racer, reduced }: { racer: GalleryRacer; reduced: boolean }) {
  const { name, glbUrl } = racer;
  const host = useRef<HTMLDivElement>(null);
  const [applyMotion, setController] = useState<((stop: boolean) => void) | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const target = host.current!;
    const pending = new AbortController();
    const { signal } = pending;
    const timer = window.setTimeout(fail, 15000);
    function dispose() {
      window.clearTimeout(timer);
      pending.abort();
    }
    function fail() {
      if (signal.aborted) return;
      dispose();
      setFailed(true);
    }
    async function start() {
      const { showModel } = await import("./preview");
      if (signal.aborted) return;
      const control = await showModel(target, { name, glbUrl }, signal, fail);
      window.clearTimeout(timer);
      if (!signal.aborted) setController(() => control);
    }
    start().catch(fail);
    return dispose;
  }, [name, glbUrl]);

  useEffect(() => { applyMotion?.(reduced); }, [applyMotion, reduced]);

  return (
    <div className={styles.portrait} role="img" aria-label={racer.name + (failed ? " 썸네일" : " 3D 미리보기")}>
      <div className={styles.model} ref={host} />
      <Thumbnail racer={racer} />
      {failed && <span className={styles.failure}>3D 미리보기 불가</span>}
    </div>
  );
}
