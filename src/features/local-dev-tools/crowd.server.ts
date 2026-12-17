import "server-only";

import type { Client } from "pg";
import { readGameClock } from "@/shared/local-dev/clock-db";
import { launchId, withLocalDatabase, type ToolsConfig } from "@/shared/local-dev/database";
import { seats } from "../arena-playback/seating";
import { raceFeed } from "../race-lifecycle/current.server";
import type { AutomationCommand } from "./automation";
import { automationStatus, updateAutomation, type AutomationOwner } from "./automation.server";
import type { BetCommand, Reservation } from "./betting";
import { bettingStatus, runBets } from "./betting.server";
import { planMovement, type CrowdCommand, type Movement } from "./crowd";
import { moveSpectators, readPool, resizePool } from "./crowd-store.server";
import { commandLog } from "./command-log";
import { guardPanelCommand } from "./clock.server";
import { EditError } from "./editor";
import { planMarquee, type MarqueeBatch, type MarqueeCommand } from "./marquee";
import { cancelMarquee, dispatchMarquee, marqueeStatus, marqueeViewers, saveMarquee } from "./marquee.server";
import type { ReactionBatch, ReactionCommand } from "./reactions";
import {
  dispatchReactions, goldenStatus, placeSpectators, prepareReactions, refundUnsent, rememberDrops, type Subscription, type UnsentGolden,
} from "./reactions.server";

type Command = AutomationCommand | CrowdCommand | BetCommand | ReactionCommand | MarqueeCommand;
type Crowd = {
  viewers: Map<string, Subscription>;
  placement?: ReturnType<typeof placeSpectators>;
  reactions?: ReactionBatch;
  marquee?: MarqueeBatch;
  refunds: Set<UnsentGolden>;
  pending?: Movement;
  timer?: ReturnType<typeof setTimeout>;
  tail: Promise<void>;
  error?: string;
};

// Share the queue across Next route bundles, just like the race feed. Neither
// page refreshes nor status reads take ownership or start another timer.
const runtime = globalThis as typeof globalThis & { arenaCrowd?: Crowd };
const crowd: Crowd = runtime.arenaCrowd ??= { viewers: new Map(), refunds: new Set(), tail: Promise.resolve() };

function reconcile(pool: Awaited<ReturnType<typeof readPool>>) {
  const active = new Map(pool.map(entry => [entry.userId, entry.token]));
  for (const [userId, viewer] of crowd.viewers) {
    if (active.get(userId) === viewer.token) continue;
    viewer.close();
    crowd.viewers.delete(userId);
  }
  for (const [userId, token] of active) {
    if (!token || crowd.viewers.has(userId)) continue;
    const subscription = raceFeed.subscribeSpectator({ userId, token }, Date.now());
    crowd.viewers.set(userId, { ...subscription, token });
  }
}

async function apply(config: ToolsConfig, command?: Command) {
  const result = await withLocalDatabase(config, "write", async (client, tx) => {
    if (command) await guardPanelCommand(client, config);
    const owner = await client.query<AutomationOwner & { reservation: Reservation | null }>(
      "select reservation, automation, auto_revision from devtools.crowd_owner where launch=$1 for update", [launchId(config)]);
    if (!owner.rowCount) throw new Error("Spectator owner changed");
    if (command) {
      const saved = await client.query(`
        insert into devtools.commands(request_id,action,result) values ($1,$2,'{}')
        on conflict do nothing`, [command.requestId, command.action + "." + command.op]);
      if (!saved.rowCount) throw new EditError("이미 처리한 요청입니다. 최신 상태를 확인하세요.");
    }
    await client.query(`
      delete from public.session s using devtools.spectators p
      where p.session_id=s.id and p.user_id=s.user_id and s.token like 'local-%'
        and (s.expires_at <= (clock_timestamp() at time zone 'UTC') or not exists (
          select 1 from devtools.registered a where a.user_id=p.user_id and a.kind='spectator' and a.role='user'
        ))`);
    const pool = await readPool(client);
    const vacancies = Math.max(0, seats.length - raceFeed.audienceCount);
    const auto = command?.action === "automation" ? command : undefined;
    const empty = auto?.op === "preset" && auto.preset === "empty";
    const busy = !!(crowd.reactions?.remaining.length || crowd.marquee?.remaining.length);
    const reservation = owner.rows[0].reservation;
    if ((auto?.op === "preset" || auto?.op === "start") && !empty &&
        (crowd.pending || busy || reservation)) throw new EditError("진행 중인 전송과 입퇴장·베팅 예약을 먼저 확인하세요.");
    if (command?.action === "bet" && command.op === "next" && owner.rows[0].automation) {
      throw new EditError("자동 참여를 먼저 중지하세요.");
    }
    const { step, movement, shortage } = planMovement(pool, vacancies, performance.now(), empty ? undefined : crowd.pending,
      command?.action === "crowd" ? command : undefined);
    if (command?.op === "resize") await resizePool(client, tx, pool, command.count);
    if (step) await moveSpectators(client, step.entering, step.targets);
    const virtual = Array.from(crowd.viewers.values()).filter(v => v.member.key).length;
    const availableSeats = Math.max(0, seats.length - (raceFeed.audienceCount - virtual));
    const automation = await updateAutomation(client, tx, owner.rows[0],
      command?.op === "resize" || step ? await readPool(client) : pool, auto, !command && !busy, availableSeats);
    const { pool: next, targets } = automation;
    const action = command ?? automation.order;
    const selected = targets ? next.filter(p => p.sessionId && targets.has(p.sessionId)) : next;
    if (command?.action === "crowd") {
      const summary = { size: next.length, online: next.filter(p => p.online).length, shortage,
        pending: movement?.targets.length ?? 0 };
      await client.query("update devtools.commands set result=$2 where request_id=$1", [command.requestId, summary]);
    }
    let bet;
    let missed;
    let reactions = crowd.reactions;
    let marquee = crowd.marquee;
    const game = marquee?.remaining.length || action?.action === "marquee"
      ? await readGameClock(tx, { includeClock: true }) : undefined;
    const sample = performance.now();
    const marqueeTime = () => game ? game.gameMs + (performance.now() - sample) * (game.clock?.rate ?? 1) : 0;
    try {
      if (reservation || action?.action === "bet") {
        bet = await runBets(client, tx, reservation, action?.action === "bet" ? action : undefined, targets);
      }
      if (action?.action === "reaction") {
        if (reactions?.remaining.length) throw new EditError("순차 전송이 진행 중입니다.");
        reactions = await prepareReactions(client, action, crowd.viewers, placeSpectators(crowd.placement), selected);
      }
      if (action?.action === "marquee") {
        if (action.op === "cancel") await cancelMarquee(client, tx, action);
        else {
          if (marquee?.remaining.length) throw new EditError("전광판 신청이 진행 중입니다.");
          const active = marqueeViewers(crowd.viewers);
          const viewers = selected.flatMap(({ userId, token }) => {
            const key = active.get(userId);
            return key && crowd.viewers.get(userId)?.token === token ? [{ userId, key }] : [];
          });
          marquee = planMarquee(action, viewers, marqueeTime());
          await saveMarquee(client, marquee);
        }
      }
    } catch (error) {
      // A stage may close between the claim and the domain's own validation.
      if (!automation.order || !(error instanceof EditError)) throw error;
      missed = error;
      await client.query("update devtools.commands set result=$2 where request_id=$1",
        [automation.order.requestId, { missed: true, accepted: 0 }]);
    }
    return { bet, missed, automatic: automation.order, movement, pool: next,
      shortage: shortage + automation.shortage, reactions, marquee, marqueeTime, running: automation.running };
  });

  // Never publish a seat or schedule the next step before commit.
  const { automatic, missed, bet } = result;
  if (automatic) {
    commandLog.request(automatic);
    if (missed) commandLog.failure(automatic, missed);
  }
  if (bet) commandLog.batch(bet.order, bet.result);
  crowd.pending = result.movement;
  crowd.error = undefined;
  reconcile(result.pool);
  await raceFeed.refreshAudience();
  crowd.placement = placeSpectators(crowd.placement);
  const { reactions } = result;
  const previousReaction = crowd.reactions;
  crowd.reactions = reactions;
  if (reactions?.remaining.length) {
    try {
      crowd.reactions = await dispatchReactions(config, reactions, crowd.viewers, receipt => {
        crowd.refunds.add(receipt);
        // Persist late discards now. The in-memory set also retries on a transient DB failure.
        void rememberDrops(config, [receipt]).catch(() => {});
        // A buffered SSE may be discarded even after all virtual spectators leave.
        if (!crowd.viewers.size && crowd.refunds.size === 1) schedule(config);
      });
    } catch (error) {
      commandLog.failure(reactions.command, error);
      crowd.reactions = undefined;
      crowd.error = "응원 전송 결과를 확인할 수 없어 중단했습니다. 관중과 DB 연결을 확인하세요.";
    }
  }
  if (crowd.reactions && crowd.reactions !== previousReaction && !crowd.reactions.remaining.length) {
    commandLog.batch(crowd.reactions.command, crowd.reactions.result);
  }
  if (crowd.refunds.size) {
    const receipts = [...crowd.refunds];
    try {
      await refundUnsent(config, receipts);
      for (const receipt of receipts) crowd.refunds.delete(receipt);
    } catch {
      crowd.error = "황금 확성기 반환 대기 중입니다. DB 연결과 관중 잔액을 확인하세요.";
    }
  }
  const { marquee } = result;
  const previousMarquee = crowd.marquee;
  crowd.marquee = marquee;
  if (marquee?.remaining.length && (!command || marquee.command.review !== "paid") &&
      (marquee.due <= result.marqueeTime() ||
        marquee.remaining.some(item => crowd.viewers.get(item.userId)?.member.key !== item.key))) {
    try {
      crowd.marquee = await dispatchMarquee(config, marquee, crowd.viewers, result.marqueeTime);
    } catch (error) {
      commandLog.failure(marquee.command, error);
      crowd.marquee = undefined;
      crowd.error = "전광판 신청 결과를 확인할 수 없어 중단했습니다. 대기열과 DB 연결을 확인하세요.";
    }
  }
  if (crowd.marquee && crowd.marquee !== previousMarquee && !crowd.marquee.remaining.length) {
    commandLog.batch(crowd.marquee.command, crowd.marquee.result);
  }
  return result;
}

function schedule(config: ToolsConfig, running = false) {
  clearTimeout(crowd.timer);
  const { pending, reactions, marquee } = crowd;
  const due = pending && pending.pausedAt === undefined ? pending.due - performance.now() : Infinity;
  if (due === Infinity && !crowd.viewers.size && !crowd.refunds.size) return;
  crowd.timer = setTimeout(() => {
    void runCrowd(config).catch(() => {
      crowd.error = "관중 연결이 끊겼습니다. DB를 확인한 뒤 다시 시도하세요.";
      crowd.pending = undefined;
      crowd.reactions = undefined;
      crowd.marquee = undefined;
      reconcile([]);
    });
  }, Math.max(0, Math.min(due, reactions?.remaining.length || marquee?.remaining.length ? 100 : running ? 1000 : 4000)));
  crowd.timer.unref();
}

export function runCrowd(config: ToolsConfig, command?: Command) {
  const result = crowd.tail.then(async () => {
    const { shortage, running } = await apply(config, command);
    schedule(config, running);
    return shortage;
  });
  crowd.tail = result.then(() => {}, () => {});
  return result;
}

export async function crowdStatus(client: Client, shortage?: number) {
  const { rows } = await client.query(`
    select count(*)::int as size from devtools.spectators p join devtools.registered a using(user_id)
    where a.kind='spectator' and a.role='user'`);
  const { pending, viewers, error, reactions, marquee } = crowd;
  const online = Array.from(viewers.values()).filter(v => v.member.key).length;
  const golden = reactions?.command.op === "golden" ? await goldenStatus(client, reactions.command) : undefined;
  return {
    automation: await automationStatus(client),
    betting: await bettingStatus(client),
    marquee: { orders: await marqueeStatus(client), last: marquee && { ...marquee.result, pending: marquee.remaining.length } },
    reactions: reactions && { ...reactions.result, golden, pending: reactions.remaining.length },
    size: rows[0].size as number, online, total: raceFeed.audienceCount, capacity: seats.length,
    pending: pending?.targets.length ?? 0, paused: pending?.pausedAt !== undefined, shortage, error,
  };
}

export type CrowdStatus = Awaited<ReturnType<typeof crowdStatus>>;
