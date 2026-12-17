import { sql } from "drizzle-orm";
import type { Client } from "pg";
import type { createDatabaseConnection } from "../db/connection";
import { raceTime } from "../replay/timing";
import type { RaceClock } from "./clock";
import { launchId, toolsConfig } from "./database";

type Database = ReturnType<typeof createDatabaseConnection>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Only the verified development launcher installs these objects. Other processes
// must be able to run against databases without a devtools schema.
export function raceTimestamp(source: "clock_timestamp()" | "statement_timestamp()" | "now()" = "clock_timestamp()") {
  return sql.raw(toolsConfig() ? `devtools.race_time(${source})` : source);
}

// Sample after acquiring the business locks. Reuse gameMs for every decision
// and write in this transaction, realMs for session/transport deadlines.
export async function readGameClock(db: Pick<Database, "execute">, options?: { includeClock: boolean }) {
  const { rows: [sample] } = await db.execute<{
    realMs: number; gameMs: number; clock?: Pick<RaceClock, "version" | "rate" | "raceMs">;
  }>(sql`
    select floor(extract(epoch from statement_timestamp())*1000)::float8 as "realMs",
      floor(extract(epoch from ${raceTimestamp("statement_timestamp()")})*1000)::float8 as "gameMs"
      ${options?.includeClock && toolsConfig()
        ? sql`, (select json_build_object('version',version,'rate',rate,'raceMs',race_ms) from devtools.clock where id=1) as clock`
        : sql``}`);
  if (!Number.isSafeInteger(sample.realMs) || !Number.isSafeInteger(sample.gameMs)) throw new Error("Missing game clock");
  return sample;
}

export async function assertClockOwner(tx: Transaction) {
  const config = toolsConfig();
  if (!config) return;
  const { rowCount } = await tx.execute(sql`select id from devtools.clock where launch=${launchId(config)}`);
  if (!rowCount) throw new Error("Race clock owner changed");
}

// The launcher itself does not run with the child process's toolsConfig.
// Re-anchor under the runtime lock without touching any game or receipt rows.
export async function restoreClock(tx: Transaction, launch: string, opening = false) {
  const { rows: [clock] } = await tx.execute<{ launch: string; realMs: number; raceMs: number; rate: number }>(sql`
    select launch, real_ms::float8 as "realMs", race_ms::float8 as "raceMs", rate
    from devtools.clock where id=1 for update`);
  if (!opening && clock?.launch !== launch) return;
  const { realMs } = await readGameClock(tx);
  const gameMs = clock ? raceTime(clock, realMs) : realMs;
  await tx.execute(sql`insert into devtools.clock(id,launch,real_ms,race_ms,rate,speed)
    values (1,${opening ? launch : ""},${realMs},${gameMs},1,1) on conflict(id) do update set
    launch=excluded.launch,version=clock.version+1,real_ms=excluded.real_ms,race_ms=excluded.race_ms,
    rate=1,speed=1,resetting=false,first_round=null,
    next_race=case when clock.advancing then clock.next_race end`);
}

// Hold the shared side of the launcher's exclusive lock for the lifetime of
// an ordinary local runner, including its independent settlement connections.
export async function allowRealTimeRunner(client: Client) {
  if (!(await client.query("select pg_try_advisory_lock_shared(1734439525,15) as held")).rows[0].held) return false;
  if (!(await client.query("select to_regclass('devtools.clock') as clock")).rows[0].clock) return true;
  const { rowCount } = await client.query(`select 1 from devtools.clock
    where rate<>1 or race_ms<>real_ms or advancing or resetting`);
  return !rowCount;
}
