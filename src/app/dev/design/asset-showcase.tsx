import { PixelArt, PixelIcon, pixelIcons } from "@/shared/ui/pixel/pixel-assets";
import { PixelStat } from "@/shared/ui/pixel/pixel-ui";
import styles from "./asset-showcase.module.css";

const swatches = [
  ["black", "바탕"], ["panel", "패널"], ["ink", "본문"], ["action", "행동·우승"],
  ["warning", "LIVE·경고"], ["success", "성공"], ["focus", "정보·포커스"],
] as const;

const stats = [
  ["eye", "관전자", "12,487"], ["clock", "경기 시간", "01:00"],
  ["coin", "보유 포인트", "1,250P"], ["speed-fast", "속도", "11.3 m/s"],
] as const;

export function AssetShowcase() {
  return (
    <section aria-labelledby="pixel-title" className={styles.showcase}>
      <header className={styles.heading}>
        <h1 id="pixel-title">픽셀 디자인 시스템</h1>
        <p>개발용 예시</p>
      </header>
      <div className={styles.board}>
        <div className={styles.brand}>
          <PixelArt name="hero" />
          <div className={styles.compact}><PixelArt name="header" /></div>
        </div>
        <div className={styles.specimen}>
          <h2>Galmuri11 <span>Regular / Bold</span></h2>
          <p>레이서 이름</p>
          <strong>마지막까지포기하지않는트레드밀위의작은귤</strong>
          <dl className={styles.stats}>
            {stats.map(([icon, label, value]) => (
              <div key={icon}>
                <dt>{icon === "coin" ? <PixelArt name="coin" /> : <PixelIcon name={icon} />}{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className={styles.meters}>
            <PixelStat label="최소" value={0} />
            <PixelStat label="중간" value={3} />
            <PixelStat label="최대" value={5} />
          </div>
          <div className={styles.prizes}>
            <span><PixelArt name="crown" />선두</span>
            <span><PixelArt name="trophy" />우승</span>
            <span><PixelArt name="coin" />보상</span>
          </div>
        </div>
      </div>
      <ul aria-label="색상 역할" className={styles.swatches}>
        {swatches.map(([token, role]) => (
          <li key={token}>
            <span style={{ backgroundColor: `var(--pixel-${token})` }} />
            {role}
          </li>
        ))}
      </ul>
      <div className={styles.icons}>
        <h2>Pixelarticons</h2>
        {pixelIcons.map(name => <PixelIcon key={name} name={name} label={name} />)}
      </div>
    </section>
  );
}
