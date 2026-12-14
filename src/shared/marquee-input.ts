export const MARQUEE_MAX_LENGTH = 20;
const segmenter = new Intl.Segmenter("ko", { granularity: "grapheme" });

export function marqueeLength(message: string) {
  return Array.from(segmenter.segment(message)).length;
}

export const marqueeReasons = {
  LENGTH: "공백을 포함해 한 줄에 1~20자로 작성해 주세요.",
  HIDDEN: "줄바꿈, 제어 문자와 숨김 문자를 지워 주세요.",
  PROFANITY: "심한 욕설이나 가족을 모욕하는 표현을 바꿔 주세요.",
  HARASSMENT: "특정 이용자에 대한 비방을 빼고 레이서를 응원해 주세요.",
  HATE: "혐오나 차별 표현을 지워 주세요.",
  SEXUAL: "성적이거나 음란한 표현을 지워 주세요.",
  THREAT: "실제 사람을 위협하는 표현을 지워 주세요.",
  PRIVACY: "전화번호 등 개인정보가 포함된 문구는 등록할 수 없습니다.",
  MESSENGER: "개인 연락처 및 메신저 아이디 공유는 금지되어 있습니다.",
  PROMOTION: "링크나 외부 홍보를 지워 주세요.",
  FRAUD: "사기성 거래를 유도하는 내용을 지워 주세요.",
  CASH_TRADE: "포인트 현금 거래를 유도하는 문구는 등록할 수 없습니다.",
  IMPERSONATION: "운영자 사칭 및 허위 공지성 문구는 등록할 수 없습니다.",
  ADVOCACY: "정치·종교 선동이나 포교 내용을 지워 주세요.",
  CODE: "코드 형식의 문구는 등록할 수 없습니다.",
} as const;
export type MarqueeReason = keyof typeof marqueeReasons;

// Keep the display string byte-for-byte. Only the local filter uses a folded copy.
export function marqueeInputError(message: string): MarqueeReason | undefined {
  if (!message.trim() || message.length > 512 || marqueeLength(message) > MARQUEE_MAX_LENGTH) return "LENGTH";
  // Preserve emoji presentation selectors and joins only in visible emoji sequences.
  const visible = message.replace(/(\p{Extended_Pictographic}|[0-9*#])\ufe0f/gu, "$1")
    .replace(/(\p{Extended_Pictographic}\p{Emoji_Modifier}?)\u200d(?=\p{Extended_Pictographic})/gu, "$1");
  if (/[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u.test(visible) ||
      !visible.replace(/[\s\p{M}]/gu, "")) return "HIDDEN";

  // Match direct words only. Normalizing Hangul or removing separators can invent a word.
  if (/씨발|시발(?!점|역)|개새끼|병신|좆|지랄|fuck|shit/iu.test(message)) return "PROFANITY";
  const folded = message.normalize("NFKC").toLowerCase();
  const phone = /(?:^|\D)(?:0|\+82[ .-]?)(?:1[016789]|2|[3-6][1-5]|70)[ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/u;
  const email = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/u;
  if (phone.test(folded) || email.test(folded)) return "PRIVACY";
  if (/(?:카톡|카카오톡|텔레그램|디스코드|메신저) *(?:아이디|id) *[:=]? *@?[a-z0-9_][\w.-]{2,}/u.test(folded)) {
    return "MESSENGER";
  }
  // Only recognize clear code forms. The sign always draws the original as plain text.
  if (/^ *(?:console\.(?:log|warn|error|info|debug)|print|alert|confirm|prompt) *\(.*\) *;? *$/u.test(folded) ||
      /^ *(?:const|let|var) +[a-z_$][\w$]* *= *\S+/u.test(folded) ||
      /<script\b[^>]*>.*<\/script>/u.test(folded)) return "CODE";
  if (/(?:[a-z]+:\/\/|www\.|[a-z0-9가-힣-]+\.(?:[a-z]{2,}|한국|在线)|(?:\d+\.){3}\d+)/u.test(folded)) {
    return "PROMOTION";
  }
}
