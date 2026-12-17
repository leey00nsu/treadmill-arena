import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isResetRequest, type ResetAction } from "./reset";
import { nicknameError } from "../nickname/policy";
import { isAutomationRequest, type AutomationAction } from "./automation";
import { isBetRequest, type BetAction } from "./betting";
import { isLineupRequest, type LineupAction } from "./lineup";
import { isClockRequest, type ClockAction } from "./clock";
import { isFaultEdit, type FaultEdit } from "./faults";
import { isDataEdit, type DataEdit } from "./data";
import { isCrowdRequest, type CrowdAction } from "./crowd";
import { isMarqueeRequest, type MarqueeAction } from "./marquee";
import { isReactionRequest, type ReactionAction } from "./reactions";
import type { ToolsConfig } from "./database";

export function localHeaders(config: ToolsConfig, headers: Headers, write = false) {
  const matches = (name: string, expected: string) => !headers.has(name) || headers.get(name) === expected;
  return headers.get("host") === config.host && !headers.has("forwarded") &&
    matches("x-forwarded-host", config.host) && matches("x-forwarded-port", config.webPort) &&
    matches("x-forwarded-proto", "http") && matches("x-forwarded-for", "127.0.0.1") &&
    matches("x-real-ip", "127.0.0.1") && matches("origin", config.origin) &&
    (!write || headers.has("origin")) &&
    (matches("sec-fetch-site", "same-origin") || (!write && headers.get("sec-fetch-site") === "none"));
}

const lifetime = 3600;
const sign = (key: string, value: string) => createHmac("sha256", key).update(value).digest("hex");
const equal = (value: string, expected: string) =>
  /^[a-f0-9]{64}$/.test(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected));

export function browserSession(config: ToolsConfig, request: Request, now = Date.now()) {
  const name = "arena-tools-" + config.webPort;
  const cookies = request.headers.get("cookie")?.split(";").map(item => item.trim())
    .filter(item => item.startsWith(name + "=")) ?? [];
  const cookie = cookies.length === 1 ? cookies[0].slice(name.length + 1) : "";
  const [expiry, nonce, signature] = cookie.split(".");
  const valid = /^\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(cookie) &&
    Number(expiry) > now && equal(signature, sign(config.key, expiry + "." + nonce));
  let token = cookie;
  if (!valid) {
    if (request.method !== "GET") return;
    const payload = (now + lifetime * 1000) + "." + randomBytes(32).toString("hex");
    token = payload + "." + sign(config.key, payload);
  }
  const csrf = sign(config.key, "csrf:" + token);
  if (request.method === "POST" && !equal(request.headers.get("x-arena-csrf") ?? "", csrf)) return;
  return {
    csrf,
    setCookie: valid ? undefined : name + "=" + token + "; HttpOnly; SameSite=Strict; Path=/dev/tools; Max-Age=" + lifetime,
  };
}

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export type AccountAction =
  | { action: "create"; role: "user" | "admin" }
  | { action: "login"; userId: string }
  | { action: "logout" };

export type EditAction = { scope: string } & (
  | ({ action: "fault" } & FaultEdit)
  | ({ action: "data" } & DataEdit)
  | { action: "points"; mode: "set" | "credit" | "debit"; amount: number }
  | { action: "nickname"; nickname: string }
  | { action: "equip"; itemId: string | null }
);

export type PanelAction = ResetAction | LineupAction | ClockAction | AccountAction | EditAction | CrowdAction | AutomationAction | BetAction | ReactionAction | MarqueeAction;

export async function readCommand(request: Request): Promise<
  ((PanelAction | { action: "check" }) & { requestId: string }) | undefined
> {
  const limit = 4096;
  if (request.method !== "POST" || request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json" ||
      request.headers.has("content-encoding") || Number(request.headers.get("content-length")) > limit) return;
  const reader = request.body?.getReader();
  if (!reader) return;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        await reader.cancel();
        return;
      }
      chunks.push(value);
    }
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
    if (typeof body?.requestId !== "string" || !uuid.test(body.requestId)) return;
    const count = Object.keys(body).length;
    if (count === 2 && (body.action === "check" || body.action === "logout")) return body;
    if (count === 3 && body.action === "create" && (body.role === "user" || body.role === "admin")) return body;
    if (count === 3 && body.action === "login" && typeof body.userId === "string" &&
        body.userId.startsWith("local-") && uuid.test(body.userId.slice(6))) return body;
    if (body.action === "reset" && isResetRequest(body)) return body;
    if (body.action === "lineup" && isLineupRequest(body, uuid)) return body;
    if (body.action === "clock" && isClockRequest(body, uuid)) return body;
    if (body.action === "automation" && isAutomationRequest(body, uuid)) return body;
    if (body.action === "marquee" && isMarqueeRequest(body, uuid)) return body;
    if (body.action === "reaction" && isReactionRequest(body, uuid)) return body;
    if (body.action === "bet" && isBetRequest(body, uuid)) return body;
    if (body.action === "crowd" && isCrowdRequest(body)) return body;
    if (typeof body.scope !== "string" || !/^[a-f0-9]{64}$/.test(body.scope)) return;
    if (body.action === "fault" && isFaultEdit(body)) return body;
    if (body.action === "data" && isDataEdit(body)) return body;
    if (count === 5 && body.action === "points" && ["set", "credit", "debit"].includes(body.mode) &&
        Number.isSafeInteger(body.amount) && body.amount >= (body.mode === "set" ? 0 : 1)) return body;
    if (count === 4 && body.action === "nickname" && typeof body.nickname === "string" &&
        !nicknameError(body.nickname)) return body;
    if (count === 4 && body.action === "equip" && (body.itemId === null ||
        (typeof body.itemId === "string" && /^[a-z0-9-]{1,100}$/.test(body.itemId)))) return body;
  } catch {
    return;
  }
}
