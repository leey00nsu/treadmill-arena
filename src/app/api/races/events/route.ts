import { raceFeed } from "@/features/race-lifecycle/current.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = raceFeed.events;
export const HEAD = raceFeed.events;
