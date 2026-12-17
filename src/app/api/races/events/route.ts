import { raceFeed } from "@/features/race-lifecycle/current.server";
import { arenaObserver, audienceLogin } from "./observer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "development") {
    const { mediaFault } = await import("@/features/local-dev-tools/faults.server");
    const failure = await mediaFault(request, "stream");
    if (failure) return failure;
  }
  return raceFeed.events(request, arenaObserver(request), audienceLogin(request));
}

export function HEAD(request: Request) {
  return raceFeed.events(request);
}
