import assert from "node:assert/strict";
import { test } from "node:test";
import { createAudienceStore } from "../src/features/arena-playback/audience";
import { createQueryClient } from "../src/shared/lib/query/client";
import { createViewReporter, viewSender } from "../src/features/arena-playback/view-reporter";
import { createAudience } from "../src/features/race-lifecycle/audience";
import { parseReport } from "../src/features/race-lifecycle/viewing";
import type { ViewReport } from "../src/shared/cheers";
import { simulationTickAtViewingTime } from "../src/shared/replay/timing";

const raceId = "abcdef01-0000-4000-8000-000000000001";
const start = 100000;
const end = start + 70000;
const proof = "private";
const race = {
  raceId, status: "RACING", sequence: 4, raceStartsAt: new Date(start).toISOString(), raceEndsAt: new Date(end).toISOString(),
} as const;
const login = { token: "session", userId: "owner" };

function connected() {
  const audience = createAudienceStore();
  audience.receiveSelf({ key: "seat", proof });
  return audience;
}

test("출발·중간 입장·연장 복귀·종료 직전 첫 표시마다 한 번만 즉시 keepalive로 보낸다", async t => {
  const calls: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "/api/races/views");
    calls.push(options);
    return new Response();
  });
  for (const at of [start, start + 5100, start + 61000, end - 1]) {
    let visible = false;
    const report = createViewReporter(viewSender(createQueryClient()), () => visible);
    const audience = connected();
    report("login", race, audience, () => at);
    assert.equal(calls.length, 0);
    visible = true;
    report("login", race, audience, () => at);
    visible = false;
    audience.clear();
    await Promise.resolve(); // Mutation dispatch runs in a microtask.
    assert.equal(calls.length, 1);
    const [options] = calls;
    assert.equal(options.method, "POST");
    assert.equal(options.keepalive, true);
    assert.equal(new Headers(options.headers).get("X-Wallet-Scope"), "login");
    assert.deepEqual(JSON.parse(String(options.body)), { raceId, proof });
    await new Promise(resolve => setImmediate(resolve));
    visible = true;
    for (let i = 0; i < 3; i++) report("login", race, connected(), () => at);
    assert.equal(calls.length, 1);
    calls.length = 0;
  }
  assert.equal(simulationTickAtViewingTime(61, 5400, 3) - simulationTickAtViewingTime(60, 5400, 3), 180);
});

test("출발 예약 후 주행 SSE가 늦어져도 출발 전에는 0회, 출발과 동시에 1회만 보고한다", t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start - 1000 });
  const sent: ViewReport[] = [];
  const report = createViewReporter(async (_, body) => { sent.push(body); return true; }, () => true);
  const countdown = { ...race, sequence: 3, status: "LOCKED" } as const;
  const audience = connected();
  report("leaving", countdown, audience, Date.now)?.();
  const stop = report("login", countdown, audience, Date.now);
  t.mock.timers.tick(999);
  assert.equal(sent.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(sent, [{ raceId, proof }]);
  stop?.();
  report("login", race, audience, Date.now);
  t.mock.timers.tick(70000);
  assert.equal(sent.length, 1);
});

test("출발 후 늦게 받은 증명은 즉시 처리하고 전송 중과 성공 후에는 구독과 재요청을 멈춘다", async () => {
  const sent: ViewReport[] = [];
  const audience = createAudienceStore();
  let reads = 0;
  const source = { ...audience, getProof() { reads++; return audience.getProof(); } };
  const report = createViewReporter(async (_, body) => { sent.push(body); return true; }, () => true);
  const stop = report("login", race, source, () => start + 3000);
  assert.equal(sent.length, 0);
  audience.receiveSelf({ key: "one", proof });
  assert.deepEqual(sent, [{ raceId, proof }]);
  const before = reads;
  report("login", race, source, () => start + 3001);
  await Promise.resolve();
  audience.clear();
  audience.receiveSelf({ key: "two", proof: "new" });
  report("login", race, source, () => end - 1);
  assert.equal(reads, before);
  assert.equal(sent.length, 1);
  stop?.();
  report("another", race, source, () => end - 1);
  report("login", { ...race, raceId: "next" }, source, () => start);
  assert.deepEqual(sent.slice(1), [{ raceId, proof: "new" }, { raceId: "next", proof: "new" }]);
});

test("비로그인·대기·마감·취소·결과·주행 밖과 증명 대기 중 숨김·퇴장은 제외한다", () => {
  const sent: ViewReport[] = [];
  let visible = true;
  const report = createViewReporter(async (_, body) => { sent.push(body); return true; }, () => visible);
  const audience = connected();
  report(undefined, race, audience, () => start);
  for (const status of ["WAITING", "BETTING", "LOCKED", "CANCELLED", "RESULT"] as const) {
    report("login", { ...race, status }, audience, () => start);
  }
  for (const at of [start - 1, end, end + 1]) report("login", race, audience, () => at);
  for (const reason of ["hidden", "exit", "ended"]) {
    const late = createAudienceStore();
    let at = start;
    visible = true;
    const stop = report("login", race, late, () => at);
    if (reason === "exit") stop?.();
    if (reason === "hidden") visible = false;
    if (reason === "ended") at = end;
    late.receiveSelf({ key: "seat", proof });
  }
  assert.equal(sent.length, 0);
});

test("전송 오류는 다음 복귀에서 다시 시도하고 이전 경기 실패는 새 경기의 성공을 지우지 않는다", async () => {
  const sent: string[] = [];
  const report = createViewReporter(async (_, body) => {
    sent.push(body.raceId);
    if (sent.length === 1) throw new Error("offline");
    return sent.length !== 2;
  }, () => true);
  const audience = connected();
  const next = { ...race, raceId: "next" };
  report("login", race, audience, () => start);
  await Promise.resolve();
  report("login", race, audience, () => start);
  report("login", next, audience, () => start);
  await Promise.resolve();
  report("login", next, audience, () => start);
  assert.deepEqual(sent, [raceId, raceId, "next"]);
});

test("홈·타 세션·만료 증명을 거절하고 외형 조회 전 즉시 퇴장한 경기장의 인증 결과를 확인한다", async () => {
  let now = 0;
  const audience = createAudience(() => now, async () => [{ ...login, avatar: "default", title: null, remainingMs: 20000 }]);
  const home = audience.join(null, async () => login);
  const arena = audience.join(null, async () => login, start);
  const early = audience.join(null, async () => login, start);
  audience.leave(early.proof);
  assert.deepEqual(await audience.viewProof(login, early.proof), { closedAt: start });
  assert.equal(await audience.viewProof(login, home.proof), undefined);
  assert.deepEqual(await audience.viewProof(login, arena.proof), { closedAt: undefined });
  await audience.refresh();
  assert.ok(arena.key);
  assert.equal(home.key, arena.key);
  assert.equal(audience.audienceKey(login, home.proof), undefined);
  assert.equal(audience.audienceKey(login, arena.proof), arena.key);
  now = 2000;
  audience.leave(arena.proof);
  assert.equal(audience.audienceKey(login, arena.proof), undefined);
  assert.equal(await audience.viewProof({ ...login, token: "other" }, arena.proof), undefined);
  assert.equal(await audience.viewProof({ ...login, userId: "other" }, arena.proof), undefined);
  assert.deepEqual(await audience.viewProof(login, arena.proof), { closedAt: start + 2000 });
  now = 6000;
  assert.equal(await audience.viewProof(login, arena.proof), undefined);
});

test("한 자리의 여러 세션과 탭에서 관전 유예는 퇴장한 경기장 증명과 원래 만료 기한에만 적용한다", async () => {
  let now = 0;
  const second = { ...login, token: "second" };
  const audience = createAudience(() => now, async () => [login, second].map(owner => ({
    ...owner, avatar: "default", title: null, remainingMs: owner === login ? 2000 : 10_000,
  })));
  const a = audience.join(null, async () => login, start);
  const tab = audience.join(null, async () => login, start);
  const b = audience.join(null, async () => second, start);
  const home = audience.join(null, async () => second);
  await audience.viewProof(login, a.proof);
  await audience.refresh();
  assert.ok(a.key);
  const key = a.key;
  assert.deepEqual([tab.key, b.key, home.key], [key, key, key]);
  assert.equal(new Set([a.proof, tab.proof, b.proof, home.proof]).size, 4);
  now = 1000;
  audience.leave(a.proof);
  audience.leave(home.proof);
  for (const [owner, proof] of [[login, b.proof], [second, a.proof], [second, home.proof], [login, key]] as const) {
    assert.equal(await audience.viewProof(owner, proof), undefined);
  }
  now = 1999;
  assert.deepEqual(await audience.viewProof(login, a.proof), { closedAt: start + 1000 });
  assert.deepEqual(await audience.viewProof(login, tab.proof), { closedAt: undefined });
  now = 2000;
  assert.equal(await audience.viewProof(login, a.proof), undefined);
  assert.equal(await audience.viewProof(login, tab.proof), undefined);
  await audience.refresh();
  assert.equal(tab.key, undefined);
  assert.equal(b.key, key);
  assert.deepEqual(await audience.viewProof(second, b.proof), { closedAt: undefined });
  audience.leave(b.proof);
  now = 5999;
  assert.deepEqual(await audience.viewProof(second, b.proof), { closedAt: start + 2000 });
  now = 6000;
  assert.equal(await audience.viewProof(second, b.proof), undefined);
});

test("경기 ID와 증명만 허용하고 이전 구간 보고와 클라이언트 시각을 거절한다", () => {
  const report = { raceId, proof };
  assert.deepEqual(parseReport({ raceId: raceId.toUpperCase(), proof }), report);
  for (const change of [{ raceId: "bad" }, { proof: "" }, { sequence: 1 }, { phase: "start" }, { viewingMs: 0 },
    { phase: "end", sequence: 2, viewingMs: 3000 }, { userId: "other" }]) {
    assert.equal(parseReport({ ...report, ...change }), undefined);
  }
});

test("새 연결이 대기하는 동안 이전 요청이 실패하면 새 증명으로 한 번 기록한다", async () => {
  const sent: string[] = [];
  let fail!: () => void;
  const report = createViewReporter((_, body) => {
    sent.push(body.proof);
    return sent.length === 1 ? new Promise<boolean>(resolve => { fail = () => resolve(false); }) : Promise.resolve(true);
  }, () => true);
  const first = connected();
  report("login", race, first, () => start)?.();
  const next = createAudienceStore();
  next.receiveSelf({ key: "other", proof: "other" });
  report("login", race, next, () => start + 1);
  fail();
  await Promise.resolve();
  assert.deepEqual(sent, [proof, "other"]);
});

test("같은 연결에서 인증이 복구되면 주행 중 실패한 보고만 한 번 재시도한다", async () => {
  for (const recovery of ["before", "after", "ended", "hidden"]) {
    const audience = createAudienceStore();
    const failed = Promise.withResolvers<boolean>();
    const sent: ViewReport[] = [];
    let time = start;
    let visible = true;
    const report = createViewReporter(async (_, body) => {
      sent.push(body);
      return sent.length === 1 ? failed.promise : true;
    }, () => visible);
    const member = { key: "shared", avatar: "default", title: null, order: 1 };
    const snapshot = { type: "snapshot", sequence: 1, members: [member] };
    audience.receiveSelf({ key: member.key, proof });
    audience.receive(snapshot);
    audience.receiveTransition({ key: null });
    audience.receive(snapshot);
    const stop = report("login", race, audience, () => time);
    const settle = async () => { failed.resolve(false); await new Promise(resolve => setImmediate(resolve)); };
    if (recovery !== "before") await settle();
    if (recovery === "ended") time = end;
    if (recovery === "hidden") visible = false;
    audience.receiveTransition({ key: member.key });
    assert.equal(sent.length, 1);
    audience.receive(snapshot);
    if (recovery === "before") await settle();
    await Promise.resolve();
    audience.receive({ ...snapshot, sequence: 2 });
    assert.equal(sent.length, visible && time < end ? 2 : 1, recovery);
    stop?.();
  }
});
