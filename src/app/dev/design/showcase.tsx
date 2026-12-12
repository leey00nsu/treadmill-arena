"use client";

import { useEffect, useRef, useState } from "react";
import { Close } from "@radix-ui/react-dialog";
import { PixelArt, PixelIcon } from "@/shared/ui/pixel/pixel-assets";
import {
  PixelBadge, PixelButton, PixelDialog, PixelHeader, PixelPanel, PixelPoints,
  PixelTab, PixelTabContent, PixelTabList, PixelTabs,
} from "@/shared/ui/pixel/pixel-ui";
import { EffectsShowcase } from "./effects-showcase";
import { Cards, RacerArt, Rank, rate, roster, Stats, type Racer, type Selection } from "./racers";
import styles from "./showcase.module.css";

function Account() {
  const [signedIn, setSignedIn] = useState(true);
  return (
    <PixelDialog title="예시 계정" description="헤더만 전환됩니다. 실제 로그인과 포인트에는 영향이 없습니다."
      trigger={signedIn ? (
        <button type="button" className={styles.account} aria-label="예시 계정 1,250P">
          <svg width="44" height="44" viewBox="0 0 22 22" shapeRendering="crispEdges" aria-hidden="true">
            <path fill="#eee3cb" d="M6 0h10v2h3v2h2v3h1v8h-1v3h-2v2h-3v2H6v-2H3v-2H1v-3H0V7h1V4h2V2h3z" />
            <path fill="#807774" d="M7 1h8v2h3v2h2v3h1v6h-1v3h-2v2h-3v2H7v-2H4v-2H2v-3H1V8h1V5h2V3h3z" />
            <path fill="#121212" d="M4 8h14v7h-2v3h-3v1H9v-1H6v-3H4z" />
            <path fill="#ffc297" d="M6 11h10v5h-2v2H8v-2H6z" />
            <path fill="#151515" d="M5 10h12v2H7v2H5zm3 2h2v2H8zm5 0h2v2h-2z" />
            <path fill="#ac3137" d="M3 10V8h2V6h2V4h7v1h2v2h1v2h3v2H3z" />
            <path fill="#ff6958" d="M6 7h1V5h6v2h2v2H6z" />
            <path fill="#ffdf36" d="M9 6h3v2H9zm-6 3h17v1H3z" />
          </svg>
          <PixelPoints points={1250} />
        </button>
      ) : <PixelButton variant="default" size="sm">로그인 예시</PixelButton>}>
      {signedIn && <div className={styles.line}>태런너 <PixelPoints points={1250} /></div>}
      <Close asChild>
        <PixelButton variant="default" onClick={() => setSignedIn(!signedIn)}>
          {signedIn ? "로그인 전 보기" : "로그인 후 보기"}
        </PixelButton>
      </Close>
    </PixelDialog>
  );
}

function Profile({ racer }: { racer: Racer }) {
  return (
    <PixelPanel className={styles.profile}>
      <h2>{racer.name}</h2>
      <div className={styles.podium}><RacerArt racer={racer} /></div>
      <Stats racer={racer} />
      <p>통산 승률 {rate(racer)} · 우승 {racer.wins}회</p>
      <PixelDialog title={racer.name + " 상세 정보"} description="기본 레이서 · 능력치와 전적 예시"
        trigger={<PixelButton variant="default"><PixelIcon name="play" />상세 정보 보기</PixelButton>}>
        <Stats racer={racer} />
        <div className={styles.line}>총 경기 299회 <PixelBadge tone="success">{racer.wins}승</PixelBadge></div>
      </PixelDialog>
    </PixelPanel>
  );
}

function Gallery(selection: Selection) {
  return (
    <div className={styles.columns}>
      <section>
        <h2><PixelIcon name="flag" />레이서 도감 <PixelBadge>승률 예시</PixelBadge></h2>
        <Cards {...selection} gallery />
      </section>
      <Profile racer={selection.selected} />
    </div>
  );
}


function Leaderboard() {
  return (
    <div className={styles.columns}>
      <section>
        <h2><PixelArt name="trophy" size={32} />레이서 랭킹 <PixelBadge>전적 예시</PixelBadge></h2>
        <PixelPanel className={styles.table}>
          <table aria-label="레이서 랭킹">
            <thead><tr><th>순위</th><th>레이서</th><th>승률</th><th>우승</th><th>경기</th></tr></thead>
            <tbody>
              {roster.map((racer, i) => (
                <tr key={racer.id}>
                  <td><Rank index={i} /></td>
                  <th scope="row"><span><RacerArt racer={racer} />{racer.name}</span></th>
                  <td>{rate(racer)}</td><td>{racer.wins}</td><td>299</td>
                </tr>
              ))}
            </tbody>
          </table>
        </PixelPanel>
      </section>
      <Profile racer={roster[0]} />
    </div>
  );
}

function RewardDemo() {
  const [state, setState] = useState<"idle" | "busy" | "success" | "error">("idle");
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function simulate(result: "success" | "error") {
    if (timer.current !== undefined) return;
    setState("busy");
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setState(result);
    }, 1500);
  }

  return (
    <div className={styles.reward}>
      <div><PixelArt name="coin" size={48} />+10P</div>
      <p role="status" data-state={state}>
        {{ idle: "보상 대기 중", busy: "보상 확인 중…", success: "보상 수령 완료 (예시)",
          error: "보상을 확인하지 못했습니다. 다시 시도해 주세요." }[state]}
      </p>
      <PixelButton variant="default" busy={state === "busy"} disabled={state === "success"}
        onClick={() => simulate("success")}>
        {state === "error" ? "다시 시도" : state === "busy" ? "처리 중…" : "수령 예시"}
      </PixelButton>
      <PixelButton disabled={state === "busy"} onClick={() => simulate("error")}>오류 예시</PixelButton>
    </div>
  );
}

function Records() {
  return (
    <div className={styles.columns}>
      <section>
        <h2><PixelIcon name="clock" />내 기록 <PixelBadge>기록 예시</PixelBadge></h2>
        <PixelTabs defaultValue="all">
          <PixelTabList aria-label="기록 종류">
            <PixelTab value="all">경기 기록</PixelTab>
            <PixelTab value="mine">내 레이서</PixelTab>
          </PixelTabList>
          <PixelTabContent value="all">
            <PixelPanel className={styles.table}>
              <table aria-label="경기 기록">
                <thead><tr><th>라운드</th><th>우승 레이서</th><th>시간</th><th>결과</th></tr></thead>
                <tbody>
                  {roster.slice(0, 5).map((racer, i) => (
                    <tr key={racer.id}>
                      <th scope="row">#{(12486 - i).toLocaleString("ko-KR")}</th>
                      <td><span><RacerArt racer={racer} />{racer.name}</span></td>
                      <td>{["01:00", "00:58", "00:51", "00:55", "00:49"][i]}</td>
                      <td>{i === 0 ? <PixelBadge tone="success">+32P</PixelBadge>
                        : i % 2 ? <PixelBadge tone="warning">실패</PixelBadge> : "미참여"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </PixelPanel>
          </PixelTabContent>
          <PixelTabContent value="mine">
            <PixelPanel className={styles.empty}>
              <p>아직 출전한 내 레이서가 없습니다.</p>
              <p>‘레이서 만들기’로 등록한 사물이 우승하면 레이서 우승 보상을 받습니다.</p>
            </PixelPanel>
          </PixelTabContent>
        </PixelTabs>
      </section>
      <PixelPanel className={styles.profile}>
        <h2>일일 출석 보상</h2>
        <div className={styles.coins}>
          <PixelArt name="coin" size={64} /><PixelArt name="coin" size={88} /><PixelArt name="coin" size={64} />
        </div>
        <p>+10P · 실제 지급되지 않습니다.</p>
        <PixelDialog title="출석 보상 예시" description="처리 상태만 바뀌며 포인트는 그대로 유지됩니다."
          trigger={<PixelButton variant="default" size="lg">보상 확인</PixelButton>}>
          <RewardDemo />
        </PixelDialog>
      </PixelPanel>
    </div>
  );
}

export function Showcase() {
  const [selected, onSelect] = useState<Racer>(roster[0]);
  return (
    <PixelTabs defaultValue="arena" className={styles.showcase}>
      <PixelHeader account={<Account />}>
        <PixelTabList aria-label="디자인 예시">
          <PixelTab value="arena">경기장</PixelTab>
          <PixelTab value="gallery">레이서 도감</PixelTab>
          <PixelTab value="ranking">랭킹</PixelTab>
          <PixelTab value="records">내 기록</PixelTab>
        </PixelTabList>
      </PixelHeader>
      <PixelTabContent value="arena"><EffectsShowcase selected={selected} onSelect={onSelect} /></PixelTabContent>
      <PixelTabContent value="gallery"><Gallery selected={selected} onSelect={onSelect} /></PixelTabContent>
      <PixelTabContent value="ranking"><Leaderboard /></PixelTabContent>
      <PixelTabContent value="records"><Records /></PixelTabContent>
    </PixelTabs>
  );
}
