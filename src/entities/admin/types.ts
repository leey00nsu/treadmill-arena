import type { RaceRetentionMetrics, ReplayRetentionMetrics } from "@/shared/db/schema";

// Browser-safe response contracts. Instants are UTC, calendar dates are Korean local dates.
export const adminCategories = ["race", "user", "points", "achievement", "usage", "system"] as const;
export type AdminCategory = typeof adminCategories[number];
export type AdminPeriod = "today" | "week" | "custom" | "all";

export const standardPointTypes = {
  DAILY: "일일 출석 보상", RELIEF: "파산 구제", COLLECTION_PURCHASE: "상점 구매",
  GOLDEN_CHEER: "황금 확성기", MARQUEE_PURCHASE: "전광판 신청", BET: "경기 베팅",
  PAYOUT: "경기 정산 지급", REFUND: "베팅 환급", MARQUEE_REFUND: "전광판 환급",
  ADMIN_CREDIT: "관리자 지급", ADMIN_DEBIT: "관리자 차감",
} as const;
export const pointTypes = {
  ...standardPointTypes,
  LOCAL_ADJUSTMENT: "개발 포인트 조정", LOCAL_GOLDEN_REFUND: "황금 확성기 미송출 환급",
  UNKNOWN: "미등록 거래",
} as const;
export type AdminPointType = keyof typeof pointTypes;
export const eventNames = {
  BETTING_OPENED: "베팅 개시", BETTING_CLOSED: "베팅 마감", RACE_STARTED: "경주 시작",
  RACE_FINISHED: "경주 결과", RACE_CANCELLED: "경기 취소", SETTLEMENT: "베팅 정산",
  SIGNUP: "회원 가입", LOGIN: "로그인", NICKNAME_CHANGED: "닉네임 변경",
  POINTS: "포인트", ACHIEVEMENT_ON: "업적 달성", ACHIEVEMENT_OFF: "업적 해제",
  PURCHASE: "상점 구매 완료", GOLDEN_ACCEPTED: "황금 확성기 접수", GOLDEN_BROADCAST: "황금 확성기 송출",
  MARQUEE_ACCEPTED: "전광판 접수", MARQUEE_STARTED: "전광판 송출 시작",
  MARQUEE_COMPLETED: "전광판 송출 완료", MARQUEE_CANCELLED: "전광판 취소",
  SERVER_STARTED: "서버 시작", PREPARATION_FAILED: "경기 준비 실패", DB_RETRY: "DB 재시도",
  DB_RECOVERED: "DB 복구", LOG_RECOVERED: "로그 복구",
} as const;
export type AdminOverview = {
  asOf: string;
  status: "WAITING" | "BETTING" | "LOCKED" | "RACING" | "RESULT" | "CANCELLED";
  roundNumber: number | null;
  roundDate: string | null;
  dailyRoundNumber: number | null;
  participantCount: number | null;
  viewerCount: number;
  seatCount: number;
  seatCapacity: number;
};
type RetentionJob<T> = {
  attemptedAt: string;
  succeededAt: string | null;
  failedAt: string | null;
  processed: number;
  failures: number;
  measurement: { measuredAt: string; stale: boolean; metrics: T } | null;
};
export type AdminRetention = {
  races: RetentionJob<RaceRetentionMetrics> | null;
  replays: RetentionJob<ReplayRetentionMetrics> | null;
};
export type AdminUser = { userId: string; nickname: string | null; points: number };
export type AdminUsers = { items: AdminUser[]; hasMore: boolean };
export type AdminAction = {
  id: string; actorId: string; reason: string; occurredAt: string;
  before: number | boolean; after: number | boolean;
};
export type AdminLog = {
  key: string;
  occurredAt: string;
  category: AdminCategory;
  kind: keyof typeof eventNames;
  summary: string;
  result: string;
  userId: string | null;
  nickname: string | null;
  roundNumber: number | null;
  roundDate: string | null;
  dailyRoundNumber: number | null;
  ledgerId: string | null;
  detail: {
    scheduledAt?: string; resultReason?: "ALL_OUT"; winnerRacerId?: string; racerId?: string; count?: number;
    itemId?: string; itemName?: string; achievementId?: string; achievementName?: string;
    action?: AdminAction; pointType?: AdminPointType; amount?: number; balanceAfter?: number;
  };
};
export type AdminTransaction = AdminLog & {
  category: "points"; kind: "POINTS"; ledgerId: string; userId: string;
  detail: { pointType: AdminPointType; amount: number; balanceAfter: number };
};
export type AdminPage<T> = {
  asOf: string; startsAt: string | null; endsBefore: string | null;
  items: T[]; nextCursor: string | null;
};
export type AdminLogs = AdminPage<AdminLog> & {
  collectionStartedAt: string; retentionCutoff: string;
  real: Pick<AdminPage<never>, "asOf" | "startsAt" | "endsBefore">;
};
// Decimal strings preserve wide integer sums. Development adjustments and
// unclassified entries are signed like net. Extra buckets appear only when used.
export type AdminTotals = {
  issued: string; spent: string; bets: string; payouts: string; refunds: string;
  adminCredit: string; adminDebit: string; net: string;
  byType: Record<keyof typeof standardPointTypes, string> & Partial<Record<AdminPointType, string>>;
};
export type AdminPoints = AdminPage<AdminTransaction> & { ledgerCount: string; totals: AdminTotals };

export type AdminRequest = { targetId: string; requestId: string; reason: string };
export type AdminPointRequest = AdminRequest & {
  direction: "credit" | "debit"; amount: number; expectedPoints: number;
};
export type AdminPointReceipt = {
  actionId: string; ledgerId: string; targetId: string; occurredAt: string;
  beforePoints: number; afterPoints: number;
};

export type AdminAchievements = {
  targetId: string;
  items: {
    id: string; name: string; category: string; condition: string; rewardName: string;
    enabled: boolean; firstCompletedAt: string | null;
  }[];
};
export type AdminAchievementRequest = AdminRequest & {
  achievementId: string; expectedEnabled: boolean; enabled: boolean;
};
export type AdminAchievementReceipt = {
  actionId: string; targetId: string; achievementId: string; occurredAt: string;
  beforeEnabled: boolean; afterEnabled: boolean;
};
