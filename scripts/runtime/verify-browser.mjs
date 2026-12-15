import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "./verify-direct.mjs";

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
  let recovered;
  const each = work => Promise.all(tabs.map(work));
  try {
    for (const width of [1440, 390]) {
      for (const path of ["/", "/arena"]) {
        const loggedIn = (width === 1440) === (path === "/arena");
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 960 } });
        await context.route("**/*", route => new URL(route.request().url()).origin === lab.proxy
          ? route.continue() : route.abort());
        if (loggedIn) await context.addCookies(account.cookies);
        await context.addInitScript(() => {
          const times = window.handoffTimes = {};
          new MutationObserver(() => {
            if (!times.result && document.querySelector("p[role=status]") &&
                [...document.querySelectorAll("p[role=status]")].some(p => p.textContent.includes("결과 안내 후 업데이트합니다."))) {
              times.result = performance.now();
            }
            if (times.result && !times.handoff &&
                [...document.querySelectorAll("h2")].some(h => h.textContent === "경기장 업데이트 중")) {
              times.handoff = performance.now();
            }
          }).observe(document, { childList: true, subtree: true, characterData: true });
        });
        const page = await context.newPage();
        const name = (path === "/" ? "home" : "arena") + "-" + width;
        const tab = { page, name, documents: 0, posts: [], streams: 0, ready: 0 };
        tabs.push(tab);
        page.on("request", request => {
          const url = new URL(request.url());
          if (request.resourceType() === "document") tab.documents++;
          if (request.method() === "POST" && /^\/api\/(bets|wallet|marquee|races\/cheers)$/.test(url.pathname)) {
            tab.posts.push(url.pathname);
          }
          if (url.pathname === "/api/races/events") tab.streams++;
          if (url.pathname === "/api/runtime/ready") tab.ready++;
        });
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
      count: tabs.length, notice, capture, close: () => browser.close(),
      async displayed() {
        await notice("경기장 업데이트 중");
        await each(async ({ page, name }) => {
          const { result, handoff } = await page.evaluate(() => window.handoffTimes);
          console.log("Chrome 표시", name, { result, handoff, ms: handoff - result });
          assert.ok(handoff - result >= 15000);
        });
      },
      async placeBet() {
        const { page } = tabs[1];
        await page.getByRole("button", { name: /컵라면.*베팅 대상 선택/ }).click();
        await page.getByRole("button", { name: "10P", exact: true }).click();
        // Lose the response *after* commit. Keep receipt reads unavailable
        // until this exact tab has loaded the replacement document.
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
          if (tabs[1].documents === 1) return route.fulfill({ status: 503 });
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
          const statuses = [];
          page.on("response", r => { if (r.request().resourceType() === "document") statuses.push(r.status()); });
          await page.goto(lab.proxy + path, { waitUntil: "domcontentloaded" });
          await page.getByRole("heading", { name: "경기장 업데이트 중" }).waitFor();
          arrivals.push({ page, statuses });
        }
      },
      async retry() {
        const tab = tabs[1];
        await tab.page.getByText(/연결이 지연되고 있습니다/).waitFor();
        const before = tab.ready;
        await tab.page.getByRole("button", { name: "지금 다시 연결" }).click();
        await until("manual reconnect", () => tab.ready > before, 2000);
        await notice("경기장 업데이트 중");
      },
      async resumed() {
        await until("one automatic reload", () => tabs.every(tab => tab.documents >= 2), 35000);
        await each(({ page }) => page.locator("canvas").first().waitFor());
        await each(({ page }) => page.getByRole("button", { name: /^내 자리/ }).first().waitFor());
        await until("replacement receipt", () => recovered, 10000);
        assert.equal(recovered.requestId, account.requests[0]);
        assert.equal(recovered.amount, 10);
        const { page } = tabs[1];
        await page.getByRole("tab", { name: "내역", exact: true }).click();
        await page.getByText("잔액 40P", { exact: true }).first().waitFor();
        await page.getByText("베팅 10P", { exact: true }).first().waitFor();
        assert.equal(await page.evaluate(() => sessionStorage.getItem("arena:pending-bet")), null);
        for (const { page, statuses } of arrivals) {
          await page.getByRole("button", { name: /^내 자리/ }).first().waitFor();
          assert.deepEqual(statuses, [200, 200]);
        }
        console.log("Chrome 신규 입장 문서", arrivals.map(a => a.statuses), "교체 후 영수증 10P, 잔액 40P");
        await sleep(2000);
        await capture("resumed");
        console.log("Chrome", tabs.map(({ name, documents, posts, streams }) => ({ name, documents, posts, streams })));
        assert.deepEqual(tabs.map(tab => tab.documents), [2, 2, 2, 2]);
        assert.deepEqual(tabs.flatMap(tab => tab.posts), ["/api/bets"]);
        assert.ok(tabs.every(tab => tab.streams >= 2));
      },
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
