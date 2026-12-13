import { raceFeed } from "@/features/race-lifecycle/current.server";
import { arenaObserver, audienceLogin } from "./observer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return raceFeed.events(request, arenaObserver(request), audienceLogin(request));
}

export function HEAD(request: Request) {
  return raceFeed.events(request);
}
