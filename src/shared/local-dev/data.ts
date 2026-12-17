import { dataPresets } from "./automation";

export type DataPreset = keyof typeof dataPresets;
export type DataEdit =
  | { mode: "progress"; goal: string; value: number }
  | { mode: "grant" | "revoke"; goal: string }
  | { mode: "purchase" | "remove"; itemId: string }
  | { mode: "record"; wins: number; losses: number; last: "win" | "loss" }
  | { mode: "preset"; preset: Exclude<DataPreset, "new"> };

export function isDataEdit(body: Record<string, unknown>) {
  const { mode, goal, itemId, wins, losses, last, preset, value } = body;
  const fields = Object.keys(body).length;
  const id = (v: unknown) => typeof v === "string" && /^[a-z0-9-]{1,100}$/.test(v);
  const count = (n: unknown, limit: number) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= limit;
  switch (mode) {
    case "grant": case "revoke": return fields === 5 && id(goal);
    case "progress": return fields === 6 && id(goal) && count(value, 999);
    case "purchase": case "remove": return fields === 5 && id(itemId);
    case "record": return fields === 7 && count(wins, 100) && count(losses, 100) &&
      (last === "win" || last === "loss");
    case "preset": return fields === 5 && typeof preset === "string" && preset !== "new" && Object.hasOwn(dataPresets, preset);
    default: return false;
  }
}
