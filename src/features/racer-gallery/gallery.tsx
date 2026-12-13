"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { sortGalleryRacers, type GalleryRacer, type GallerySort } from "@/entities/racer/gallery";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/shared/ui/dialog";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import { PixelSelect } from "@/shared/ui/pixel/pixel-select";
import theme from "@/shared/ui/pixel/pixel-theme.module.css";
import { PixelButton, PixelPanel, PixelRacerCard, PixelStat } from "@/shared/ui/pixel/pixel-ui";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import { Portrait, Thumbnail } from "./portrait";
import styles from "./gallery.module.css";

const sortOptions = [
  { value: "winRate", label: "승률순" },
  { value: "wins", label: "우승순" },
  { value: "latest", label: "최신순" },
] satisfies { value: GallerySort; label: string }[];

function desktop() {
  return window.matchMedia("(min-width: 761px)");
}

function subscribe(callback: () => void) {
  const media = desktop();
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function rate({ career }: GalleryRacer) {
  return career.winRate === null ? "기록 없음" : `${Math.round(career.winRate * 1000) / 10}%`;
}

function RecordSummary({ racer }: { racer: GalleryRacer }) {
  const { totalRaces, totalWins } = racer.career;
  const stats = [
    ["무게", racer.mass, 1.6], ["접지력", racer.friction, 1], ["탄성", racer.restitution, 1],
    ["구름성", racer.rollingScore, 100], ["안정성", racer.stabilityScore, 100],
  ] as const;
  return (
    <>
      <section className={styles.stats} aria-label={racer.name + " 레이서 능력치"}>
        {stats.map(([label, amount, max]) => (
          <PixelStat key={label} label={label} amount={amount}
            value={Math.max(0, Math.min(5, Math.round(5 * amount / max))) as 0 | 1 | 2 | 3 | 4 | 5} />
        ))}
      </section>
      <p className={styles.summary}>
        <span>통산 {totalRaces.toLocaleString("ko-KR")}전 {totalWins.toLocaleString("ko-KR")}승</span>
        <strong>승률 {rate(racer)}</strong>
      </p>
    </>
  );
}

function Details({ racer, reduced, close, restore }: {
  racer: GalleryRacer;
  reduced: boolean;
  close: () => void;
  restore: () => void;
}) {
  const ranks = racer.career.recentRanks;
  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent className={`${theme.theme} ${pixel.frame} ${pixel.dialog} ${styles.dialog} overflow-visible rounded-none border-0 p-0`}
        onCloseAutoFocus={event => { event.preventDefault(); restore(); }}>
        <DialogTitle className={styles.title}>{racer.name}</DialogTitle>
        <DialogDescription className="sr-only">레이서 능력치와 통산 전적, 최근 확정 순위</DialogDescription>
        <div className={`${styles.body} ${pixel.scroll}`} tabIndex={0}>
          <Portrait racer={racer} reduced={reduced} />
          <p className={styles.tags}>{racer.tags.join(" ")}</p>
          <RecordSummary racer={racer} />
          <section className={styles.recent}>
            <h3>최근 출전 <small>최신 경기부터</small></h3>
            {ranks.length ? (
              <ol>{ranks.map((rank, index) => (
                <li key={index} data-first={rank === 1}>{rank}위</li>
              ))}</ol>
            ) : <p>기록 없음</p>}
          </section>
        </div>
        <PixelButton variant="default" onClick={close}>닫기</PixelButton>
      </DialogContent>
    </Dialog>
  );
}

function CatalogNotice({ failed }: { failed: boolean }) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  return (
    <PixelPanel className={styles.notice}>
      <p role="status">{failed ? "레이서 정보를 불러오지 못했습니다." : "아직 공개된 레이서가 없습니다."}</p>
      <PixelButton busy={busy} onClick={() => startTransition(() => router.refresh())}>
        {busy ? "불러오는 중…" : failed ? "다시 시도" : "새로고침"}
      </PixelButton>
    </PixelPanel>
  );
}

export function RacerGallery({ racers, reduced }: { racers: GalleryRacer[] | null; reduced: boolean }) {
  const wide = useSyncExternalStore<boolean | null>(subscribe, () => desktop().matches, () => null);
  const [sort, setSort] = useState<GallerySort>("winRate");
  const [selection, setSelection] = useState<string>();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const selectedCard = useRef<HTMLButtonElement>(null);
  const ordered = sortGalleryRacers(racers ?? [], sort);
  const selected = ordered.find(racer => racer.id === selection) ?? ordered[0];

  function showDetails(button: HTMLButtonElement) {
    opener.current = button;
    setOpen(true);
  }

  function restore() {
    (opener.current?.isConnected ? opener.current : selectedCard.current)?.focus();
  }

  return (
    <main>
      <div className={styles.toolbar}>
        <h1><PixelIcon name="flag" />레이서 도감 {racers && <span>{racers.length}</span>}</h1>
        {selected && (
          <PixelSelect label="정렬 기준" placeholder="정렬" value={sort} options={sortOptions}
            className={styles.sort} onChange={value => {
              setSelection(selected.id);
              setSort(value as GallerySort);
            }} />
        )}
      </div>
      {!selected ? <CatalogNotice failed={!racers} /> : (
        <div className={styles.layout}>
          <ul className={styles.cards} aria-label="레이서 목록">
            {ordered.map(racer => (
              <li key={racer.id}>
                <PixelRacerCard className={styles.card} name={racer.name} art={<Thumbnail racer={racer} />}
                  selected={racer.id === selected.id} ref={racer.id === selected.id ? selectedCard : undefined}
                  aria-haspopup={wide ? undefined : "dialog"}
                  onClick={event => {
                    setSelection(racer.id);
                    if (!wide) showDetails(event.currentTarget);
                  }}>
                  <span className={styles.rate}><span className="sr-only">승률 </span>{rate(racer)}</span>
                </PixelRacerCard>
              </li>
            ))}
          </ul>
          {wide !== false && (
            <aside aria-label="선택한 레이서">
              <PixelPanel className={styles.panel}>
                <h2 aria-live="polite">{selected.name}</h2>
                {open || !wide ? <div className={styles.portrait}><Thumbnail racer={selected} /></div> :
                  <Portrait key={selected.glbUrl} racer={selected} reduced={reduced} />}
                <RecordSummary racer={selected} />
                <PixelButton variant="default" aria-haspopup="dialog" onClick={event => showDetails(event.currentTarget)}>
                  <PixelArt name="trophy" />상세 정보 보기
                </PixelButton>
              </PixelPanel>
            </aside>
          )}
          {open && <Details racer={selected} reduced={reduced} close={() => setOpen(false)} restore={restore} />}
        </div>
      )}
    </main>
  );
}
