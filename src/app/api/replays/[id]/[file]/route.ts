import { runtimeWeb } from "@/features/race-lifecycle/runtime-web";
import { readReplayFile, replayVolume } from "@/features/race-lifecycle/replay-volume";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string; file: string }> }) {
  const web = request.headers.get("x-runtime-web");
  if (web && web !== runtimeWeb()?.self.instanceId) return new Response(null, { status: 409 });
  const { id, file } = await context.params;
  const root = replayVolume(process.env);
  const response = root && await readReplayFile(root, id, file).catch(() => undefined);
  return response || new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}
