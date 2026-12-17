import type { PanelAction } from "../../shared/local-dev/access";
import { createLog } from "./diagnostics";
import { EditError } from "./editor";

type Command = PanelAction | { action: "check" };
const actions: Record<Command["action"], string> = {
  reset: "초기화", check: "연결 점검", create: "계정 생성", login: "전환", logout: "로그아웃", nickname: "닉네임 변경", equip: "장착",
  fault: "장애", points: "포인트", data: "데이터", lineup: "편성", clock: "시계", crowd: "관중",
  bet: "베팅", reaction: "응원", marquee: "전광판", automation: "자동 참여",
};

const operations = {
  preview: "범위 확인", confirm: "재확인", pause: "일시정지", resume: "재개", stop: "중지", start: "시작", normal: "1배속", double: "2배속",
  hour: "+1시간", day: "+1일", week: "+7일", month: "다음 달 1일 0시",
  ten: "마감 10초 전", close: "마감", result: "결과 직전", next: "다음 경기", end: "제어 종료",
  reserve: "예약", repeat: "반복", clear: "전체 해제", resize: "인원 설정", enter: "입장", leave: "퇴장",
  fill: "좌석 채우기", now: "즉시", send: "전송", golden: "황금 확성기", submit: "신청", cancel: "취소",
  preset: "프리셋", progress: "진행도", grant: "지급", revoke: "회수", purchase: "구매", remove: "제거",
  record: "전적", set: "설정", credit: "지급", debit: "차감", enable: "적용", disable: "해제", expire: "세션 만료",
};
const faults = { stream: "SSE 차단", delay: "응답 지연", replay: "리플레이 실패", bet: "베팅 응답 유실", review: "검수 오류" };
const outcomes = {
  shortage: "인원 부족", duplicate: "중복", poor: "잔액 부족", closed: "마감", missing: "미출전", limit: "한도",
  cooldown: "재전송 제한", eliminated: "탈락", departed: "퇴장", noBet: "베팅 없음", rejected: "검수 반려",
  delayed: "검수 지연", failed: "처리 오류", limited: "검수 한도",
};
type Batch = { requested: number; accepted: number } & Partial<Record<keyof typeof outcomes, number>>;

// Use fixed labels even for domain errors. Never save the original error text.
const causes: [RegExp, string][] = [
  [/잔액이 부족/, "잔액 부족"], [/잔액 한도/, "지급 예약 포함 잔액 한도 초과"], [/포인트 범위/, "포인트 범위 초과"],
  [/이미 처리/, "중복 요청"], [/이미 사용 중인 닉네임/, "닉네임 중복"], [/이미 보유/, "이미 보유한 상품"],
  [/베팅이 마감/, "베팅 마감"], [/탈락|생존 레이서/, "생존 대상 없음 또는 미출전"],
  [/먼저 중지|진행 중/, "다른 실행 진행 중"], [/명 부족/, "참여 인원 부족"], [/입장 상태/, "대기 광고·입장 상태 확인 필요"],
  [/이미 달성/, "이미 달성한 업적"], [/업적 처리/, "업적 처리 대기"], [/업적/, "업적·목표 조건 불일치"],
  [/판매 기간/, "판매 기간 종료"], [/상품/, "장착·회수 대상 아님"], [/출석/, "오늘 출석 보상 지급 완료"],
  [/지난 시점|지났습니다/, "이동할 시점 경과"], [/경기 계산/, "경기 계산 미완료"], [/리플레이 게시/, "리플레이 게시 대기"],
  [/물리 설정/, "트랙·물리 설정 변경"], [/이미 다음 경기/, "다음 경기 예약 중"], [/레이서|레인/, "출전 조건 불일치"],
  [/편성 후|편성을 기다려/, "경기 편성 대기"], [/변경|현재 경기 편성/, "대상 또는 상태 변경 · 다시 확인 필요"],
];

function reason(error: unknown) {
  if (!(error instanceof EditError)) return "세션·DB 연결 및 처리 결과 확인 필요";
  return causes.find(([pattern]) => pattern.test(error.message))?.[1] ?? "실행 조건 불일치 · 현재 상태 확인 필요";
}

export function createCommandLog(log = createLog()) {
  function label(command: Command) {
    if (command.action === "crowd" && command.op === "clear") return "관중 전체 퇴장";
    const detail = "op" in command ? operations[command.op] : "mode" in command ? operations[command.mode] : "";
    const fault = "fault" in command ? faults[command.fault] : "";
    return [actions[command.action], fault, detail].filter(Boolean).join(" ");
  }
  return {
    after: log.after,
    request(command: Command) {
      const count = "count" in command && Number.isSafeInteger(command.count) ? " · " + command.count + "명" : "";
      log.add("request", label(command) + count);
    },
    success(command: Command, shortage = 0) {
      // The crowd owner reports these after the last delivery, even for scheduled work.
      if (command.action === "reaction" || (command.action === "marquee" && command.op === "submit") ||
          (command.action === "bet" && command.op === "now")) return;
      if (shortage) log.add("rejected", label(command) + " · 인원 부족 " + shortage);
      else log.add("success", label(command));
    },
    failure(command: Command, error: unknown) {
      log.add("rejected", label(command) + " · " + reason(error));
    },
    batch(command: Command, result: Batch) {
      const details = (Object.keys(outcomes) as (keyof typeof outcomes)[]).flatMap(key => {
        const count = result[key];
        return count && Number.isSafeInteger(count) ? [outcomes[key] + " " + count] : [];
      });
      const message = label(command) + " · " + result.accepted + "/" + result.requested + "건 성공";
      log.add(result.accepted === result.requested ? "success" : "rejected", [message, ...details].join(" · "));
    },
  };
}

const runtime = globalThis as typeof globalThis & { arenaCommandEvents?: ReturnType<typeof createLog> };
export const commandLog = createCommandLog(runtime.arenaCommandEvents ??= createLog());
