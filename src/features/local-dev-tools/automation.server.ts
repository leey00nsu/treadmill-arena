import "server-only";

import { randomInt, randomUUID } from "node:crypto";
import type { Client } from "pg";
import type { WalletTransaction } from "@/entities/wallet/ledger";
import type { Activity, Participation } from "@/shared/local-dev/automation";
import { readCurrentRace } from "../race-lifecycle/current.server";
import {
  automaticOrder, controlAutomation, presetPlan, readiness, reserve, retainMembers, type Automation, type AutomationCommand,
} from "./automation";
import { bettingOpen } from "./betting";
import { moveSpectators, readPool, resizePool } from "./crowd-store.server";
import { EditError } from "./editor";
import { liveRacers } from "./reactions";

type Pool = Awaited<ReturnType<typeof readPool>>;
export type AutomationOwner = { automation: Automation | null; auto_revision: string };

async function phaseOf(client: Client) {
  const { race, serverTime } = await readCurrentRace(client);
  if (!race) throw new EditError("경기 편성 후 다시 시도하세요.");
  return { id: race.id, round: race.roundNumber, status: race.status, open: bettingOpen(race, serverTime),
    live: liveRacers(race, serverTime).some(Boolean) };
}

async function setAttendance(client: Client, tx: WalletTransaction, pool: Pool, count: number) {
  if (count > pool.length) {
    await resizePool(client, tx, pool, count);
    pool = await readPool(client);
  }
  const online = pool.filter(p => p.online);
  if (online.length === count) return pool;
  const entering = count > online.length;
  const targets = entering ? pool.filter(p => !p.online).slice(0, count - online.length) : online.slice(count);
  await moveSpectators(client, entering, targets.map(p => p.userId));
  return readPool(client);
}

async function start(client: Client, settings: Participation, pool: Pool, id: string, preset?: Automation["preset"]) {
  const members = pool.flatMap(({ userId, sessionId }) => sessionId ? [{ userId, sessionId }] : []);
  if (!members.length) throw new EditError(`${settings.count}명 부족 · 관중을 먼저 입장시키세요.`);
  return reserve({ id, preset, members, settings }, await phaseOf(client), randomUUID(), randomInt);
}

// The owner row is locked by apply(). Claims and the next reservation commit
// together. A broadcast or purchase runs only after the claim has committed.
async function claim(client: Client, run: Automation) {
  const phase = await phaseOf(client);
  let firstAfter: string | undefined;
  if (run.next && run.anchor !== phase.id) {
    const { rows } = await client.query(`select id from public.races where round_number >
      (select round_number from public.races where id=$1) order by round_number limit 1`, [run.anchor]);
    firstAfter = rows[0]?.id;
  }
  const state = readiness(run, phase, firstAfter);
  if (state === "wait") return { run };
  const order = state === "ready" && run.targets.length ? automaticOrder(run, phase.id) : undefined;
  const action = order ? order.action + "." + order.op : "automation.skip";
  const result = order ? {} : { accepted: 0, missed: state === "missed" };
  const selected = new Set(run.targets);
  const scope = { runId: run.id, raceId: phase.id, round: phase.round, activity: run.settings.activity,
    users: run.members.filter(m => selected.has(m.sessionId)).map(m => m.userId) };
  await client.query("insert into devtools.commands(request_id, action, result, auto_scope) values ($1,$2,$3,$4)",
    [run.key, action, result, scope]);
  await client.query("update devtools.crowd_owner set auto_last=$1", [run.key]);
  return { order, run: run.settings.repeat ? reserve(run, phase, randomUUID(), randomInt, true) : undefined };
}

export async function updateAutomation(client: Client, tx: WalletTransaction, owner: AutomationOwner, pool: Pool,
  command: AutomationCommand | undefined, tick: boolean, availableSeats: number) {
  const sessions = new Set(pool.flatMap(p => p.sessionId ? [p.sessionId] : []));
  let run = owner.automation ? retainMembers(owner.automation, sessions) : undefined;
  let shortage = 0;
  let order: ReturnType<typeof automaticOrder> | undefined;
  let targets: Set<string> | undefined;
  if (command) {
    if (owner.auto_revision !== command.revision) throw new EditError("다른 창에서 자동 참여가 변경됐습니다. 다시 확인하세요.");
    const { op, requestId } = command;
    if (op === "start" || op === "preset") {
      if (run && !(op === "preset" && command.preset === "empty")) throw new EditError("자동 참여를 먼저 중지하세요.");
      if (op === "preset") {
        const { online, settings } = presetPlan(command.preset, availableSeats);
        pool = await setAttendance(client, tx, pool, online);
        run = settings && await start(client, settings, pool, requestId, command.preset);
      } else {
        const { activity, count, rates, repeat, next } = command;
        run = await start(client, { activity, count, rates, repeat, next }, pool, requestId);
        shortage = Math.max(0, count - run.members.length);
      }
      await client.query("update devtools.crowd_owner set auto_last=null");
    } else {
      run = controlAutomation(run, op);
    }
    await client.query("update devtools.crowd_owner set auto_revision=$1", [requestId]);
    await client.query("update devtools.commands set result=$2 where request_id=$1",
      [requestId, { runId: run?.id, key: run?.key, count: run?.targets.length ?? 0, shortage }]);
  } else if (tick && run && !run.paused) {
    const claimed = await claim(client, run);
    if (claimed.order) {
      order = claimed.order;
      targets = new Set(run.targets);
    }
    run = claimed.run;
  }
  if (command || (run ?? null) !== owner.automation) {
    await client.query("update devtools.crowd_owner set automation=$1", [run ?? null]);
  }
  return { pool, shortage, order, targets, running: !!run && !run.paused };
}

export async function automationStatus(client: Client) {
  const { rows: [owner] } = await client.query<AutomationOwner & {
    auto_scope: { round: number; activity: Activity } | null;
    result: { pending?: number; accepted?: number; requested?: number; missed?: boolean; shortage?: number };
  }>(`select automation, auto_revision, c.auto_scope, c.result from devtools.crowd_owner o
    left join devtools.commands c on c.request_id=o.auto_last where o.id=1`);
  const { automation: run, auto_scope: last, result } = owner;
  return {
    revision: owner.auto_revision,
    pending: run && { id: run.id, key: run.key, paused: run.paused, next: run.next, preset: run.preset,
      settings: run.settings, members: run.members.length, count: run.targets.length },
    last: last && { round: last.round, activity: last.activity, accepted: result.pending ? undefined : result.accepted,
      requested: result.requested, missed: result.missed, shortage: result.shortage },
  };
}
