import { createServer, request, type IncomingMessage, type ServerResponse } from "node:http";
import { isIP } from "node:net";
import { guestSourceHeader, guestSourceProof, localGuestOrigin } from "../../src/shared/auth/guest-source";
import type { RuntimeReadiness } from "../../src/features/race-lifecycle/runtime-config";
import { isReplayFile, replayFiles, replayId } from "../../src/features/race-lifecycle/replay-volume";
import { handoffDocument } from "../../src/features/arena-playback/recovery-script";
import { createHandoff, publicSource } from "./handoff";
import { publicProof } from "./public-probe";

function address(raw?: string) {
  if (!raw || raw.includes("%") || !isIP(raw)) return;
  if (isIP(raw) === 4) return raw;
  const canonical = new URL("http://[" + raw + "]").hostname.slice(1, -1);
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(canonical);
  if (!mapped) return canonical;
  const hi = parseInt(mapped[1], 16);
  const lo = parseInt(mapped[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

// In proxy mode the last hop must overwrite X-Forwarded-For with one IP.
// Never fall back to a shared proxy bucket on incomplete configuration.
export function guestAddressResolver(config: string | undefined, publicOrigin: string) {
  const direct = config === "direct" || (config === undefined && localGuestOrigin(publicOrigin));
  const peers = config?.split(",").map(item => address(item.trim()));
  return (remote?: string, forwarded?: string | string[]) => {
    const peer = address(remote);
    if (direct) return peer;
    if (!peer || !peers?.every(Boolean) || !peers.includes(peer)) return;
    return typeof forwarded === "string" ? address(forwarded) : undefined;
  };
}

const ready = "/api/runtime/ready";
const traffic = ready + "/traffic";
const events = "/api/races/events";
const current = "/api/races/current";
const noStore = { "Cache-Control": "no-store, no-transform" };

function unavailable(res: ServerResponse) {
  if (res.destroyed) return;
  if (res.headersSent) return res.destroy();
  res.writeHead(503, { ...noStore, "Retry-After": "1" }).end();
}

function readOnly(req: IncomingMessage) {
  return (req.method === "GET" || req.method === "HEAD") && !req.headers["transfer-encoding"] &&
    !Number(req.headers["content-length"]) && !/text\/x-component/i.test(req.headers.accept ?? "") &&
    !Object.keys(req.headers).some(name => /^(?:rsc$|next-|x-(?:next|middleware|runtime|invoke|matched-path|http-method-override))/.test(name));
}

// 원문 경로로만 판정한다. 디코딩·정규화나 Next 라우터의 경로 재해석을 허용하지 않는다.
function publicType(path: string) {
  if (path === current) return "application/json";
  const replay = /^\/api\/replays\/([^/]+)\/([^/]+)$/.exec(path);
  if (replay && replayId.test(replay[1]) && isReplayFile(replay[2])) return replayFiles[replay[2]].type;
  // 현재 Turbopack 빌드의 13자 청크 해시와 16진수 콘텐츠 해시만 허용한다.
  const asset = /^\/_next\/static\/chunks\/(?:turbopack-)?(?:[0-9a-z_.~-]{13}|[a-f0-9]{8,64})\.(js|css)$/.exec(path);
  if (asset) return asset[1] === "js" ? "javascript" : "text/css";
  if (/^\/_next\/static\/media\/[a-f0-9]{8,64}\.woff2$/.test(path)) return "font/woff2";
}

// 운영 감독자 하나당 한 번 생성한다. 컨테이너 ID가 같아도 새 프로세스에는 서비스 이력이 없다.
export function gateway(origin: string, version: string, publicOrigin: string, stop: AbortSignal, buildId?: string) {
  const upstream = new URL(origin);
  const guestAddress = guestAddressResolver(process.env.GUEST_TRUSTED_PROXY_IPS, publicOrigin);
  // The build identifier belongs to this image, never to a request or a probe payload.
  const identity = buildId && /^[A-Za-z0-9_-]{1,128}$/.test(buildId) ? buildId : undefined;
  let servedGeneration = 0;
  async function inspect(signal: AbortSignal) {
    // 외부 요청의 헤더와 본문은 내부 검사에 사용하지 않는다.
    const probe = await fetch(origin + ready, { signal, redirect: "error", cache: "no-store" });
    const body: RuntimeReadiness = await probe.json();
    if (body?.version !== version || signal.aborted) throw new Error("준비 응답 불일치");
    const generation = body.generation;
    const valid = generation !== null && Number.isSafeInteger(generation) && generation > 0 && generation >= servedGeneration;
    const active = valid && probe.status === 200 && body.status === "ready" && body.active === true &&
      typeof body.publicPending === "boolean";
    const previous = valid && servedGeneration > 0 && generation <= servedGeneration + 1 &&
      probe.status === 503 && body.active === false && body.handoff === true;
    const serving = active && body.publicPending === false;
    if (serving) servedGeneration = generation;
    return { body, generation, active, previous, serving };
  }

  const handoff = createHandoff(inspect, stop);
  const server = createServer(async (req, res) => {
    const path = req.url ?? "/";
    delete req.headers[guestSourceHeader];
    if (path === "/api/guest" && req.method === "POST" && process.env.BETTER_AUTH_SECRET) {
      const ip = guestAddress(req.socket.remoteAddress, req.headers["x-forwarded-for"]);
      if (ip) req.headers[guestSourceHeader] = guestSourceProof(ip);
    }
    const local = req.socket.remoteAddress === "127.0.0.1" || req.socket.remoteAddress === "::1" ||
      req.socket.remoteAddress === "::ffff:127.0.0.1";
    if ((path === traffic && !local) || ((path === ready || path === traffic) && !readOnly(req))) return unavailable(res);
    const closed = new AbortController();
    res.on("close", () => closed.abort());
    req.on("error", () => res.destroy());
    const stream = path === events && req.method === "GET";
    const signal = stream ? closed.signal : AbortSignal.any([closed.signal, AbortSignal.timeout(3500)]);
    try {
      const { body, generation, active, previous, serving } = stream ? await handoff.check(signal) : await inspect(signal);
      if (closed.signal.aborted || stop.aborted) return res.destroy();
      if (path === ready) {
        res.writeHead(active ? 200 : 503, {
          ...noStore, "Content-Type": "application/json", ...(!active && { "Retry-After": "1" }),
        }).end(JSON.stringify({ ...body, buildId: active ? identity : undefined }));
        return;
      }
      if (generation === null || (!active && !previous)) return unavailable(res);
      if (path === traffic) {
        if (previous) {
          const check = await fetch(origin + current, { signal, redirect: "error", cache: "no-store" });
          const snapshot = await check.json();
          if (!check.ok || !snapshot?.runtime || !Number.isFinite(Date.parse(snapshot.serverTime))) return unavailable(res);
        }
        res.writeHead(200, noStore).end();
        return;
      }

      const nonce = req.headers["x-arena-probe"];
      const proof = active && !serving && req.method === "GET" && typeof nonce === "string" &&
        /^[a-f0-9]{48}$/.test(nonce) && ["/", "/arena", current].includes(path)
        ? { "X-Arena-Proof": publicProof(path, version, generation, nonce) } : {};
      let type: string | undefined;
      if (!serving) {
        if (!readOnly(req)) return unavailable(res);
        if (stream) {
          if (!publicSource(req, publicOrigin)) return res.writeHead(403, noStore).end();
          return handoff.open(res, previous);
        }
        if (path === "/" || path === "/arena") {
          res.writeHead(200, { ...noStore, ...proof, "Content-Type": "text/html; charset=utf-8" }).end(handoffDocument);
          return;
        }
        type = publicType(path);
        if (!type) return unavailable(res);
      }
      if (res.destroyed) return;
      const proxy = request({
        hostname: upstream.hostname, port: upstream.port, path, method: req.method,
        headers: serving ? req.headers : {}, signal: serving ? closed.signal : signal,
      }, incoming => {
        incoming.on("error", () => res.destroy());
        if (type) {
          const mime = incoming.headers["content-type"]?.split(";")[0];
          const matches = type === "javascript" ? mime === "application/javascript" || mime === "text/javascript" : mime === type;
          if (incoming.statusCode !== 200 || !matches) {
            incoming.destroy();
            if (incoming.statusCode === 404) res.writeHead(404, noStore).end();
            else unavailable(res);
            return;
          }
          res.writeHead(200, { ...noStore, ...proof, "Content-Type": mime!, "X-Content-Type-Options": "nosniff" });
        } else res.writeHead(incoming.statusCode ?? 502, incoming.headers);
        incoming.pipe(res);
      });
      proxy.on("error", () => unavailable(res));
      if (serving) req.pipe(proxy);
      else proxy.end();
    } catch {
      unavailable(res);
    }
  });
  return Object.assign(server, { waitingCount: handoff.count });
}
