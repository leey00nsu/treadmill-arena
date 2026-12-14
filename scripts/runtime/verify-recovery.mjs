import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "./verify-compose.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");

export async function assets(lab, race) {
  const files = {};
  async function get(path) {
    const response = await fetch(lab.proxy + path, { redirect: "error" });
    assert.equal(response.status, 200, path);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.length);
    files[path] = hash(bytes);
    return bytes;
  }
  await Promise.all(race.entries.map(async ({ glbUrl }) => {
    assert.match(glbUrl, /^\/racers\/base\/[\w-]+\.glb$/);
    const data = await get(glbUrl);
    assert.equal(data.toString("ascii", 0, 4), "glTF");
    assert.equal(files[glbUrl], hash(await readFile("public" + glbUrl)));
  }));
  const falls = JSON.parse(await get(race.fallsUrl));
  await get(race.replayUrl);
  if (falls.collisionsExternal) await get(race.fallsUrl.replace("falls.json", "collisions.json"));
  for (const path of Object.keys(files).filter(path => path.startsWith("/api/"))) {
    assert.match(path, /^\/api\/replays\/[a-f0-9-]+\/(replay\.gz|falls\.json|collisions\.json)$/);
    const source = await lab.compose("exec", "-T", "runner", "sha256sum", path.replace("/api/", "/data/"));
    assert.equal(files[path], source.split(" ")[0]);
  }
  console.log("round", race.roundNumber, "files", Object.keys(files).length, "replay", files[race.replayUrl]);
  return files;
}

export async function board({ rows }) {
  const [[ms, at, active, queue]] = await rows(`select remaining_ms,checkpoint_at,workers <> '{}'::jsonb,
    array(select message||':'||status from marquee_order order by sequence) from marquee_state`);
  return { ms, at, active, queue };
}

export async function interrupt(lab, role) {
  const { compose, rows } = lab;
  const instance = async () => (await rows("select instance_id from runtime_signal where role=$1", [role]))[0][0];
  const before = await instance();
  const start = await board(lab);
  assert.ok(start.active && start.ms > 5000);
  await compose("kill", "-s", "SIGKILL", role);
  await sleep(3400); // exceed the signal TTL
  const paused = await board(lab);
  if (role === "runner") {
    const ready = await fetch(lab.proxy + "/api/runtime/ready");
    assert.equal(ready.status, 503);
    assert.equal((await ready.json()).status, "runner_unavailable");
  } else {
    assert.equal((await fetch(lab.proxy + "/api/runtime/ready")).status, 502);
    assert.ok(!paused.active);
  }
  assert.deepEqual(paused.queue, start.queue);
  assert.ok(paused.ms <= start.ms && start.ms - paused.ms < 2000);
  await sleep(1100);
  assert.equal((await board(lab)).ms, paused.ms);
  await compose("start", role);
  await lab.ready();
  assert.notEqual(await instance(), before);
  const resumed = await until("marquee resumed", async () => {
    const row = await board(lab);
    return row.active && row.at > paused.at && row;
  });
  assert.deepEqual(resumed.queue, paused.queue);
  assert.ok(resumed.ms <= paused.ms && paused.ms - resumed.ms < 2000);
  const next = await until("marquee ticking", async () => {
    const row = await board(lab);
    return row.at > resumed.at && row;
  });
  assert.equal(resumed.ms - next.ms, +next.at - +resumed.at);
  console.log(role, "SIGKILL → ready", start.ms, paused.ms, resumed.ms, next.ms, next.queue);
}

// Move all related fixture timestamps by the same duration. No writes to status,
// rank or money. PostgreSQL constraints and the production clock remain enabled.
export async function shift({ db }, id, age) {
  await db.query(`update races set created_at=created_at-d,betting_ends_at=betting_ends_at-d,
    betting_closed_at=betting_closed_at-d,attempt_expires_at=attempt_expires_at-d,published_at=published_at-d,
    race_starts_at=race_starts_at-d,race_ends_at=race_ends_at-d,started_at=started_at-d,finished_at=finished_at-d
    from (select race_ends_at-now()+$2*interval '1 second' d from races where id=$1) x where id=$1`, [id, age]);
}

export async function retention(lab, first, second) {
  const totals = () => lab.rows(`select id,total_races,total_wins,
    (select jsonb_agg(p order by p.id) from point_ledger p) from racers order by id`);
  const before = await totals();
  const prune = () => lab.compose("exec", "-T", "runner", "node", "-e", `
    const {pruneReplayVolume, replayReferences} = require("./out/race/features/race-lifecycle/replay-retention.js");
    const db = new (require("pg").Pool)({ connectionString: process.env.DATABASE_URL });
    pruneReplayVolume(process.env.RACE_VOLUME_DIR, ids => replayReferences(db, ids),
      new AbortController().signal).finally(() => db.end());
  `);
  await shift(lab, first.raceId, 86400 - 10);
  await prune();
  assert.equal((await fetch(lab.proxy + first.replayUrl)).status, 200);
  await shift(lab, first.raceId, 86400);
  await prune();
  for (const url of [first.replayUrl, first.fallsUrl]) assert.equal((await fetch(lab.proxy + url)).status, 404);
  assert.equal((await fetch(lab.proxy + second.replayUrl)).status, 200);
  assert.deepEqual(await totals(), before);
  console.log("24h expiry: first removed, second preserved, totals and ledger identical");
}

export async function readinessFaults(lab) {
  const ready = async status => {
    const response = await fetch(lab.proxy + "/api/runtime/ready");
    if (response.status !== 503) return false;
    return (await response.json()).status === status;
  };
  const mode = permissions => lab.compose("exec", "-T", "runner", "chmod", permissions, "/data/replays");
  await mode("0555");
  try {
    await until("storage unavailable", () => ready("storage_unavailable"));
  } finally {
    await mode("0755");
  }
  await lab.ready();
  await lab.compose("pause", "db");
  try {
    await until("db unavailable", () => ready("db_unavailable"));
  } finally {
    await lab.compose("unpause", "db");
  }
  await lab.ready();
  console.log("storage_unavailable → ready, db_unavailable → ready");
}

export async function failWeb(lab) {
  // Start the real web process with an empty build directory.
  const result = await lab.compose("run", "--rm", "--pull", "never", "--no-deps", "-T", "web", "node", "-e", `
    const next = require("node:child_process").spawnSync(process.execPath,
      ["node_modules/next/dist/bin/next", "start", "/tmp"], { encoding: "utf8", timeout: 10000 });
    if (next.status !== 1 || !next.stderr.includes("production build")) process.exit(2);
    console.log("web rejected");
  `);
  assert.equal(result, "web rejected");
}
