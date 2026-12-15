// 첫 청크 자체가 없는 경우에도 실행해야 하므로 외부 스크립트나 React에 의존하지 않는다.
// 문서와 복구 화면에 실행 시점의 경로·쿼리·사용자 입력을 삽입하지 않는다.
export const reloadPrefix = "arena:reloaded:";

const panel = `<main style="position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#090909;color:#fff4d6;font:18px/1.6 system-ui,sans-serif;text-align:center;word-break:keep-all">
<section style="margin:16px;padding:32px 20px;background:#1b1b1b;border:3px solid #827f76;box-shadow:inset 0 0 0 5px #302f2d">
<svg width="48" height="48" viewBox="0 0 12 12" fill="#ffd43b" aria-hidden="true"><path d="M3 1h6v1h1v1h1V1h1v5H7V5h2V4H8V3H3v1H2v1H0V4h1V3h1V2h1zM0 6h5v1H3v1h1v1h5V8h1V7h2v1h-1v1h-1v1H9v1H3v-1H2V9H1v2H0z"/></svg>
<h1 style="font-size:1.4em;color:#ffd43b">경기장 업데이트 중</h1>
<p id="arena-recovery-status" role="status">중계가 준비되면 자동으로 연결합니다.</p>
<button id="arena-recovery-retry" style="font:inherit;font-weight:bold;background:#ffd43b;color:#090909;border:2px solid #090909;box-shadow:0 4px #000;padding:8px 16px;cursor:pointer">지금 다시 연결</button>
</section></main>`;

const recover = `
  const status = document.getElementById("arena-recovery-status");
  const button = document.getElementById("arena-recovery-retry");
  let request, timer, delay = 1, done = false;
  function stop() {
    clearTimeout(timer);
    request?.abort();
    request = undefined;
  }
  async function check() {
    stop();
    if (done || document.hidden || !navigator.onLine) return;
    const controller = request = new AbortController();
    const options = {signal:controller.signal, cache:"no-store", redirect:"error", credentials:"omit"};
    timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch("/api/runtime/ready", options);
      const ready = response.ok && await response.json();
      if (ready.status === "ready" && ready.active === true && ready.publicPending === false &&
          typeof ready.version === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(ready.version)) {
        const current = await fetch("/api/races/current", options);
        const race = current.ok && await current.json();
        if (!controller.signal.aborted && race.runtime?.version === ready.version &&
            ["ACTIVE","DRAINING"].includes(race.runtime.phase) && Number.isFinite(Date.parse(race.serverTime)) &&
            Number.isSafeInteger(race.roundNumber) && Number.isSafeInteger(race.sequence)) {
          clearTimeout(timer);
          done = true;
          const key = "${reloadPrefix}" + ready.version;
          try {
            if (!sessionStorage.getItem(key)) {
              sessionStorage.setItem(key, "1");
              if (sessionStorage.getItem(key)) return location.reload();
            }
          } catch {}
          status.textContent = "업데이트가 끝났습니다. 새로고침해 주세요.";
          button.textContent = "새로고침";
          button.onclick = () => location.reload();
          return;
        }
      }
    } catch {}
    if (request !== controller || document.hidden || !navigator.onLine) return;
    clearTimeout(timer);
    status.textContent = "연결이 지연되고 있습니다. " + delay + "초 후 다시 시도합니다.";
    timer = setTimeout(check, delay * 1000);
    delay = Math.min(delay * 2, 16);
  }
  button.onclick = check;
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pagehide", stop);
  window.addEventListener("pageshow", event => { if (event.persisted) check(); });
  window.addEventListener("offline", stop);
  window.addEventListener("online", check);
  check();
`;

export const handoffDocument = `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>경기장 업데이트 중 | Treadmill Arena</title>
</head><body>${panel}<script>(() => {${recover}})()</script></body></html>`;

export const chunkRecovery = `(() => {
  let started = false;
  function missing() {
    if (started || !["/", "/arena"].includes(location.pathname)) return;
    started = true;
    function show() {
      document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(panel)});
      ${recover}
    }
    if (document.body) show();
    else document.addEventListener("DOMContentLoaded", show, { once:true });
  }
  window.addEventListener("error", event => {
    const tag = event.target;
    const url = tag?.tagName === "SCRIPT" ? tag.src : tag?.rel === "stylesheet" && tag.href;
    if (url && url.startsWith(location.origin + "/_next/static/")) missing();
  }, true);
  // Next가 인라인 코드보다 먼저 추가한 청크의 실패도 확인한다.
  if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("resource")) {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        if (entry.responseStatus >= 400 && entry.name.startsWith(location.origin + "/_next/static/chunks/")) missing();
      }
    }).observe({type:"resource", buffered:true});
  }
  window.addEventListener("unhandledrejection", event => {
    if (/ChunkLoadError|Failed to load chunk|Failed to fetch dynamically imported module/i.test(String(event.reason))) missing();
  });
})();`;
