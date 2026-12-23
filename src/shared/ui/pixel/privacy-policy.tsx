"use client";

import * as Dialog from "@radix-ui/react-dialog";
import theme from "./pixel-theme.module.css";
import { PixelButton } from "./pixel-ui";
import pixel from "./pixel-ui.module.css";
import { usePixelFeedback } from "./use-pixel-effects";
import styles from "./first-visit.module.css";

const privacyEmail = "code.orangutan.business@gmail.com";

function PolicyContent() {
  const { reduced } = usePixelFeedback();
  return (
    <Dialog.Content className={`${theme.theme} ${pixel.frame} ${styles.dialog}`} data-reduced={reduced}
      onKeyDown={event => event.stopPropagation()}>
      <div className={styles.policy}>
        <header className={styles.row}>
          <Dialog.Title>개인정보처리방침</Dialog.Title>
          <Dialog.Close asChild><PixelButton size="sm">닫기</PixelButton></Dialog.Close>
        </header>
        <div className={`${pixel.scroll} ${styles.text}`} tabIndex={0}>
          <Dialog.Description>
            <strong className={styles.gold}>트레드밀 아레나 개인정보처리방침</strong><br />
            시행 예정일　2026년 12월 18일
          </Dialog.Description>
          <h3>운영자와 개인정보 문의</h3>
          <p>
            운영자　코드오랑우탄<br />
            문의　<a href={`mailto:${privacyEmail}`}>{privacyEmail}</a>
          </p>
          <h3>관전과 게스트 플레이</h3>
          <p>경주 중계와 관전자 수 표시에 접속 상태를 사용합니다.
            회원과 게스트는 계정당 한 명, 계정이 없는 관전자는 연결당 한 명으로 집계합니다.</p>
          <p>경기장 입장 시 이용할 계정이 없으면 자동 닉네임과 함께 게스트 계정을 만듭니다.
            게임 기록은 서버에 저장하고, 같은 브라우저에서 계정을 확인하고 복귀할 때 쿠키를 사용합니다.
            중복 발급과 반복 요청을 막기 위해 브라우저 식별값의 해시, 발급 요청 번호의 해시, 요청 시각과 횟수를 처리합니다.</p>
          <p>게스트 대량 생성을 막기 위해 같은 브라우저에서는 첫 발급부터 24시간에 3회, 같은 IP에서는 직전 60분에 30회까지 새로 발급합니다.
            IP별 발급 이력에는 원문 주소를 저장하지 않고 비밀 키로 만든 해시와 발급 시각을 기록합니다.
            IP별 이력은 60분, 브라우저별 발급 횟수는 24시간이 지나면 제한에 사용하지 않으며 이후 정리 작업에서 순차 삭제합니다.</p>
          <p>이 브라우저의 사이트 데이터를 삭제하거나 다른 기기로 옮기면 게스트 기록을 복구할 수 없습니다.
            공용 기기에서는 다른 사용자도 해당 게스트의 기록에 접근할 수 있습니다.</p>
          <h3>로그인과 계정 보호</h3>
          <p>Google에서 계정 식별자, 이름, 이메일, 프로필 사진을 받아 회원을 구분하고 계정을 연결합니다.
            계정 메뉴에는 본인의 이름과 사진을 표시합니다.
            로그인 유지와 비정상 접근 방지를 위해 인증 정보와 세션 쿠키를 사용하며 접속 IP와 브라우저 정보가 기록될 수 있습니다.</p>
          <p>Google 인증 후 새 회원이 되면 게스트 기록을 그대로 사용합니다.
            기존 회원은 두 계정의 잔액을 확인한 뒤 전환을 선택합니다. 두 계정의 기록은 분리되며
            로그아웃하거나 회원 세션이 만료되면 같은 브라우저에서 유효한 이전 게스트로 자동 복귀합니다.</p>
          <h3>게임 기록과 공개 범위</h3>
          <p>관전한 경기, 베팅과 포인트 거래, 응원·야유, 전광판 신청, 업적과 수집품을 기록해 정산, 보상, 랭킹과 서비스 운영에 사용합니다.
            다른 관전자에게는 게임 닉네임, 장착 아바타·칭호, 응원과 송출 문구, 공개 순위와 기록이 보일 수 있습니다.
            랭킹에는 Google 회원만 참여합니다. 새 회원은 게스트에서 전환한 경우에도 랭킹 공개가 기본으로 켜져 있습니다.
            게스트 시절의 유효한 기록도 원래 활동일에 반영됩니다.</p>
          <p>랭킹 공개를 켜면 참여 조건을 충족한 부문의 기록이 공개됩니다. 적중률·최다 연승·업적·응원 외에
            이번 주·이번 달 베팅 수익과 전체 보유 포인트도 포함됩니다. 이전에 금액만 따로 숨겼더라도 랭킹 공개 설정을 따릅니다.
            베팅 수익은 정산 지급액에서 원금을 뺀 합계이며, 보유 포인트는 현재 잔액과 미정산 베팅 원금의 합계입니다.
            프로필에서 랭킹 공개를 끄면 모든 기간과 부문의 순위표에서 제외됩니다. 개별 베팅과 거래 내역은 공개하지 않습니다.</p>
          <h3>보유 기간과 파기</h3>
          <p>게스트 이용과 복귀는 마지막 활동 후 90일이 지나면 만료됩니다.
            만료된 세션과 복귀 정보는 이후 서버 정리 작업에서 순차 삭제합니다.
            계정과 거래 기록은 미정산 베팅, 환불, 미처리 주문 처리와 포인트 원장 보존을 위해 유지합니다.
            기존 회원으로 전환하기 위한 확인 요청은 5분간 유효합니다.</p>
          <p>Google 회원의 로그인 세션은 기본 7일간 유효하며 이용 중 갱신될 수 있습니다.
            로그아웃이 완료되면 해당 세션을 삭제하고 쿠키를 만료시킵니다.
            로그인·시스템 운영 로그는 발생 30일 후부터 순차 삭제합니다.</p>
          <p>계정과 게임 기록은 회원 서비스를 제공하는 동안 유지합니다.
            계정 정보, 포인트 원장과 업적 기록에는 30일 자동 삭제가 적용되지 않습니다.
            이용 목적이 끝나면 법령상 보존 의무가 있는 경우를 제외하고 지체 없이 파기합니다.
            보존 의무가 있는 정보는 분리해 해당 기간만 보관합니다.</p>
          <h3>브라우저 설정</h3>
          <p>첫 안내 완료 여부와 소리 설정은 사이트 데이터를 삭제할 때까지 이 브라우저에 저장합니다.
            동작 줄이기는 세션 쿠키로 기억합니다.
            게스트 발급을 다시 시도할 때 같은 요청을 확인하기 위해 요청 번호를 임시 저장합니다.
            쿠키와 사이트 데이터 저장을 차단하면 게스트 플레이와 로그인 유지가 제한될 수 있습니다.</p>
          <h3>외부 서비스</h3>
          <p>Google로 로그인할 때 Google 인증을 사용합니다.
            전광판 문구를 새로 검토할 때 해당 문구를 OpenAI API에 암호화된 연결로 보냅니다.
            반복 호출을 제한하기 위해 서버에 계정 식별자, 브라우저 식별값의 해시, 계정 종류와 호출 시각을 기록합니다.
            계정 식별자나 이메일, 브라우저 식별값은 외부 검토에 보내지 않습니다.
            문구에 개인정보를 넣지 마세요.
            전광판을 신청하지 않아도 다른 기능을 이용할 수 있습니다.</p>
          <h3>보호 조치와 이용자 권리</h3>
          <p>개인 내역은 본인의 세션을 확인한 뒤 제공하고 관리 기능은 권한이 있는 운영자로 제한합니다.
            Google 회원은 프로필에서 닉네임을 수정하거나 랭킹 공개를 끌 수 있습니다.</p>
          <p>열람·정정·삭제·처리정지 또는 동의 철회를 원하시면 위 문의처로 게임 닉네임과 요청 사항을 보내세요.
            본인 확인 후 처리 결과를 안내합니다.
            비밀번호나 인증 코드는 보내지 마세요.</p>
        </div>
      </div>
    </Dialog.Content>
  );
}

export function PrivacyPolicy() {
  return (
    <Dialog.Root>
      <Dialog.Trigger className={styles.link}>개인정보처리방침</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={`${styles.overlay} ${styles.top}`}>
          <PolicyContent />
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
