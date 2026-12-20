"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Image from "next/image";
import { useId, useRef, useState } from "react";
import { PixelIcon } from "./pixel-assets";
import theme from "./pixel-theme.module.css";
import { PixelButton } from "./pixel-ui";
import pixel from "./pixel-ui.module.css";
import { PrivacyPolicy } from "./privacy-policy";
import { usePixelFeedback } from "./use-pixel-effects";
import styles from "./first-visit.module.css";

type GuideProps = { onEnter?: (enabled: boolean) => void };

// Mount inside the portal so each reopening starts with the current preference.
function Guide({ onEnter }: GuideProps) {
  const { arenaSound, confirmSound, reduced } = usePixelFeedback();
  const [choice, setChoice] = useState<boolean | null>(onEnter ? null : !arenaSound.muted);
  const title = useRef<HTMLHeadingElement>(null);
  const label = useId();

  return (
    <Dialog.Content className={`${theme.theme} ${pixel.frame} ${styles.dialog}`} data-reduced={reduced}
      onOpenAutoFocus={event => {
        event.preventDefault();
        title.current?.focus({ preventScroll: true });
      }}
      onEscapeKeyDown={event => { if (onEnter) event.preventDefault(); }}
      onInteractOutside={event => { if (onEnter) event.preventDefault(); }}
      onKeyDown={event => event.stopPropagation()}>
      <div className={`${styles.guide} ${pixel.scroll}`}>
        <header className={styles.row}>
          <div>
            <Dialog.Title ref={title} tabIndex={-1}>누가 끝까지 버틸까요?</Dialog.Title>
            <Dialog.Description>러닝머신 위에 마지막까지 남은 레이서가 우승해요!</Dialog.Description>
          </div>
          <Image src="/racers/arcade-v2/rubber-duck.png" width={74} height={74} unoptimized alt="" />
        </header>
        <section>
          <h3>로그인 없이 바로 플레이</h3>
          <p>경기장에 처음 입장하면 새 게스트는 오늘의 출석 보상 10P를 바로 받아요. 다음 날부터는 매일 직접 받으세요. (한국 시간)</p>
          <p>도감에서 레이서를 살펴보고 무료 포인트로 베팅하거나 응원과 야유를 보내세요. 업적과 상점에서 아바타와 칭호를 모을 수 있어요.</p>
        </section>
        <section>
          <h3 className={styles.gold}>게스트 기록을 지키려면</h3>
          <p>기록은 서버에 저장돼요. 이 브라우저의 사이트 데이터를 지우거나 마지막 활동 후 90일이 지나면 복구할 수 없어요. 기존 회원으로 전환한 뒤 로그아웃하면 게스트로 자동 복귀해요. 공용 기기에서는 다른 사람도 기록을 볼 수 있어요.</p>
          <p>계정 메뉴에서 Google로 새 회원이 되면 기록을 유지하고 랭킹에 참여할 수 있어요.</p>
          <div className={styles.row}>
            <small>닉네임과 장착한 아바타·칭호가 공개돼요.</small>
            <PrivacyPolicy />
          </div>
        </section>
        <section>
          <div className={styles.row}>
            <b id={label}>게임 소리</b>
            <div className={styles.buttons} role="group" aria-labelledby={label}>
              <PixelButton aria-pressed={choice === false} onClick={() => setChoice(false)}>끄기</PixelButton>
              <PixelButton aria-pressed={choice === true} onClick={() => setChoice(true)}>켜기 <span aria-hidden="true">♪</span></PixelButton>
            </div>
          </div>
          <small aria-live="polite" className={styles.hint}>
            {choice === null ? "소리를 켜거나 꺼 주세요. 나중에 설정에서 바꿀 수 있어요."
              : `소리 ${choice ? "켜기" : "끄기"} 선택 · 설정에서 채널별 음량을 조절할 수 있어요.`}
          </small>
          <div className={styles.buttons}>
            {onEnter ? (
              <PixelButton variant="default" disabled={choice === null} onClick={() => {
                if (choice !== null) onEnter(choice);
              }}>
                경기장 입장하기 <PixelIcon name="play" />
              </PixelButton>
            ) : <>
              <Dialog.Close asChild><PixelButton>닫기</PixelButton></Dialog.Close>
              <Dialog.Close asChild>
                <PixelButton variant="default" onClick={() => confirmSound(!!choice)}>설정 적용</PixelButton>
              </Dialog.Close>
            </>}
          </div>
        </section>
      </div>
    </Dialog.Content>
  );
}

export function FirstVisitDialog({ onEnter }: GuideProps) {
  return (
    <Dialog.Root open={onEnter ? true : undefined}>
      {!onEnter && <Dialog.Trigger asChild>
        <PixelButton size="sm" className={styles.reopen}>안내 다시 보기</PixelButton>
      </Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay}>
          <Guide onEnter={onEnter} />
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
