import "server-only";

import { randomInt } from "node:crypto";
import type { Client } from "pg";
import { BetConflict, placeBet } from "@/entities/betting/store";
import type { WalletTransaction } from "@/entities/wallet/ledger";
import { readCurrentRace } from "../race-lifecycle/current.server";
import type { CurrentRace } from "../race-lifecycle/snapshot";
import {
  bettingOpen, controlReservation, distribute, selectBettors, stakeFor,
  type BetCommand, type Bettor, type Reservation,
} from "./betting";
import { EditError } from "./editor";
import { liveRacers } from "./reactions";

type Result = {
  round: number; requested: number; accepted: number; amount: number;
  shortage: number; duplicate: number; poor: number; closed: number; missing: number; limit: number;
};

export async function bettingStatus(client: Client) {
  const { race, serverTime } = await readCurrentRace(client);
  const { rows: [owner] } = await client.query<{ reservation: Reservation | null; last_bet: Result | null }>(
    "select reservation, last_bet from devtools.crowd_owner where id=1");
  const pending = owner?.reservation;
  return {
    race: race && {
      id: race.id, round: race.roundNumber, open: bettingOpen(race, serverTime),
      live: liveRacers(race, serverTime).map(Boolean),
      names: race.entries.map(e => e.snapshot.name), total: race.totalBetPool, participants: race.participantCount,
    },
    pending: pending && { id: pending.order.requestId, count: pending.targets.length, paused: pending.paused,
      shortage: pending.order.count - pending.targets.length },
    last: owner?.last_bet,
  };
}

async function bettors(client: Client, raceId: string) {
  // Lock wallets in a stable order before placeBet obtains the race lock.
  const { rows } = await client.query<Bettor>(`
    select p.user_id as "userId", s.id as "sessionId", u.points,
      exists(select 1 from public.bets b where b.race_id=$1 and b.user_id=p.user_id) as entered
    from devtools.spectators p join devtools.registered a using(user_id)
    join public."user" u on u.id=p.user_id
    join public.session s on s.id=p.session_id and s.user_id=p.user_id
    where a.kind='spectator' and a.role='user' and s.token like 'local-%'
      and s.expires_at > (clock_timestamp() at time zone 'UTC')
    order by u.id for update of u for share of p,s,a`, [raceId]);
  return rows;
}

async function execute(client: Client, tx: WalletTransaction, job: Reservation, pool: Bettor[],
  race: CurrentRace, open: boolean, duplicate = 0, poor = 0) {
  const { order, targets } = job;
  const result: Result = {
    round: race.roundNumber, requested: order.count, accepted: 0, amount: 0,
    shortage: order.count - targets.length, duplicate, poor, closed: 0, missing: 0, limit: 0,
  };
  const lanes = distribute(order.distribution, targets.length, race.entries.length, randomInt);
  const online = new Map(pool.map(p => [p.sessionId, p]));
  // One guarded transaction serializes the shared pool. The domain receipt
  // key is (userId, requestId), also used for the corresponding BET debit.
  for (const [index, { userId, sessionId }] of targets.entries()) {
    const account = online.get(sessionId);
    const entry = race.entries[lanes[index] - 1];
    if (!open) { result.closed++; continue; }
    if (account?.userId !== userId) { result.shortage++; continue; }
    if (!entry) { result.missing++; continue; }
    if (account.entered) { result.duplicate++; continue; }
    if (account.points < 1) { result.poor++; continue; }
    try {
      const receipt = await placeBet(tx, { user: { id: userId } }, {
        requestId: order.requestId, raceId: race.id, racerId: entry.racerId, expectedBet: 0,
        ...stakeFor(order.stake, account.points, randomInt),
      });
      result.accepted++;
      result.amount += receipt.amount;
    } catch (error) {
      if (!(error instanceof BetConflict)) throw error;
      switch (error.code) {
        case "BETTING_CLOSED": result.closed++; break;
        case "NOT_ENTERED": result.missing++; break;
        case "BALANCE_CHANGED": case "INSUFFICIENT_POINTS": result.poor++; break;
        case "BET_LIMIT": result.limit++; break;
        default: result.duplicate++;
      }
    }
  }
  await client.query("update devtools.crowd_owner set last_bet=$1", [result]);
  await client.query("update devtools.commands set result=$2 where request_id=$1",
    [order.requestId, { ...result, raceId: race.id, users: targets.map(t => t.userId) }]);
  return { order, result };
}

// Called under the crowd owner lock. A single pending slot is discarded
// with that owner, and consuming it commits atomically with all receipts.
export async function runBets(client: Client, tx: WalletTransaction, current: Reservation | null, command?: BetCommand,
  sessions?: Set<string>) {
  let completed;
  let pending = current ?? undefined;
  if (command && "reservationId" in command) {
    pending = controlReservation(pending, command);
    await client.query("update devtools.commands set result=$2 where request_id=$1",
      [command.requestId, { reservationId: command.reservationId }]);
  }
  if (command && "raceId" in command) {
    const { race, serverTime } = await readCurrentRace(client);
    if (!race || race.id !== command.raceId) throw new EditError("경기가 변경됐습니다. 대상을 다시 확인하세요.");
    if (command.op === "now" && !bettingOpen(race, serverTime)) {
      throw new EditError("베팅이 마감됐습니다.");
    }
    if (command.op === "next" && pending) throw new EditError("이미 다음 경기 베팅이 예약돼 있습니다.");
    const d = command.distribution;
    const lanes = command.op === "now" ? race.entries.length : 8;
    if (("lane" in d && d.lane > lanes) || (d.mode === "direct" && d.counts.length > lanes)) {
      throw new EditError("베팅 가능한 레인을 선택하세요.");
    }
    const pool = (await bettors(client, race.id)).filter(p => !sessions || sessions.has(p.sessionId));
    const { targets, shortage, poor, duplicate } = selectBettors(pool, command);
    const job = { order: command, targets, paused: false };
    if (command.op === "now") {
      return execute(client, tx, job, pool, race, true, duplicate, poor);
    }
    if (!targets.length) throw new EditError(`${shortage}명 부족 · 입장 상태와 잔액을 확인하세요.`);
    pending = job;
    await client.query("update devtools.commands set result=$2 where request_id=$1",
      [command.requestId, { after: race.id, shortage, users: targets.map(t => t.userId) }]);
  } else if (pending) {
    const active = await client.query<{ id: string }>(`
      select session_id as id from devtools.spectators where session_id=any($1::text[])`,
    [pending.targets.map(t => t.sessionId)]);
    const sessions = new Set(active.rows.map(row => row.id));
    if (sessions.size !== pending.targets.length) {
      pending = sessions.size ? { ...pending, targets: pending.targets.filter(t => sessions.has(t.sessionId)) } : undefined;
    }
    if (pending && !pending.paused) {
      const { race, serverTime } = await readCurrentRace(client);
      if (race && race.id !== pending.order.raceId) {
        // Sequence numbers may have gaps. Never roll a missed reservation
        // into a later round, including when resuming after a long pause.
        const next = await client.query(`
          select id from public.races where round_number >
            (select round_number from public.races where id=$1) order by round_number limit 1`, [pending.order.raceId]);
        const open = next.rows[0]?.id === race.id && bettingOpen(race, serverTime);
        completed = await execute(client, tx, pending, open ? await bettors(client, race.id) : [], race, open);
        pending = undefined;
      }
    }
  }
  if (pending !== (current ?? undefined)) {
    await client.query("update devtools.crowd_owner set reservation=$1", [pending ?? null]);
  }
  return completed;
}
