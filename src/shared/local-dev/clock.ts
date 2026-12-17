export type RaceClock = {
  version: number;
  realMs: number;
  raceMs: number;
  rate: number;
  speed: number;
  advancing: boolean;
  resetting: boolean;
};

export const clockOperations = ["pause", "resume", "normal", "double", "ten", "close", "result", "next", "end", "hour", "day", "week", "month"] as const;
export type ClockAction = {
  action: "clock"; op: typeof clockOperations[number]; version: number; raceId: string;
};

export function isClockRequest(body: Record<string, unknown>, uuid: RegExp) {
  return Object.keys(body).length === 5 && clockOperations.some(op => op === body.op) &&
    typeof body.raceId === "string" && uuid.test(body.raceId) &&
    typeof body.version === "number" && Number.isSafeInteger(body.version) && body.version > 0;
}
