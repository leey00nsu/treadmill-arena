import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { until } from "./verify-direct.mjs";

export async function blockedWrites(lab, apps, player, raceId, proof) {
  const { scope, cookie } = player;
  const headers = { origin: lab.proxy, cookie, "content-type": "application/json", "x-wallet-scope": scope };
  const snapshot = () => lab.rows(`select id,points,reserved_payout,
    (select count(*) from bet_receipts), (select count(*) from point_ledger),
    (select count(*) from achievement_reaction),
    (select count(*) from achievement_activity where kind='view'), (select count(*) from races) from "user" order by id`);
  const before = await snapshot();
  if (apps.length === 2) {
    await Promise.all(apps.flatMap(app => ["/", "/arena", "/api/races/current"].map(async path => {
      const res = await fetch(app.origin + path, { signal: AbortSignal.timeout(4500), redirect: "error" });
      assert.equal(res.status, 200);
      if (path === "/api/races/current") assert.equal((await res.json()).runtime.phase, "ACTIVE");
      else assert.match(await res.text(), /경기장 업데이트 중/);
    })));
    console.log("인계 중 양쪽 동시 조회 6/6");
  }
  const [[date]] = await lab.rows("select (now() at time zone 'Asia/Seoul')::date::text");
  for (const app of apps) {
    const racerId = "milk-carton";
    for (const [path, body] of [
      ["/api/bets", { requestId: randomUUID(), raceId, racerId, amount: 1 }],
      ["/api/wallet/daily", { date }],
      ["/api/races/cheers", { requestId: randomUUID(), raceId, racerId, scope, golden: true, phrase: "WIN", expectedPrice: 10, proof }],
    ]) {
      const response = await fetch(app.origin + path, { method: "POST", headers, body: JSON.stringify(body), redirect: "error" });
      assert.equal(response.status, 503);
      assert.equal(await response.text(), "");
    }
  }
  assert.deepEqual(await snapshot(), before);
}

export async function opened(lab, round, generation) {
  const timing = await until("공개 확인 후 단일 편성", async () => {
    const [row] = await lab.rows(`select generation, public_confirmed_at, created_at, betting_ends_at,
      extract(epoch from betting_ends_at-created_at)::float8,
      extract(epoch from betting_ends_at-public_confirmed_at)::float8,
      (select count(*)::int from races)
      from runtime_state join runtime_deployment using(request_id)
      left join races on round_number=$1`, [round]);
    const [gen, confirmed, created, deadline, duration, fromConfirmation, count] = row;
    assert.equal(gen, generation);
    if (!confirmed) {
      assert.equal(count, round - 1);
      return false;
    }
    if (!created) return false;
    assert.equal(count, round);
    assert.ok(confirmed <= created);
    assert.equal(duration, 60);
    assert.ok(fromConfirmation >= 60);
    return { round, gen, confirmed, created, deadline, duration, fromConfirmation };
  });
  console.log("DB 공개 확인 → 마감 (초)", timing);
}

export async function owner(lab, { generation, version }) {
  const signals = await lab.rows(`select role, generation, version from runtime_signal
    where stopped_at is null and ready_at is not null order by role`);
  assert.deepEqual(signals, [["runner", generation, version], ["web", generation, version]]);
  assert.deepEqual(await lab.rows(`select objid=hashtext($1)::oid from pg_locks
    where locktype='advisory' and granted and mode='ExclusiveLock' and classid=1734439526
    and objsubid=2 and database=(select oid from pg_database where datname=current_database())`,
  [version]), [[true]]);
}

export async function delayPublic(lab, app, generation) {
  const attempts = lab.probes;
  for (const seconds of [29, 30, 42]) {
    const [age, gen, warning, confirmed, races] = await until("공개 경로 지연 " + seconds, async () => {
      const [row] = await lab.rows(`select extract(epoch from now()-public_started_at)::float8, generation,
        extract(epoch from public_warned_at-public_started_at)::float8, public_confirmed_at,
        (select count(*)::int from races) from runtime_state join runtime_deployment using(request_id)`);
      return row[0] >= seconds && (seconds !== 30 || row[2] !== null) && row;
    }, 35000);
    console.log("확인 대기", { age, gen, warning, confirmed, races });
    assert.equal(gen, generation);
    assert.equal(races, 1);
    assert.equal(confirmed, null);
    if (seconds === 29) assert.equal(warning, null);
    else assert.ok(warning >= 30 && warning < 31);
    assert.ok(age < seconds + 1);
    const ready = await fetch(app.origin + "/api/runtime/ready");
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).publicPending, true);
    if (seconds === 30) assert.equal((await lab.restart(app)).publicPending, true);
  }
  assert.ok(lab.probes - attempts > 3);
  const warnings = (await lab.docker("logs", app.id)).split("\n").filter(line => line.includes("공개 경로 확인 30초 지연"));
  assert.equal(warnings.length, 1);
}
