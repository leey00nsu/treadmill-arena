export const resetTargets = { self: "내 테스트 계정", spectators: "가상 관중 전체", all: "로컬 전체" };
export type ResetTarget = keyof typeof resetTargets;
export type ResetAction = { action: "reset"; target: ResetTarget } & (
  | { op: "preview" }
  | { op: "confirm"; confirmation: string }
);
export type Preview = {
  unresolved?: number; confirmation: string; expires: number; accounts: number; sessions: number; entries: number;
  races: number; replays: number; root: string; database: string; port: string;
};

export function isResetRequest(body: Record<string, unknown>) {
  if (typeof body.target !== "string" || !Object.hasOwn(resetTargets, body.target)) return false;
  const fields = Object.keys(body).length;
  return body.op === "preview" ? fields === 4 : body.op === "confirm" && fields === 5 &&
    typeof body.confirmation === "string" && /^\d{13}\.[0-9a-f]{64}$/.test(body.confirmation);
}
