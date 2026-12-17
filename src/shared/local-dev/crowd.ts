export const MAX_SPECTATORS = 200;
export type CrowdAction = { action: "crowd" } & (
  | { op: "resize"; count: number }
  | { op: "enter" | "leave"; count: number; intervalMs: number }
  | { op: "fill" | "clear" | "pause" | "resume" | "stop" }
);

export function isCrowdRequest(body: Record<string, unknown>) {
  const fields = Object.keys(body).length;
  const count = body.count;
  if (fields === 3) return ["fill", "clear", "pause", "resume", "stop"].some(op => op === body.op);
  if (typeof count !== "number" || !Number.isInteger(count) || count > MAX_SPECTATORS) return false;
  if (fields === 4 && body.op === "resize") return count >= 0;
  return fields === 5 && (body.op === "enter" || body.op === "leave") && count > 0 &&
    (body.intervalMs === 0 || (typeof body.intervalMs === "number" && Number.isInteger(body.intervalMs) &&
      body.intervalMs >= 250 && body.intervalMs <= 10000));
}
