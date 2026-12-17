import "server-only";

import type { Client } from "pg";
import type { ClockAction, RaceClock } from "@/shared/local-dev/clock";
import { launchId, withLocalDatabase, type ToolsConfig } from "@/shared/local-dev/database";
import { lockRuntime } from "../race-lifecycle/runtime";
import { changeClock } from "./clock";
import { EditError } from "./editor";

// Serialize new panel commands with clock moves. Background settlement and
// status reads must continue while the runner drains the previous round.
export async function guardPanelCommand(client: Client, config: ToolsConfig) {
  await client.query("select pg_advisory_xact_lock_shared(1734439525,1)");
  const { rows: [clock] } = await client.query("select advancing from devtools.clock where launch=$1", [launchId(config)]);
  if (!clock) throw new EditError("실행기가 변경됐습니다. 새로고침하세요.");
  if (clock.advancing) throw new EditError("다음 경기 이동이 진행 중입니다. 편성 후 다시 시도하세요.");
}

export function controlClock(config: ToolsConfig, command: ClockAction & { requestId: string }) {
  return withLocalDatabase(config, "write", async (client, tx) => {
    await lockRuntime(tx);
    const { rows: [round] } = await client.query(`
      select id,round_number,status,betting_ends_at as close,race_starts_at as start,race_ends_at as end,
        (not private_preparation or exists (select 1 from public.race_preparations p
          where p.race_id=r.id and p.completed_at<=r.betting_ends_at and p.payload is not null)) as ready,
        exists (select 1 from public.race_preparations p where p.race_id=r.id and p.attempt=2
          and p.payload is null and (p.token is null or p.expires_at<clock_timestamp())) as failed
      from public.races r order by round_number desc limit 1 for update`);
    if (!round) throw new EditError("경기 편성을 기다려 주세요.");
    const { rows: [clock] } = await client.query<RaceClock & { sample: number }>(`
      select version::float8,real_ms::float8 as "realMs",race_ms::float8 as "raceMs",rate,speed,advancing,resetting,
        floor(extract(epoch from clock_timestamp())*1000)::float8 as sample
      from devtools.clock where launch=$1 for update`, [launchId(config)]);
    if (!clock) throw new EditError("실행기가 변경됐습니다. 새로고침하세요.");
    const next = changeClock(clock, round, clock.sample, command);
    const saved = await client.query(`insert into devtools.commands(request_id,action,result)
      values ($1,$2,$3) on conflict do nothing`, [command.requestId, "clock." + command.op,
      { round: round.round_number, version: next.version, raceMs: next.raceMs, rate: next.rate,
        ...(next.advancing && { pendingMove: true, raceId: round.id, targetMs: next.targetMs }) }]);
    if (!saved.rowCount) throw new EditError("이미 처리한 시계 요청입니다.");
    await client.query(`update devtools.clock set version=$1,real_ms=$2,race_ms=$3,rate=$4,speed=$5,
      advancing=$6 where id=1`,
    [next.version, next.realMs, next.raceMs, next.rate, next.speed, next.advancing]);
  });
}
