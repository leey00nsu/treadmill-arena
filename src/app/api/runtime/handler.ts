import { timingSafeEqual } from "node:crypto";
import { transitionRuntime, type RuntimeCommand } from "@/features/race-lifecycle/runtime";
import { runtimeId } from "@/features/race-lifecycle/runtime-config";
import { inspectRuntime } from "@/features/race-lifecycle/runtime-health";
import type { RuntimeWeb } from "@/features/race-lifecycle/runtime-web";
import { replayId } from "@/features/race-lifecycle/replay-volume";

function json(status: number, body: unknown) {
  return Response.json(body, { status, headers: {
    "Cache-Control": "private, no-store", ...(status === 503 && { "Retry-After": "1" }),
  } });
}

export async function readiness(web?: RuntimeWeb) {
  const version = web?.self.version ?? null;
  if (!web) return json(503, { status: "unconfigured", version });
  try {
    const { status } = await web.db.transaction(tx => inspectRuntime(tx, web.self));
    return json(status === "ready" ? 200 : 503, { status, version });
  } catch {
    return json(503, { status: "db_unavailable", version });
  }
}

function authorized(request: Request, token?: string) {
  if (!token || token.length < 32 || new URL(request.url).protocol !== "https:") return false;
  const proto = request.headers.get("x-forwarded-proto");
  if (proto !== null && proto !== "https") return false;
  const received = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + token);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const generation = (value: unknown) => typeof value === "number" && Number.isInteger(value) &&
  value > 0 && value <= 2147483647;

// The management job alone can install. HTTP requests must name an existing generation.
export function validCommand(body: unknown): body is Exclude<RuntimeCommand, { kind: "install" }> {
  if (!record(body) || !runtimeId(body.requestId) || !runtimeId(body.targetVersion)) return false;
  const size = Object.keys(body).length;
  if (body.kind === "request") {
    return size === 5 && generation(body.expectedGeneration) && runtimeId(body.currentVersion);
  }
  if (!generation(body.generation)) return false;
  switch (body.kind) {
    case "cancel":
    case "switch":
      return size === 4;
    case "rollback":
    case "fail":
      return (body.kind === "rollback" ? size === 5 : size === 6 && runtimeId(body.version)) &&
        typeof body.reason === "string" &&
        ["DEPLOY_FAILED", "READINESS_FAILED", "ROLLBACK_FAILED", "UNKNOWN_RESULT"].includes(body.reason);
    case "activate":
    case "recover": {
      const ids = body.instances;
      return size === 6 && runtimeId(body.version) && record(ids) && Object.keys(ids).length === 2 &&
        typeof ids.web === "string" && replayId.test(ids.web) &&
        typeof ids.runner === "string" && replayId.test(ids.runner);
    }
    default:
      return false;
  }
}

export async function control(request: Request, web: RuntimeWeb | undefined, token: string | undefined) {
  if (!authorized(request, token)) return json(403, { status: "forbidden" });
  if (!web) return json(503, { status: "unconfigured" });
  try {
    if (request.method === "GET") return json(200, await web.db.transaction(tx => inspectRuntime(tx, web.self)));
    const body = request.headers.get("content-type")?.split(";")[0].trim() === "application/json"
      ? await request.json().catch(() => null) : null;
    if (request.method !== "POST" || !validCommand(body)) return json(400, { status: "invalid" });
    const result = await web.db.transaction(async tx => {
      if (body.kind === "activate" || body.kind === "recover") {
        const { state, status } = await inspectRuntime(tx, web.self);
        if (body.version !== web.self.version || body.instances.web !== web.self.instanceId ||
          state.generation !== body.generation || state.deployment?.requestId !== body.requestId ||
          state.deployment.targetVersion !== body.targetVersion) {
          return { outcome: "conflict", state };
        }
        if (state.phase === "SWITCHING" && status !== "ready") return { outcome: "waiting", state };
      }
      return transitionRuntime(tx, body);
    });
    return json(result.outcome === "conflict" ? 409 : result.outcome === "waiting" ? 202 : 200, result);
  } catch {
    return json(503, { status: "db_unavailable" });
  }
}
