import { runtimeId } from "@/features/race-lifecycle/runtime-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  const version = process.env.RUNTIME_VERSION;
  return Response.json({ status: "live", version: runtimeId(version) ? version : null },
    { headers: { "Cache-Control": "no-store" } });
}
