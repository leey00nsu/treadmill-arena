export const faultKinds = ["stream", "delay", "replay", "bet", "review"] as const;
export type Fault = typeof faultKinds[number];
export type FaultState = Partial<Record<Fault, number>>;
export type FaultEdit =
  | { mode: "enable" | "disable"; fault: Fault }
  | { mode: "clear" | "expire" };

export const faultLifetime = 60_000;
export const feedDelay = 2000;

export function isFaultEdit(body: Record<string, unknown>) {
  const fields = Object.keys(body).length;
  if (body.mode === "clear" || body.mode === "expire") return fields === 4;
  return fields === 5 && (body.mode === "enable" || body.mode === "disable") &&
    faultKinds.some(kind => kind === body.fault);
}
