import { getBaseRacerSeedRows } from "@/entities/racer/base-racers";
import { RacerThumbnail } from "@/entities/racer/thumbnail";
import { PixelRacerCard, PixelStat } from "@/shared/ui/pixel/pixel-ui";
import styles from "./showcase.module.css";

const thumbnails = new Map(getBaseRacerSeedRows().map(row => [row.id, row.thumbnailUrl]));

// 배당과 전적은 디자인 예시용이다.
export const roster = [
  { id: "cola-can", name: "콜라 캔", odds: "3.20", wins: 128, stats: [2, 2, 3, 4, 3] },
  { id: "watermelon", name: "수박", odds: "4.60", wins: 114, stats: [5, 3, 2, 5, 2] },
  { id: "banana", name: "바나나", odds: "5.10", wins: 103, stats: [1, 2, 1, 2, 2] },
  { id: "rubber-duck", name: "러버덕", odds: "7.80", wins: 95, stats: [2, 4, 3, 2, 4] },
  { id: "brick", name: "벽돌", odds: "2.40", wins: 85, stats: [5, 5, 1, 1, 5] },
  { id: "milk-carton", name: "우유팩", odds: "6.50", wins: 79, stats: [3, 3, 1, 1, 4] },
  { id: "tennis-ball", name: "테니스공", odds: "8.20", wins: 72, stats: [1, 3, 5, 5, 1] },
  { id: "toy-car", name: "미니카", odds: "4.90", wins: 67, stats: [2, 2, 2, 2, 4] },
] as const;

export type Racer = (typeof roster)[number];
export type Selection = { selected: Racer; onSelect: (racer: Racer) => void };

export function RacerArt({ racer }: { racer: Racer }) {
  return (
    <RacerThumbnail id={racer.id} src={thumbnails.get(racer.id) ?? null} size={48} className={styles.art} />
  );
}

export function Stats({ racer }: { racer: Racer }) {
  return (
    <div className={styles.stats} role="group" aria-label={racer.name + " 레이서 능력치"}>
      {["무게", "접지력", "탄성", "구름성", "안정성"].map((label, i) => (
        <PixelStat key={label} label={label} value={racer.stats[i]} />
      ))}
    </div>
  );
}

export function rate(racer: Racer) {
  return (racer.wins / 299 * 100).toFixed(1) + "%";
}

export function Cards({ selected, onSelect, gallery = false }: Selection & { gallery?: boolean }) {
  return (
    <div className={gallery ? styles.gallery : styles.roster} role="group" aria-label="레이서 선택">
      {roster.map(racer => (
        <PixelRacerCard key={racer.id} selected={selected === racer} onClick={() => onSelect(racer)}
          name={racer.name} art={<RacerArt racer={racer} />}>
          {gallery ? rate(racer) : racer.odds + "×"}
        </PixelRacerCard>
      ))}
    </div>
  );
}
export function Rank({ index }: { index: number }) {
  return <span className={styles.rank} data-place={index + 1}>{index + 1}</span>;
}
