import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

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
  await Promise.all(race.entries.map(async ({ racerId, glbUrl }) => {
    assert.match(glbUrl, /^\/racers\/(base|arcade-v2)\/[\w-]+\.glb$/);
    assert.equal(glbUrl.split("/").at(-1), racerId + ".glb");
    const data = await get(glbUrl);
    assert.equal(data.toString("ascii", 0, 4), "glTF");
    assert.equal(files[glbUrl], hash(await readFile("public" + glbUrl)));
  }));
  const falls = JSON.parse(await get(race.fallsUrl));
  await get(race.replayUrl);
  if (falls.collisionsExternal) await get(race.fallsUrl.replace("falls.json", "collisions.json"));
  for (const path of Object.keys(files).filter(path => path.startsWith("/api/"))) {
    assert.match(path, /^\/api\/replays\/[a-f0-9-]+\/(replay\.gz|falls\.json|collisions\.json)$/);
    const source = await lab.exec("1000", "sha256sum", path.replace("/api/", "/data/"));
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
  const prune = () => lab.exec("1000", "node", "-e", `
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
