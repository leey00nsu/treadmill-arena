import { raceFeed } from "@/features/race-lifecycle/current.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "development") {
    const { mediaFault } = await import("@/features/local-dev-tools/faults.server");
    const failure = await mediaFault(request, "current");
    if (failure) return failure;
  }
  return raceFeed.current(request);
}
