import { join } from "node:path";
import { simulatePreview } from "@/features/race-preview/simulate";
import type { runRace } from "@/features/race-simulation/server";

export const runtime = "nodejs";

export function POST(request: Request) {
  return simulatePreview(request, process.env.NODE_ENV === "development", (input) => {
    // Next 번들 밖의 서버 모듈이 자신의 실제 경로에서 worker.js를 찾게 한다.
    const load = process.getBuiltinModule("node:module").createRequire(join(process.cwd(), "package.json"));
    const server: { runRace: typeof runRace } = load("./out/race/features/race-simulation/server.js");
    return server.runRace(input);
  });
}
