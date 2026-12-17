import "server-only";

import type { Client } from "pg";
import { launchId, withLocalDatabase, type ToolsConfig } from "@/shared/local-dev/database";
import { orderedField, type Lineup, type LineupAction, type Reservation } from "@/shared/local-dev/lineup";
import { getTrackSettings } from "@/shared/replay/track";
import { lockRuntime } from "../race-lifecycle/runtime";
import { EditError } from "./editor";

type Candidate = { id: string; name: string };
const candidates = "select id,name from public.racers where creator_id is null and status='READY' order by id";
export type LineupStatus = {
  current: Lineup; trackVersion: number; candidates: Candidate[]; pending: Reservation | null;
};

export async function lineupStatus(client: Client, config: ToolsConfig, raceId: string | null) {
  if (!raceId) return null;
  const { rows: [status] } = await client.query<LineupStatus>(`
    select json_build_object('track',r.track_condition,'seed',r.seed,
      'lanes',(select json_agg(racer_id order by lane_index) from public.race_entries where race_id=r.id),
      'scenario',coalesce(case when c.scenario_race=r.id then c.scenario end,'normal')) as current,
      coalesce((r.track_config->>'version')::int,1) as "trackVersion",
      coalesce((select json_agg(pool) from (${candidates}) pool),'[]'::json) as candidates,
      c.next_race as pending
    from public.races r cross join devtools.clock c where r.id=$1 and c.launch=$2`, [raceId, launchId(config)]);
  return status ?? null;
}

export function controlLineup(config: ToolsConfig, command: LineupAction & { requestId: string }) {
  return withLocalDatabase(config, "write", async (client, tx) => {
    await lockRuntime(tx);
    const { rows: [round] } = await client.query("select id from public.races order by round_number desc limit 1 for update");
    const { rows: [clock] } = await client.query<{ pending: Reservation | null; advancing: boolean; resetting: boolean }>(
      "select next_race as pending,advancing,resetting from devtools.clock where launch=$1 for update", [launchId(config)]);
    if (round?.id !== command.raceId || !clock || clock.advancing || clock.resetting) {
      throw new EditError("경기가 변경됐습니다. 현재 편성을 확인하세요.");
    }
    let pending: Reservation | null = null;
    if (command.op === "clear") {
      if (clock.pending?.requestId !== command.reservationId) {
        throw new EditError("예약이 변경됐습니다. 다음 경기 조건을 확인하세요.");
      }
    } else {
      if (clock.pending) throw new EditError("이미 다음 경기가 예약됐습니다. 기존 예약을 먼저 해제하세요.");
      const { requestId, raceId } = command;
      const status = await lineupStatus(client, config, raceId);
      if (!status) throw new EditError("현재 경기 편성을 확인하세요.");
      const lineup = command.op === "repeat" ? status.current : command.lineup;
      if (!orderedField(lineup, status.candidates)) throw new EditError("트랙별 출전 수와 출전 가능한 레이서를 확인하세요.");
      const revision = process.env.RACER_ASSET_VERSION === "base" ? "legacy" : "current";
      const trackVersion = getTrackSettings(lineup.track, revision).version ?? 1;
      if (command.op === "repeat") {
        // The regular scheduler snapshots live stats. Do not promise a repeat
        // when a different catalog or track revision would change the input.
        const changed = await client.query(`
          select 1 from public.race_entries e join public.racers r on r.id=e.racer_id
          where e.race_id=$1 and (e.collider_data is distinct from r.collider_data
            or (e.snapshot->>'mass')::float8 is distinct from r.mass
            or (e.snapshot->>'friction')::float8 is distinct from r.friction
            or (e.snapshot->>'restitution')::float8 is distinct from r.restitution) limit 1`, [raceId]);
        if (trackVersion !== status.trackVersion || changed.rowCount) {
          throw new EditError("트랙 버전이나 레이서 물리 설정이 달라졌습니다. 새 조건으로 예약하세요.");
        }
      }
      pending = { requestId, raceId, lineup, trackVersion };
    }
    const saved = await client.query(`insert into devtools.commands(request_id,action,result)
      values ($1,$2,$3) on conflict do nothing`, [command.requestId, "lineup." + command.op,
      pending ?? { cleared: clock.pending?.requestId }]);
    if (!saved.rowCount) throw new EditError("이미 처리한 편성 요청입니다.");
    await client.query("update devtools.clock set next_race=$1 where id=1", [pending]);
  });
}
