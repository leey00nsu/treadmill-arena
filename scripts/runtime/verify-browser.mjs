import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { until } from "./verify-compose.mjs";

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
  const each = work => Promise.all(tabs.map(work));
  try {
    for (const width of [1440, 390]) {
      for (const path of ["/", "/arena"]) {
        const loggedIn = (width === 1440) === (path === "/arena");
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 960 } });
        await context.route("**/*", route => new URL(route.request().url()).origin === lab.proxy
          ? route.continue() : route.abort());
        if (loggedIn) await context.addCookies(account.cookies);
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
      async placeBet() {
        const { page } = tabs[1];
        await page.getByRole("button", { name: /컵라면.*베팅 대상 선택/ }).click();
        await page.getByRole("button", { name: "10P", exact: true }).click();
        const [response] = await Promise.all([
          page.waitForResponse(r => r.url() === lab.proxy + "/api/bets" && r.request().method() === "POST"),
          page.getByRole("button", { name: /컵라면.*10P 베팅 확정/ }).click(),
        ]);
        assert.equal(response.status(), 200);
        const { receipt } = await response.json();
        assert.equal(receipt.racerId, "instant-noodle-cup");
        account.requests.push(receipt.requestId);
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
