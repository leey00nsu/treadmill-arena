import { runtimeWeb } from "@/features/race-lifecycle/runtime-web";
import { readiness } from "../handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return readiness(runtimeWeb());
}
