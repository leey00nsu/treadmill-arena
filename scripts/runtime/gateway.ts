import { createServer, request, type ServerResponse } from "node:http";

function unavailable(res: ServerResponse) {
  if (res.headersSent) return res.destroy();
  res.writeHead(503, { "Cache-Control": "no-store", "Retry-After": "1" }).end();
}

// Next는 루프백에서만 수신한다. 미개방 컨테이너의 정적 파일, 일반 요청과 SSE도 차단한다.
export function gateway(origin: string) {
  const upstream = new URL(origin);
  const ready = "/api/runtime/ready";
  return createServer(async (req, res) => {
    const path = req.url ?? "/";
    if (path !== ready) {
      try {
        const response = await fetch(origin + ready, { signal: AbortSignal.timeout(3000), redirect: "error" });
        await response.body?.cancel();
        if (!response.ok) return unavailable(res);
      } catch {
        return unavailable(res);
      }
    }
    if (res.destroyed) return;
    const proxy = request({
      hostname: upstream.hostname, port: upstream.port, path, method: req.method, headers: req.headers,
    }, incoming => {
      res.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.on("error", () => res.destroy());
      incoming.pipe(res);
    });
    proxy.on("error", () => unavailable(res));
    res.on("close", () => proxy.destroy());
    req.on("error", () => proxy.destroy());
    req.pipe(proxy);
  });
}
