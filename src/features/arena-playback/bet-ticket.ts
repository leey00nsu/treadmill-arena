import { formatDailyRound, isDailyRound, type DailyRound } from "../../shared/daily-round";
import { MAX_POINTS } from "../../entities/wallet/limits";
import { checkRacerIds, MAX_ID_BYTES } from "../../shared/replay/format";

export type Stake = 1 | 5 | 10 | "ALL-IN";
export type Ticket = {
  scope: string;
  round: number;
  display?: DailyRound;
  name: string;
  body: { raceId: string; racerId: string; amount: Stake; displayedPoints?: number; expectedBet: number; requestId: string };
};

// Older tabs persisted only the cumulative round. Resolve it only by UUID.
export function ticketLabel(ticket: Ticket, current?: DailyRound & { raceId: string }, today?: string) {
  if (ticket.body.raceId === current?.raceId) return "#" + current.dailyRoundNumber;
  const label = ticket.display && isDailyRound(ticket.display) ? formatDailyRound(ticket.display, today) : "";
  return label ? "이전 경기 " + label : "이전 베팅 요청";
}

const key = "arena:pending-bet";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function historyTicket(value?: string) {
  const state = { ...history.state };
  if (value) state[key] = value;
  else if (key in state) delete state[key];
  else return;
  history.replaceState(state, "");
  return history.state?.[key];
}

export function clearTicket() {
  try { sessionStorage.removeItem(key); } catch {}
  try { historyTicket(); } catch {}
}

export function saveTicket(ticket: Ticket, expiresAt: string) {
  const value = JSON.stringify({ ticket, expiresAt });
  try {
    sessionStorage.setItem(key, value);
    if (sessionStorage.getItem(key) === value) {
      try { historyTicket(); } catch {}
      return true;
    }
  } catch {}
  try {
    return historyTicket(value) === value;
  } catch {
    return false;
  }
}

function storedTicket(): string | undefined {
  let value;
  try { value = sessionStorage.getItem(key); } catch {}
  try { value ??= history.state?.[key]; } catch {}
  return value ?? undefined;
}

export function hasTicket() {
  return storedTicket() !== undefined;
}

export function restoreTicket(scope: string): Ticket | undefined {
  const value = storedTicket();
  if (value === undefined) return;
  try {
    const { ticket, expiresAt } = JSON.parse(value);
    const { raceId, racerId, amount, expectedBet, displayedPoints, requestId } = ticket.body;
    checkRacerIds([racerId]);
    if (ticket.scope === scope && typeof expiresAt === "string" && Date.parse(expiresAt) > Date.now() &&
        typeof ticket.name === "string" && Number.isSafeInteger(ticket.round) && ticket.round > 0 &&
        typeof raceId === "string" && uuid.test(raceId) && typeof requestId === "string" && uuid.test(requestId) &&
        new TextEncoder().encode(racerId).length <= MAX_ID_BYTES &&
        Number.isInteger(expectedBet) && expectedBet >= 0 && expectedBet <= MAX_POINTS &&
        (amount === "ALL-IN"
          ? Object.keys(ticket.body).length === 6 && Number.isInteger(displayedPoints) &&
            displayedPoints > 0 && displayedPoints <= MAX_POINTS
          : Object.keys(ticket.body).length === 5 && [1, 5, 10].includes(amount))) return ticket;
  } catch {}
  clearTicket();
}

// Both a POST and a lookup must match the exact original wager.
export function acceptedAmount(ticket: Ticket, data: {
  scope: string;
  receipt: Pick<Ticket["body"], "requestId" | "raceId" | "racerId"> & { amount: number; allIn: boolean };
}) {
  const { receipt } = data;
  const { requestId, raceId, racerId, amount, displayedPoints } = ticket.body;
  if (data.scope !== ticket.scope || receipt.requestId !== requestId || receipt.raceId !== raceId ||
      receipt.racerId !== racerId || receipt.allIn !== (amount === "ALL-IN") ||
      receipt.amount !== (displayedPoints ?? amount)) throw new Error("Unexpected bet receipt");
  return receipt.amount;
}

type BetAccount = {
  scope: string;
  expiresAt: string;
  currentRaceId: string | null;
  currentBet: { raceId: string } | null;
};

type BettingWindow = {
  raceId: string | null;
  bettingOpen?: boolean;
  bettingEndsAt?: string;
  status: string;
};

// A missing receipt alone says nothing about a different key in another tab.
// A retry must also be the exact ticket held by this tab, never a rebuilt wager.
export function canSendTicket(ticket: Ticket, account: BetAccount | undefined, race: BettingWindow | undefined,
  now: number, pending?: { ticket: Ticket; openRaceId?: string }, realNow = now) {
  const { raceId, expectedBet } = ticket.body;
  return expectedBet === 0 && account?.scope === ticket.scope && account.currentRaceId === raceId &&
    account.currentBet === null && realNow < Date.parse(account.expiresAt) &&
    race?.raceId === raceId && race.status === "BETTING" && race.bettingOpen === true &&
    !!race.bettingEndsAt && now < Date.parse(race.bettingEndsAt) &&
    (!pending || (pending.ticket === ticket && pending.openRaceId === raceId));
}
