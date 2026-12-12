import type { ReactNode } from "react";
import Image from "next/image";
import { viewingSecondsAtTick } from "@/shared/replay/timing";
import type { Elimination } from "@/shared/replay/result";
import pixel from "@/shared/ui/pixel/pixel-ui.module.css";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import {
  PixelBadge, PixelPanel, PixelRacerCard, PixelTab, PixelTabContent, PixelTabList, PixelTabs,
} from "@/shared/ui/pixel/pixel-ui";
import type { ArenaRace } from "./scene";
import type { ArenaView } from "./camera";
import styles from "./arena.module.css";

type BoardProps = {
  race: ArenaRace;
  out: readonly Elimination[];
};

export function Feed({ race, out }: BoardProps) {
  return (
    <div className={styles.feed} aria-label="탈락 피드" role="log">
      <strong>KO!</strong>
      {out.length === 0 ? <span>탈락 없음</span> : (
        <ol className={pixel.scroll} tabIndex={0} aria-label="탈락 기록">
          {out.slice().reverse().map(({ racerId, tick }) => (
            <li key={racerId}>{race.entries.find(e => e.racerId === racerId)?.name}
              <time>{viewingSecondsAtTick(tick).toFixed(2)}초</time>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function Cheers() {
  return (
    <div className={styles.cheers}>
      <PixelIcon name="heart" />응원 <span>준비 중</span>
    </div>
  );
}

export function Roster({ race, out, view, hidden, ready, choose, sound, reward }: BoardProps & {
  reward: ReactNode;
  view: ArenaView;
  hidden: number;
  ready: boolean;
  choose: (view: ArenaView) => void;
  sound: (cue: "click" | "select") => void;
}) {
  const result = race.status === "RESULT";
  const entries = result
    ? race.rankings.map(row => race.entries.find(entry => entry.racerId === row.racerId)!)
    : race.entries;
  return (
    <PixelTabs className={styles.roster} defaultValue="entries" onValueChange={() => sound("click")}>
      <PixelTabList className={styles.tabs} aria-label="경기 정보">
        <PixelTab value="entries">베팅</PixelTab>
        <PixelTab value="cheer">응원</PixelTab>
        <PixelTab value="history">내역</PixelTab>
      </PixelTabList>
      <PixelTabContent value="entries" className={styles.content}>
        <PixelPanel className={styles.lineup}>
          {reward}
          <h2>
            {result ? <><PixelArt name="trophy" />최종 순위</> : <><PixelIcon name="flag" />출전 레이서</>}
            {result ? <PixelBadge tone="action">확정</PixelBadge> :
              <PixelBadge tone="info">{ready && out.length ? "생존 " + (entries.length - out.length) + " / " : ""}{entries.length}종</PixelBadge>}
          </h2>
          <p>{result ? "우승 · " + entries[0].name : ready ? "레이서 카드를 눌러 추적하세요" : "레이서 추적 대기"}</p>
          <ol className={`${styles.cards} ${pixel.scroll}`} tabIndex={0} aria-label="레이서 명단">
            {entries.map(({ name, racerId, thumbnailUrl, laneIndex }, i) => {
              const selected = (view.mode === "follow" || view.mode === "winner") && view.lane === laneIndex;
              const eliminated = ready && out.some(e => e.racerId === racerId);
              const champion = result && i === 0;
              return (
                <li key={racerId} data-out={!result && eliminated} data-winner={champion}>
                  <PixelRacerCard name={name} className={styles.card}
                    selected={selected} disabled={!ready || !!(hidden & (1 << laneIndex))}
                    aria-label={result ? (i + 1) + "위 " + name : name + (eliminated ? " 탈락" : " 추적")}
                    onClick={() => {
                      sound(selected ? "click" : "select");
                      choose(selected ? { mode: "front" } : { mode: "follow", lane: laneIndex });
                    }}
                    art={<span className={styles.art} data-racer={racerId}>
                      {thumbnailUrl && <Image unoptimized width={80} height={80} src={thumbnailUrl} alt="" draggable={false} />}
                    </span>}>
                    <b>{result ? i + 1 + "위" : eliminated ? "KO" : selected ? "추적" : String(laneIndex + 1).padStart(2, "0")}</b>
                  </PixelRacerCard>
                </li>
              );
            })}
          </ol>
          <small>베팅 준비 중</small>
        </PixelPanel>
      </PixelTabContent>
      <PixelTabContent value="cheer"><PixelPanel><Cheers /></PixelPanel></PixelTabContent>
      <PixelTabContent value="history">
        <PixelPanel className={styles.history}>
          <h2><PixelIcon name="clock" />이번 경기 탈락 내역</h2>
          {!ready && <p>탈락 피드 대기</p>}
          {ready && !out.length && <p>탈락 없음</p>}
          {ready && out.map(({ racerId, tick }) => (
            <div key={racerId}>{race.entries.find(e => e.racerId === racerId)?.name}
              <time>{viewingSecondsAtTick(tick).toFixed(2)}초</time>
            </div>
          ))}
          <small>개인 내역 준비 중</small>
        </PixelPanel>
      </PixelTabContent>
    </PixelTabs>
  );
}
