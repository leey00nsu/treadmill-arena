import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "./verify-direct.mjs";

// The two signed-in contexts use one fixture account. Every guest has its own seat.
export function spectatorCount(tabs) {
  return tabs.filter(tab => !tab.loggedIn).length + Number(tabs.some(tab => tab.loggedIn));
}

// Optional local Chrome pass. Only screenshots are retained, outside the checkout.
export async function spectators(lab, account) {
  if (!process.env.RUNTIME_TEST_PLAYWRIGHT) return;
  const { chromium } = createRequire(import.meta.url)(process.env.RUNTIME_TEST_PLAYWRIGHT);
  const dir = await mkdtemp(join(tmpdir(), "arena-spectators-"));
  console.log("Chrome", dir);
  const browser = await chromium.launch({ channel: "chrome", args: [
    "--enable-unsafe-swiftshader", "--disable-background-networking", "--no-first-run",
  ] });
  const tabs = [];
  const arrivals = [];
  let recovered, receiptReleased = false, placed = false;
  // Retain the boundary outside the document even when a new build reloads.
  const cues = new WeakMap();
  function observe(page, name, loggedIn = false) {
    cues.set(page, { switched: false, effects: 0, replays: 0 });
    const tab = { page, name, loggedIn, documents: 0, statuses: [], posts: [], reads: [], streams: 0, ready: 0, events: [] };
    const attempts = new WeakMap();
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (request.resourceType() === "document") tab.documents++;
      if (request.method() === "POST" && /^\/api\/(bets|wallet|marquee|races\/cheers)(\/|$)/.test(path)) {
        // Both lookup endpoints use POST for a read. Count them separately
        // so even a repeated lookup after the switch is observable.
        if (path === "/api/races/cheers/status" || path === "/api/marquee/status") tab.reads.push(path);
        else tab.posts.push(path);
      }
      if (path === "/api/races/events") {
        tab.streams++;
        const attempt = { at: performance.now() };
        tab.events.push(attempt);
        attempts.set(request, attempt);
      }
      if (path === "/api/runtime/ready") tab.ready++;
    });
    page.on("response", response => {
      if (response.request().resourceType() === "document") tab.statuses.push(response.status());
      const attempt = attempts.get(response.request());
      if (attempt) attempt.status = response.status();
    });
    page.on("requestfailed", request => {
      const attempt = attempts.get(request);
      // Closing an admitted EventSource also emits requestfailed in Chrome.
      if (attempt && !attempt.status) attempt.status = request.failure()?.errorText;
    });
    return tab;
  }
  const each = work => Promise.all(tabs.map(work));
  try {
    for (const width of [1440, 390]) {
      for (const path of ["/", "/arena"]) {
        const loggedIn = (width === 1440) === (path === "/arena");
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 960 } });
        await context.route("**/*", route => new URL(route.request().url()).origin === lab.proxy
          ? route.continue() : route.abort());
        if (loggedIn) await context.addCookies(account.cookies);
        await context.exposeBinding("recordCue", ({ page }, kind) => {
          const stats = cues.get(page);
          if (!stats) return;
          if (kind === "switch") stats.switched = true;
          if (kind === "effect") stats.effects++;
          if (stats.switched && (kind === "effect" || kind === "notification")) stats.replays++;
        });
        await context.addInitScript(() => {
          const times = window.handoffTimes = { peak: 0 };
          // A real click in the betting tab enables effects. Keep music and
          // announcements off so new-round audio cannot mask an old cue.
          localStorage.setItem("treadmill-arena.audio.v1", JSON.stringify({
            muted: false, effects: 40, crowd: 40, announcer: 0, bgm: 0,
          }));
          const start = AudioBufferSourceNode.prototype.start;
          AudioBufferSourceNode.prototype.start = function (...args) {
            void window.recordCue("effect");
            return start.apply(this, args);
          };
          const sources = [];
          window.openFeeds = () => sources.filter(({ source }) => source.readyState !== EventSource.CLOSED)
            .map(({ data }) => data);
          window.EventSource = class extends EventSource {
            constructor(...args) {
              super(...args);
              const data = { cheers: 0, seats: 0 };
              sources.push({ source: this, data });
              this.addEventListener("race", event => {
                const race = JSON.parse(event.data);
                if (race.runtime.phase === "SWITCHING") {
                  times.switching ??= performance.now();
                  void window.recordCue("switch");
                }
                data.race = [race.raceId, race.runtime.version, race.bettingEndsAt, race.totalBetPool];
              });
              this.addEventListener("audience-self", event => {
                data.key = JSON.parse(event.data).key;
                data.seats++;
                times.peak = Math.max(times.peak, window.openFeeds().filter(feed => feed.key).length);
              });
              this.addEventListener("audience-transition", event => {
                data.key = JSON.parse(event.data).key;
              });
              this.addEventListener("metrics", event => { data.viewers = JSON.parse(event.data).viewerCount; });
              this.addEventListener("marquee", () => { data.sign = true; });
              this.addEventListener("cheer", () => { data.cheers++; });
              this.addEventListener("handoff", () => { data.waiting = true; });
            }
          };
          new MutationObserver(() => {
            if (!times.result && [...document.querySelectorAll("h2")].some(h =>
              /^(공식 결과|경기 취소)/.test(h.textContent))) times.result = performance.now();
            if (document.querySelector('[data-golden-bubble], [aria-label="업적 알림"] > *')) {
              void window.recordCue("notification");
            }
            const phase = document.querySelector("[data-handoff]")?.dataset.handoff;
            if (phase) times[phase] ??= performance.now();
          }).observe(document, { childList: true, subtree: true, characterData: true,
            attributes: true, attributeFilter: ["data-handoff"] });
        });
        const page = await context.newPage();
        const name = (path === "/" ? "home" : "arena") + "-" + width;
        tabs.push(observe(page, name, loggedIn));
        page.setDefaultTimeout(15000);
        await page.goto(lab.proxy + path, { waitUntil: "domcontentloaded" });
        assert.equal(await page.evaluate(async () => (await fetch("/api/bets")).status), loggedIn ? 200 : 401);
      }
    }
    const notice = text => each(({ page }) => page.getByText(text, { exact: true }).first().waitFor());
    const capture = stage => each(({ page, name }) => page.screenshot({
      path: join(dir, name + "-" + stage + ".png"), animations: "disabled", fullPage: true,
    }));
    return {
      viewers: spectatorCount(tabs), notice, capture, close: () => browser.close(),
      async displayed(cancelled = false) {
        await each(async ({ page, name, documents }) => {
          await page.locator('[data-handoff="waiting"]').waitFor();
          const { result, waiting, peak } = await page.evaluate(() => window.handoffTimes);
          assert.equal(peak, 1, name);
          console.log("Chrome 표시", name, { result, waiting, ms: waiting - result });
          assert.ok(waiting - result >= 15000);
          assert.equal(documents, 1);
          assert.ok(cues.get(page).switched, name);
          await page.getByRole("heading", { name: cancelled ? /^경기 취소/ : "공식 결과" }).first().waitFor();
          if (!cancelled) await page.locator("canvas").first().waitFor();
          assert.equal(await page.getByText("LIVE", { exact: true }).count(), 0);
          assert.equal(await page.getByRole("button", { name: /^(내 자리)|베팅 대상 선택|베팅 확정/ }).count(), 0);
        });
        for (const tab of tabs) tab.readsBeforeResume = [...tab.reads];
        await capture("waiting");
      },
      async suspend() {
        const [hidden, offline] = [tabs[2].page, tabs[3].page];
        await hidden.evaluate(() => {
          Object.defineProperty(document, "hidden", { configurable: true, value: true });
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await offline.context().setOffline(true);
        for (const page of [hidden, offline]) await page.waitForFunction(() => !window.openFeeds().length);
        await hidden.evaluate(() => {
          delete document.hidden;
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await offline.context().setOffline(false);
        await each(({ page }) => page.waitForFunction(() =>
          window.openFeeds().length === 1 && window.openFeeds()[0].waiting && !window.openFeeds()[0].key));
      },
      async placeBet() {
        const { page } = tabs[1];
        await page.getByRole("button", { name: /컵라면.*베팅 대상 선택/ }).click();
        await page.getByRole("button", { name: "10P", exact: true }).click();
        // Lose the response *after* commit. Keep receipt reads unavailable
        // until public confirmation, including recovery in the original document.
        placed = true;
        await page.route(lab.proxy + "/api/bets", async route => {
          if (route.request().method() !== "POST") return route.continue();
          const response = await route.fetch();
          assert.equal(response.status(), 200);
          const { receipt } = await response.json();
          assert.equal(receipt.racerId, "instant-noodle-cup");
          account.requests.push(receipt.requestId);
          await route.abort();
        });
        await page.route(lab.proxy + "/api/bets/receipt", async route => {
          assert.equal(route.request().headers()["x-bet-request-id"], account.requests[0]);
          if (!receiptReleased) return route.fulfill({ status: 503 });
          const response = await route.fetch();
          recovered = (await response.json()).receipt;
          await route.fulfill({ response });
        });
        await page.getByRole("button", { name: /컵라면.*10P 베팅 확정/ }).click();
        await page.getByText(/접수 결과 확인 중/).first().waitFor();
        assert.equal(await page.getByRole("button", { name: /같은 요청 재시도/ }).count(), 0);
      },
      async arrivals() {
        for (const path of ["/", "/arena"]) {
          const page = await tabs[0].page.context().newPage();
          arrivals.push(observe(page, "new " + path));
          await page.goto(lab.proxy + path, { waitUntil: "domcontentloaded" });
          await page.getByRole("heading", { name: "경기장 업데이트 중" }).waitFor();
        }
      },
      async retry() {
        const tab = tabs[1];
        await each(async ({ page }) => {
          await page.locator('[data-handoff="delayed"]').waitFor();
          const { switching, delayed, waiting } = await page.evaluate(() => window.handoffTimes);
          console.log("Chrome 대기 → 지연 ms", delayed - switching);
          assert.ok(waiting < switching + 30000);
          assert.ok(delayed - switching >= 30000 && delayed - switching < 32000);
          await page.getByText(/연결이 지연되고 있습니다/).waitFor();
        });
        const before = tab.ready;
        await tab.page.getByRole("button", { name: "지금 다시 연결" }).click();
        await until("manual reconnect", () => tab.ready > before, 2000);
        await notice("경기장 업데이트 중");
      },
      async resumed(feed, reload, outage) {
        const all = [...tabs, ...arrivals];
        const race = feed.latest("race");
        receiptReleased = true;
        await Promise.all(all.map(async tab => {
          const { page } = tab;
          try {
            await page.getByRole("button", { name: /^내 자리/ }).first().waitFor({ timeout: 35000 });
          } catch (error) {
            console.error("Chrome 복귀 실패", tab.name, tab.events, tab.statuses,
              await page.locator("h2").allTextContents());
            throw error;
          }
          await page.locator("canvas").first().waitFor();
          await page.getByRole("heading", { name: /^베팅 마감까지/ }).first().waitFor();
        }));
        // The external probe is a guest or a different fixture account.
        const viewers = 1 + spectatorCount(all);
        await feed.seats(viewers);
        await sleep(2000);
        const keys = new Set([feed.latest("audience-self").key]);
        let accountKey;
        for (const tab of all) {
          const { page, name, documents, streams, events, statuses } = tab;
          const feeds = await page.evaluate(() => window.openFeeds());
          const failures = events.filter(e => e.status !== 200);
          console.log("Chrome", { name, documents, streams, open: feeds.length,
            statuses: events.map(e => e.status),
            failures: failures.map(e => ({ status: e.status, ms: Math.round(e.at - (outage?.start ?? 0)) })) });
          for (const { at, status } of failures) {
            assert.ok(outage && at >= outage.start && at < outage.end, name + " SSE " + status);
            assert.ok(status === 503 || /^net::ERR_(EMPTY_RESPONSE|CONNECTION_RESET|CONNECTION_REFUSED|CONNECTION_CLOSED)$/.test(status));
          }
          if (tab.readsBeforeResume) assert.deepEqual(tab.reads, tab.readsBeforeResume);
          assert.equal(feeds.length, 1);
          const [live] = feeds;
          assert.deepEqual(live.race, [race.raceId, race.runtime.version, race.bettingEndsAt, race.totalBetPool]);
          assert.equal(live.seats, 1);
          assert.equal(live.viewers, viewers);
          assert.ok(live.key);
          if (tab.loggedIn) {
            accountKey ??= live.key;
            assert.ok(live.key === accountKey, "signed-in tabs must share one seat");
          }
          assert.equal(live.sign, true);
          assert.equal(live.cheers, 0);
          await page.evaluate(() => window.recordCue("flush"));
          const { effects, replays } = cues.get(page);
          const { peak } = await page.evaluate(() => window.handoffTimes);
          assert.equal(peak, 1, name);
          assert.equal(replays, 0, name);
          if (placed && tab === tabs[1]) assert.ok(effects > 0, "audio exercised before handoff");
          keys.add(live.key);
          assert.equal(await page.getByRole("button", { name: /^내 자리/ }).count(), 1);
          assert.equal(documents, (arrivals.includes(tab) || reload) ? 2 : 1);
          assert.deepEqual(statuses, Array(documents).fill(200));
          assert.ok(streams >= (arrivals.includes(tab) ? 1 : 2));
          assert.equal(events.at(-1)?.status, 200);
          if (outage) assert.ok(events.some(e => e.at >= outage.end && e.status === 200));
        }
        assert.equal(keys.size, viewers);
        assert.deepEqual(keys, feed.members);
        assert.deepEqual(all.flatMap(tab => tab.posts), placed ? ["/api/bets"] : []);
        await capture("resumed");
        if (!placed) return;
        await until("replacement receipt", () => recovered, 10000);
        assert.equal(recovered.requestId, account.requests[0]);
        assert.equal(recovered.amount, 10);
        const { page } = tabs[1];
        await page.getByRole("tab", { name: "내역", exact: true }).click();
        await page.getByText("잔액 40P", { exact: true }).first().waitFor();
        await page.getByText("베팅 10P", { exact: true }).first().waitFor();
        assert.equal(await page.evaluate(() => sessionStorage.getItem("arena:pending-bet")), null);
        console.log("Chrome 신규 입장 문서", arrivals.map(a => a.statuses), "교체 후 영수증 10P, 잔액 40P");
        assert.deepEqual(all.flatMap(tab => tab.posts), ["/api/bets"]);
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
