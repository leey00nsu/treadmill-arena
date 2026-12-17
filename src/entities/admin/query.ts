import "server-only";

import { createHash } from "node:crypto";
import { adminCategories, pointTypes, type AdminPointType } from "./types";

const day = 86_400_000;
const kst = 9 * 3_600_000;

function calendarDate(value: string | null) {
  if (!value || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return;
  const ms = Date.parse(value);
  if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value) return ms - kst;
}

function range(period: string, start: string | null, end: string | null, at: number) {
  if (period === "custom") {
    const first = calendarDate(start), last = calendarDate(end);
    if (first === undefined || last === undefined || first > last) return;
    return { startsAt: new Date(first).toISOString(), endsBefore: new Date(last + day).toISOString() };
  }
  if (start !== null || end !== null) return;
  if (period === "all") return { startsAt: null, endsBefore: null };
  if (period !== "today" && period !== "week") return;
  const today = Math.floor((at + kst) / day) * day - kst;
  return {
    startsAt: new Date(today - (period === "week" ? 6 * day : 0)).toISOString(),
    endsBefore: new Date(today + day).toISOString(),
  };
}

function validParams(params: URLSearchParams, allowed: string[]) {
  return [...params].every(([name, value]) =>
    allowed.includes(name) && params.getAll(name).length === 1 && value.trim() && !value.includes("\0"));
}

export function userQuery(params: URLSearchParams) {
  if (!validParams(params, ["q", "userId"]) || params.size > 1) return;
  const userId = params.get("userId"), q = params.get("q")?.trim() ?? "";
  if ((userId?.length ?? q.length) > 128) return;
  return { userId, q };
}

// Keep the full timestamp (including PostgreSQL microseconds) for keyset pagination.
type Position = { key: string; occurredAt: string };
export function encodeCursor({ scope, asOf, real, ledgerCount }: AdminQuery, { key, occurredAt }: Position) {
  return Buffer.from(JSON.stringify({ scope, asOf, realAsOf: real.asOf, key, occurredAt, ledgerCount })).toString("base64url");
}

function validInstant(value: unknown, now: number): value is string {
  if (typeof value !== "string") return false;
  const ms = Date.parse(value);
  return ms >= 0 && ms <= now && new Date(ms).toISOString() === value;
}

function position(raw: string, scope: string, now: number, realNow: number) {
  if (raw.length > 1024 || !/^[\w-]+$/.test(raw)) return;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString());
    const realAsOf = value.realAsOf ?? value.asOf;
    if (!validInstant(realAsOf, realNow) || value.scope !== scope || typeof value.key !== "string" || !value.key || value.key.includes("\0") ||
        !validInstant(value.asOf, now) || typeof value.occurredAt !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(value.occurredAt)) return;
    if (new Date(value.occurredAt).toISOString() !== value.occurredAt.slice(0, 23) + "Z" ||
        Date.parse(value.occurredAt) > Math.max(Date.parse(value.asOf), Date.parse(realAsOf))) return;
    return { realAsOf, ledgerCount: value.ledgerCount as unknown, asOf: value.asOf as string, key: value.key as string, occurredAt: value.occurredAt as string };
  } catch {
    return;
  }
}

export function adminQuery(view: "points" | "logs", params: URLSearchParams, now: number, realNow = now) {
  const allowed = ["period", "start", "end", "userId", "round", "pointType", "limit", "cursor", "asOf"];
  if (view === "logs") allowed.push("category");
  else allowed.push("ledgerCount");
  if (!validParams(params, allowed)) return;
  const period = params.get("period") ?? (view === "points" ? "today" : "all");
  const start = params.get("start"), end = params.get("end");
  const userId = params.get("userId"), round = params.get("round"), rawType = params.get("pointType");
  const name = view === "points" ? "points" : params.get("category");
  const category = adminCategories.find(c => c === name);
  if ((name && !category) || (userId && userId.length > 128) ||
      (round && (!/^[1-9]\d*$/.test(round) || !Number.isSafeInteger(Number(round)))) ||
      (rawType && (!Object.hasOwn(pointTypes, rawType) || (category && category !== "points")))) return;
  const pointType = rawType as AdminPointType | null;
  const size = params.get("limit") ?? "50";
  if (!/^(?:[1-9]\d?|100)$/.test(size)) return;
  const scope = createHash("sha256").update(JSON.stringify([
    view, period, start, end, category, pointType, userId, round,
  ])).digest("base64url");
  const raw = params.get("cursor");
  const cursor = raw ? position(raw, scope, now, realNow) : undefined;
  if (raw && !cursor) return;
  const ledgerCount = cursor ? cursor.ledgerCount : params.get("ledgerCount") ?? undefined;
  if (cursor && params.has("ledgerCount")) return;
  if (view === "points" && (cursor || params.has("asOf"))) {
    if (typeof ledgerCount !== "string" || !/^(0|[1-9]\d{0,18})$/.test(ledgerCount)) return;
  } else if (ledgerCount !== undefined) return;
  // A detail filter may restart at page one without moving the totals' clock.
  const asOf = params.get("asOf") ?? cursor?.asOf ?? new Date(now).toISOString();
  if (!validInstant(asOf, now) || (cursor && cursor.asOf !== asOf)) return;
  const dates = range(period, start, end, Date.parse(asOf));
  // Login, signup and infrastructure events keep their own KST day and upper
  // bound, even when a paused game clock falls behind the wall clock.
  const realAsOf = cursor?.realAsOf ?? new Date(params.has("asOf") ? Math.min(realNow, Date.parse(asOf)) : realNow).toISOString();
  const realDates = range(period, start, end, Date.parse(realAsOf));
  if (!dates || !realDates) return;
  return {
    ...dates, ledgerCount, asOf, scope, cursor, limit: Number(size), userId, round, category, pointType,
    real: { ...realDates, asOf: realAsOf },
    retentionCutoff: new Date(realNow - 30 * day).toISOString(),
  };
}
export type AdminQuery = NonNullable<ReturnType<typeof adminQuery>>;
