import type { QueryClient } from "@tanstack/react-query";
import { readQuery, runMutation } from "@/shared/lib/query/client";
import {
  MARQUEE_PRICE, type MarqueeDisplay, type MarqueeEstimate, type MarqueeReceipt, type PublicMarquee,
} from "@/shared/marquee";
import { marqueeReasons, type MarqueeReason } from "@/shared/marquee-input";

type Account = { scope: string; expiresAt: string; points: number; marquee: PublicMarquee };
export type OrderPage = Account & {
  display: Omit<MarqueeDisplay, "message">;
  items: MarqueeReceipt[];
  nextCursor: string | null;
};
type Result = Account & { order: MarqueeReceipt | null; replay?: boolean };
export type ReviewLimit = { serverTimeMs: number; dailyUntilMs: number | null; retryAtMs: number };
type Problem = { code: string; reason?: MarqueeReason } & Partial<ReviewLimit>;
export type Purchase = { requestId: string; expectedPrice: number; message: string };
export type Action = { kind: "buy" | "check"; input: Purchase } | { kind: "cancel"; input: MarqueeReceipt };

const kst = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export function koreanTime(ms: number) {
  return kst.format(ms);
}

function duration(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return seconds < 60 ? `${seconds}초` : `${Math.floor(seconds / 60)}분 ${seconds % 60}초`;
}

export function estimateText(next: MarqueeEstimate, now: number) {
  if (next.startsAtMs === null) return `대기 ${next.position}번째 · 송출 일시 중단`;
  if (next.position === null) return "즉시 시작";
  if (next.startsAtMs <= now) return "순번 확인 중…";
  return `대기 ${next.position}번째 · 약 ${duration(next.startsAtMs - now)} 후`;
}

export function orderText(order: MarqueeReceipt, board: PublicMarquee, now: number) {
  switch (order.status) {
    case "COMPLETED": return "송출 완료";
    case "CANCELLED": return `취소 · ${order.price}P 환급`;
    case "WAITING": return estimateText(order.queue!, now);
    case "ACTIVE": {
      const left = order.remainingMs! - (board.paused ? 0 : now - board.serverTimeMs);
      if (left <= 0) return "종료 확인 중…";
      return `${board.paused ? "송출 일시 중단" : "송출 중"} · ${duration(left)} 남음`;
    }
  }
}

// Only a daily block has a midnight deadline. A rolling limit can span two dates.
export function reviewLimitNotice(limit: ReviewLimit, now: number) {
  if (limit.dailyUntilMs !== null && now < limit.dailyUntilMs) {
    return { text: "오늘은 더 이상 검토할 수 없습니다.", nextMs: limit.dailyUntilMs };
  }
  const seconds = Math.ceil((limit.retryAtMs - now) / 1000);
  if (seconds <= 0) return null;
  return { text: `${seconds}초 후 다시 검토할 수 있습니다.`, nextMs: limit.retryAtMs - (seconds - 1) * 1000 };
}

export function problemText(problem: Problem) {
  switch (problem.code) {
    case "MESSAGE_REJECTED":
      return "미접수 · " + (problem.reason && Object.hasOwn(marqueeReasons, problem.reason)
        ? marqueeReasons[problem.reason] : "문구를 수정해 주세요.");
    case "REVIEW_UNAVAILABLE":
    case "APPROVAL_REQUIRED": return "검토가 어려워 접수되지 않았습니다. 차감 없이 종료했으니 잠시 후 다시 신청해 주세요.";
    case "INSUFFICIENT_POINTS": return "포인트가 부족합니다. 잔액을 확인하고 다시 신청해 주세요.";
    case "PRICE_CHANGED": return "가격이 변경됐습니다. 새로고침 후 가격을 확인해 주세요.";
    case "KEY_CONFLICT": return "기존 신청과 정보가 다릅니다. 내 주문을 확인해 주세요.";
    case "NOT_WAITING": return "이미 송출을 시작해 취소할 수 없습니다.";
    case "NOT_FOUND": return "해당 예약을 찾지 못했습니다. 내 주문을 다시 확인해 주세요.";
    case "BALANCE_LIMIT": return "보유 한도를 넘어 환급할 수 없습니다. 포인트 사용 후 다시 취소해 주세요.";
    default: return "요청을 처리할 수 없습니다. 새로고침 후 다시 시도해 주세요.";
  }
}

export class AccountChanged extends Error {}

const endpoint = "/api/marquee";

async function call<T extends Account>(
  scope: string, signal: AbortSignal, path: string, body?: object,
): Promise<T | Problem> {
  const response = await fetch(path, {
    method: body ? "POST" : "GET", cache: "no-store", credentials: "same-origin", redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    headers: { "X-Wallet-Scope": scope, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (response.status === 401) throw new AccountChanged();
  const data = await response.json();
  signal.throwIfAborted();
  if (data.code === "SESSION_CHANGED") throw new AccountChanged();
  if (response.status >= 500 && data.code !== "REVIEW_UNAVAILABLE") throw new Error();
  if (data.code) return data as Problem;
  if (!response.ok || !data.marquee || !Number.isSafeInteger(data.points)) throw new Error();
  if (data.scope !== scope || !(Date.parse(data.expiresAt) > Date.now())) throw new AccountChanged();
  return data as T;
}

export async function readShop(client: QueryClient, signal: AbortSignal, scope?: string, cursor?: string) {
  if (!scope) {
    const marquee = await readQuery(client, { area: "public", endpoint, scope: null }, signal, async transport => {
      const response = await fetch(endpoint, {
        cache: "no-store", signal: AbortSignal.any([transport, AbortSignal.timeout(10_000)]),
      });
      if (!response.ok) throw new Error();
      return await response.json() as PublicMarquee;
    });
    return { marquee, page: null };
  }
  const orders = endpoint + "/orders";
  const path = cursor ? orders + "?cursor=" + encodeURIComponent(cursor) : orders;
  const page = await readQuery(client, {
    area: "account", endpoint: orders, scope, params: { cursor },
  }, signal, transport => call<OrderPage>(scope, transport, path));
  if ("code" in page) throw new Error();
  return { marquee: page.marquee, page };
}

// A matching message alone cannot distinguish repeated purchases of the same copy.
export function confirmedPurchase(items: MarqueeReceipt[], input: Purchase) {
  return items.find(row => row.requestId === input.requestId && row.message === input.message);
}

export function newPurchase(message: string): Purchase {
  return { message, expectedPrice: MARQUEE_PRICE, requestId: crypto.randomUUID() };
}

type Outcome =
  | { kind: "unknown" }
  | { kind: "limited"; limit: ReviewLimit }
  | { kind: "failed"; text: string; priceChanged: boolean }
  | { kind: "confirmed"; text: string; order: MarqueeReceipt; data: Result };

// A missing receipt isn't a rejection. Never repeat a charge or refund on a timer.
export async function resolveAction(client: QueryClient, scope: string, signal: AbortSignal, action: Action): Promise<Outcome> {
  const { requestId } = action.input;
  async function attempt(path: "orders" | "cancel" | "status", body: object) {
    const identity = { area: "account" as const, scope, endpoint: endpoint + "/" + path };
    const send = (transport: AbortSignal) => call<Result>(scope, transport, identity.endpoint, body);
    try {
      return path === "status"
        ? await readQuery(client, { ...identity, params: { requestId } }, signal, send)
        : await runMutation(client, identity, signal, send);
    } catch (error) {
      // Never chain an old purchase into a receipt lookup under new cookies.
      if (error instanceof AccountChanged || signal.aborted ||
          (error instanceof DOMException && error.name === "AbortError")) throw error;
    }
  }
  const cancel = action.kind === "cancel";
  let data = action.kind === "check" ? undefined : cancel
    ? await attempt("cancel", { orderId: action.input.id })
    : await attempt("orders", action.input);
  if (!data || ("code" in data && data.code === "REVIEW_PENDING")) {
    signal.throwIfAborted();
    data = await attempt("status", { requestId });
    if (!data || "code" in data) return { kind: "unknown" };
  }
  if ("code" in data) {
    const { code, serverTimeMs, dailyUntilMs, retryAtMs } = data;
    if (code === "REVIEW_LIMIT" && typeof serverTimeMs === "number" && typeof retryAtMs === "number" &&
        (dailyUntilMs === null || typeof dailyUntilMs === "number")) {
      return { kind: "limited", limit: { serverTimeMs, dailyUntilMs, retryAtMs } };
    }
    return { kind: "failed", text: problemText(data), priceChanged: code === "PRICE_CHANGED" };
  }
  const { order, marquee } = data;
  if (!order || order.requestId !== requestId || (cancel && order.status !== "CANCELLED")) return { kind: "unknown" };
  const text = cancel ? (data.replay ? "이미 취소된 예약입니다. " : "예약을 취소했습니다. ") + orderText(order, marquee, marquee.serverTimeMs)
    : (data.replay ? "기존 주문 확인 당시" : "접수 확인 당시") + " · " + orderText(order, marquee, marquee.serverTimeMs);
  return { kind: "confirmed", text, order, data };
}
