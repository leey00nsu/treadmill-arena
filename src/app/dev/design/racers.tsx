import Image from "next/image";
import { PixelRacerCard, PixelStat } from "@/shared/ui/pixel/pixel-ui";
import styles from "./showcase.module.css";

// Presentation-only fixtures. Clip the studio backdrop without changing catalog assets.
export const roster = [
  { id: "cola-can", name: "콜라 캔", odds: "3.20", wins: 128, stats: [2, 2, 3, 4, 3],
    silhouette: "polygon(32% 11%,37% 9%,50% 8%,64% 9%,67% 11%,67% 14%,72% 24%,71% 84%,67% 90%,61% 92%,50% 93%,39% 92%,33% 90%,29% 84%,28% 24%,32% 14%)" },
  { id: "watermelon", name: "수박", odds: "4.60", wins: 114, stats: [5, 3, 2, 5, 2],
    silhouette: "ellipse(29% 29.5% at 50% 53%)" },
  { id: "banana", name: "바나나", odds: "5.10", wins: 103, stats: [1, 2, 1, 2, 2],
    silhouette: "polygon(64% 19%,69% 18%,72% 23%,76% 34%,81% 39%,84% 46%,83% 57%,79% 67%,73% 74%,63% 80%,54% 83%,41% 83%,30% 79%,22% 73%,16% 63%,19% 60%,32% 64%,45% 67%,54% 65%,61% 61%,66% 53%,70% 36%,69% 29%)" },
  { id: "rubber-duck", name: "러버덕", odds: "7.80", wins: 95, stats: [2, 4, 3, 2, 4],
    silhouette: "polygon(32% 38%,35% 29%,40% 23%,46% 21%,49% 18%,54% 18%,57% 21%,63% 26%,66% 34%,65% 43%,62% 50%,71% 49%,78% 46%,81% 48%,84% 56%,83% 67%,78% 77%,70% 83%,47% 85%,35% 83%,27% 78%,22% 70%,23% 63%,27% 57%,36% 52%,27% 48%,25% 40%,27% 38%)" },
  { id: "brick", name: "벽돌", odds: "2.40", wins: 85, stats: [5, 5, 1, 1, 5],
    silhouette: "polygon(8% 35%,28% 21%,91% 45%,92% 48%,91% 67%,73% 84%,10% 56%)" },
  { id: "milk-carton", name: "우유팩", odds: "6.50", wins: 79, stats: [3, 3, 1, 1, 4],
    silhouette: "polygon(40% 14%,59% 16%,59% 21%,65% 27%,65% 84%,53% 89%,33% 86%,33% 28%,40% 20%)" },
  { id: "tennis-ball", name: "테니스공", odds: "8.20", wins: 72, stats: [1, 3, 5, 5, 1],
    silhouette: "circle(32% at 50% 51%)" },
  { id: "toy-car", name: "미니카", odds: "4.90", wins: 67, stats: [2, 2, 2, 2, 4],
    silhouette: "polygon(12% 40%,32% 34%,53% 33%,58% 35%,65% 42%,79% 46%,89% 50%,88% 56%,82% 62%,64% 66%,60% 71%,54% 70%,49% 66%,48% 62%,28% 56%,24% 60%,20% 59%,16% 55%,16% 49%,12% 46%)" },
] as const;

export type Racer = (typeof roster)[number];
export type Selection = { selected: Racer; onSelect: (racer: Racer) => void };

export function RacerArt({ racer }: { racer: Racer }) {
  return (
    <span className={styles.art} data-racer={racer.id}>
      <Image alt="" src={`/racers/base/${racer.id}.png`} width={48} height={48}
        style={{ clipPath: racer.silhouette }} draggable={false} />
    </span>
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
