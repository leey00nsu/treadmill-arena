import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { until } from "./verify-direct.mjs";

// After the settlement oracle, use the next open round and the same isolated
// accounts. Abort the original before forwarding, then lose a committed retry.
export async function lostBets(lab, { B, A }, closeBets) {
  if (!process.env.RUNTIME_TEST_PLAYWRIGHT) return;
  const { chromium } = createRequire(import.meta.url)(process.env.RUNTIME_TEST_PLAYWRIGHT);
  const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    await context.addCookies(B.cookies);
    await context.route("**/*", route => new URL(route.request().url()).origin === lab.proxy
      ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const posts = [], reads = [];
    let failAfterReceipt = false, failedRefresh = false;
    let streams = 0, documents = 0, dropReads = false, unavailable = 0;
    page.on("request", request => {
      if (request.resourceType() === "document") documents++;
      if (request.url() === lab.proxy + "/api/races/events") streams++;
    });
    await page.route("**/_next/static/chunks/*.js*", route => route.fulfill({ status: 404 }), { times: 1 });
    await page.goto(lab.proxy + "/arena", { waitUntil: "commit" });
    await until("missing chunk reload", () => documents === 2);
    const button = name => page.getByRole("button", { name }).first();
    const retry = button(/같은 요청 재시도/);
    const choose = async amount => {
      await button(amount).waitFor();
      await button(/베팅 대상 선택/).click();
      await button(amount).click();
      await button(/P 베팅 확정/).click();
    };
    await button(/베팅 대상 선택/).waitFor();
    assert.equal(documents, 2);
    const before = streams;
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await button(/베팅 대상 선택/).waitFor({ state: "hidden" });
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await until("visible reconnect", () => streams > before);
    await page.route(lab.proxy + "/api/bets", async route => {
      if (route.request().method() !== "POST") {
        if (unavailable > 0) {
          unavailable--;
          return route.fulfill({ status: 503 });
        }
        return route.continue();
      }
      posts.push(route.request().postDataJSON());
      if (posts.length === 2) {
        dropReads = true;
        assert.equal((await route.fetch()).status(), 200);
      }
      await route.abort();
    });
    await page.route(lab.proxy + "/api/bets/receipt", async route => {
      reads.push(route.request().headers()["x-bet-request-id"]);
      if (dropReads) return route.fulfill({ status: 503 });
      if (failAfterReceipt) {
        const response = await route.fetch();
        assert.ok((await response.json()).receipt);
        unavailable = 1;
        failAfterReceipt = false;
        failedRefresh = true;
        return route.fulfill({ response });
      }
      return route.continue();
    });
    await page.evaluate(() => {
      const replace = history.replaceState;
      history.replaceState = function (value, ...args) {
        if (value?.["arena:pending-bet"]) throw new Error("blocked");
        return replace.call(this, value, ...args);
      };
      Object.defineProperty(window, "sessionStorage", { get() { throw new Error("blocked"); } });
    });
    await choose(/^ALL-IN$/);
    await page.getByText(/요청을 저장할 수 없습니다/).first().waitFor();
    assert.equal(posts.length, 0);
    console.log("Chrome 청크 누락 자동 갱신 1회, 숨김 복귀, 저장 차단 POST 0");
    await page.addInitScript(() => {
      Object.defineProperty(window, "sessionStorage", { get() { throw new Error("blocked"); } });
    });
    const reload = () => page.reload({ waitUntil: "domcontentloaded" });
    await reload();
    await choose(/^ALL-IN$/);
    await retry.waitFor();
    assert.equal(posts.length, 1);
    const original = posts[0];
    assert.equal(original.amount, "ALL-IN");
    assert.equal(original.displayedPoints, 40);
    const effects = () => lab.rows(`select points,
      (select count(*)::int from bet_receipts where user_id=u.id and request_id=$1::uuid),
      (select count(*)::int from point_ledger where user_id=u.id and type='BET' and reference_id=$1::text)
      from "user" u where u.id='B'`, [original.requestId]);
    assert.deepEqual(await effects(), [[40, 0, 0]]);
    await reload();
    await retry.waitFor();
    assert.equal(posts.length, 1);
    await retry.click();
    await until("lost retry response", () => dropReads && reads.length >= 3);
    await page.getByText(/접수 결과 확인 중/).first().waitFor();
    assert.equal(await retry.count(), 0);
    assert.deepEqual(posts, [original, original]);
    assert.deepEqual(await effects(), [[0, 1, 1]]);
    dropReads = false;
    failAfterReceipt = true;
    unavailable = 3;
    await reload();
    await page.getByText(/40P 접수 완료/).first().waitFor({ timeout: 16000 });
    assert.ok(failedRefresh);
    assert.equal(unavailable, 0);
    await page.getByText("잔액 0P", { exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => history.state["arena:pending-bet"]), undefined);
    assert.deepEqual(posts, [original, original]);
    assert.ok(reads.length >= 4 && reads.every(id => id === original.requestId));
    console.log("Chrome ALL-IN 40P 자동 POST 0, 수동 1회, 영수증·차감 각 1, GET", reads.length);

    await context.addCookies(A.cookies);
    await reload();
    await choose(/^1P$/);
    await retry.waitFor();
    await context.addCookies(B.cookies);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(() => !history.state["arena:pending-bet"]);
    assert.equal(await retry.count(), 0);
    assert.equal(posts.length, 3);
    await context.addCookies(A.cookies);
    await reload();
    await choose(/^1P$/);
    await retry.waitFor();
    await closeBets();
    await page.waitForFunction(() => !history.state["arena:pending-bet"]);
    assert.equal(await retry.count(), 0);
    assert.equal(posts.length, 4);
    console.log("Chrome 계정 교체 및 마감 후 재시도 없음");
  } finally {
    await browser.close();
  }
}
